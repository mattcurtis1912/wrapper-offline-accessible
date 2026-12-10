/*
RC8650 voices
 the DoubleTalk RC8650 speech chip, emulated by librc8650
 (https://github.com/guilevi/librc8650, GPL-3.0). the library ships with the
 app in resources/rc8650 and is only ever run inside rc8650bridge.exe, a
 separate program (see rc8650Bridge.ts), never loaded into the app itself.

 the chip's firmware is RC Systems' copyrighted code, so it isn't included:
 the user adds their own .srec or .srec.gz file, which is kept in the app's
 user data folder. a firmware image already set up for the RC8650 NVDA add-on
 is found and used too, so NVDA users don't have to add it twice.
*/
import { execFile } from "child_process";
import crypto from "crypto";
import Directories from "../../storage/directories";
import fileUtil from "./fileUtil";
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import bridgeSource from "./rc8650Bridge";

export interface Rc8650Voice {
	/** rc8650:<voice number> */
	id: string,
	name: string,
}

export interface Rc8650Catalog {
	/** false when the library or a way to run it is missing (not Windows, say) */
	available: boolean,
	/** the firmware image in use, or null when the user hasn't added one */
	firmware: string | null,
	/** "RC8650" or "RC8660", from the firmware */
	chip: string,
	version: string,
	voices: Rc8650Voice[],
	/** why the voices couldn't be listed, when they couldn't */
	error?: string,
}

const FIRMWARE_EXTENSIONS = [".srec", ".srec.gz"];
const systemRoot = process.env.SystemRoot || process.env.windir || "";

function errorMessage(e:unknown): string {
	return e instanceof Error ? e.message : String(e);
}

function base64(text:string): string {
	return Buffer.from(text, "utf8").toString("base64");
}

function tempFile(ext:string): string {
	return path.join(os.tmpdir(), `wrapper-offline-${crypto.randomBytes(8).toString("hex")}${ext}`);
}

function removeQuiet(file:string) {
	try {
		if (fs.existsSync(file)) fs.unlinkSync(file);
	} catch (e) {}
}

function execFileText(exe:string, args:string[], timeout:number): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(exe, args, {
			windowsHide: true,
			timeout,
			maxBuffer: 4 * 1024 * 1024,
			encoding: "utf8",
		}, (err, stdout, stderr) => {
			if (err) {
				const message = String(stderr || "").trim() || String(stdout || "").trim() || err.message || "";
				return reject(new Error(message || `${path.basename(exe)} didn't answer`));
			}
			resolve(String(stdout));
		});
	});
}

/** the library, shipped next to the other resources */
function libraryPath(): string {
	return path.join(Directories.static, "..", "rc8650", "rc8650_64.dll");
}

/** where firmware the user adds is kept */
export function firmwareFolder(): string {
	return path.join(Directories.userData, "rc8650", "firmware");
}

function isFirmwareName(name:string): boolean {
	const lower = name.toLowerCase();
	return FIRMWARE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function firmwareIn(folder:string): string[] {
	try {
		return fs.readdirSync(folder)
			.filter(isFirmwareName)
			.map((name) => path.join(folder, name))
			.filter((p) => fs.statSync(p).isFile())
			// the newest first, so a firmware just added is the one used
			.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
	} catch (e) {
		return [];
	}
}

/** the firmware to use: the user's own, else the RC8650 NVDA add-on's */
function findFirmware(): string | null {
	const folders = [firmwareFolder()];
	if (process.env.APPDATA) {
		folders.push(path.join(process.env.APPDATA, "nvda", "rc8650", "firmware"));
	}
	for (const folder of folders) {
		const found = firmwareIn(folder);
		if (found.length) return found[0];
	}
	return null;
}

/* ---------- the bridge ---------- */

let bridgeBuild:Promise<string | null> | null = null;

function getBridge(): Promise<string | null> {
	bridgeBuild ||= buildBridge();
	return bridgeBuild;
}

async function buildBridge(): Promise<string | null> {
	const csc = [
		path.join(systemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
		path.join(systemRoot, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe"),
	].find((p) => systemRoot.length > 0 && fs.existsSync(p));
	if (!csc) {
		console.warn("The .NET Framework compiler (csc.exe) wasn't found, so RC8650 voices aren't offered.");
		return null;
	}
	const hash = crypto.createHash("sha1").update(bridgeSource).digest("hex").slice(0, 12);
	const dir = path.join(os.tmpdir(), "wrapper-offline-rc8650", hash);
	const exe = path.join(dir, "rc8650bridge.exe");
	if (fs.existsSync(exe)) return exe;
	try {
		await fs.promises.mkdir(dir, { recursive: true });
		const source = path.join(dir, "rc8650bridge.cs");
		await fs.promises.writeFile(source, bridgeSource, "utf8");
		await execFileText(csc, [
			"/nologo",
			"/platform:x64",
			"/target:exe",
			`/out:${exe}`,
			source,
		], 60000);
		if (fs.existsSync(exe)) return exe;
		console.warn("The RC8650 bridge couldn't be built, so RC8650 voices aren't offered.");
	} catch (e) {
		console.warn("The RC8650 bridge couldn't be built, so RC8650 voices aren't offered:", errorMessage(e));
	}
	removeQuiet(exe);
	return null;
}

interface BridgeList {
	chip: number,
	version: string,
	voices: string[],
}

async function listWith(exe:string, firmware:string): Promise<BridgeList> {
	const text = (await execFileText(exe, ["list", libraryPath(), firmware], 30000)).trim();
	if (!text) throw new Error("The RC8650 didn't answer.");
	const json = JSON.parse(Buffer.from(text, "base64").toString("utf8"));
	return {
		chip: Number(json.chip) || 0,
		version: String(json.version || ""),
		voices: Array.isArray(json.voices) ? json.voices.map(String) : [],
	};
}

/* ---------- catalog ---------- */

let catalog:Promise<Rc8650Catalog> | null = null;

export function getRc8650Voices(): Promise<Rc8650Catalog> {
	catalog ||= loadCatalog();
	return catalog;
}

async function loadCatalog(): Promise<Rc8650Catalog> {
	const empty:Rc8650Catalog = { available: false, firmware: null, chip: "RC8650", version: "", voices: [] };
	if (process.platform != "win32" || process.arch != "x64" || !fs.existsSync(libraryPath())) {
		return empty;
	}
	const firmware = findFirmware();
	if (!firmware) return { ...empty, available: true };
	const exe = await getBridge();
	if (!exe) return empty;
	try {
		const info = await listWith(exe, firmware);
		return {
			available: true,
			firmware,
			chip: info.chip == 8660 ? "RC8660" : "RC8650",
			version: info.version,
			voices: info.voices.map((name, i) => ({ id: `rc8650:${i}`, name })),
		};
	} catch (e) {
		console.warn("RC8650 voices couldn't be listed:", errorMessage(e));
		return { ...empty, available: true, firmware, error: errorMessage(e) };
	}
}

/**
 * adds a firmware image the user chose. it's tried before it's kept, so a
 * file that isn't firmware is turned down with a reason instead of leaving
 * the voices broken
 */
export async function addRc8650Firmware(tempPath:string, originalName:string): Promise<Rc8650Catalog> {
	if (process.platform != "win32" || !fs.existsSync(libraryPath())) {
		throw new Error("RC8650 voices only work on 64-bit Windows.");
	}
	const exe = await getBridge();
	if (!exe) throw new Error("RC8650 voices need the .NET Framework 4, which wasn't found on this computer.");
	// keep a gzipped image's extension, so it's recognised as one later
	const gz = fs.readFileSync(tempPath).subarray(0, 2);
	const ext = gz[0] == 0x1f && gz[1] == 0x8b ? ".srec.gz" : ".srec";
	const base = path.basename(originalName || "firmware")
		.replace(/(\.srec)?(\.gz)?$/i, "")
		.replace(/[^\w.-]+/g, "_") || "firmware";
	try {
		await listWith(exe, tempPath);
	} catch (e) {
		throw new Error(`That file isn't RC8650 or RC8660 firmware the voices can use. ${errorMessage(e)}`);
	}
	const folder = firmwareFolder();
	await fs.promises.mkdir(folder, { recursive: true });
	// only one image is kept, so it's always clear which one is in use
	for (const old of firmwareIn(folder)) removeQuiet(old);
	await fs.promises.copyFile(tempPath, path.join(folder, base + ext));
	catalog = null;
	return getRc8650Voices();
}

/* ---------- speaking ---------- */

export function isRc8650Voice(id:string): boolean {
	return /^rc8650:\d+$/i.test(id);
}

/** the voice's name, for saving a line's title */
export async function rc8650VoiceLabel(id:string): Promise<string | null> {
	if (!isRc8650Voice(id)) return null;
	const c = await getRc8650Voices();
	const v = c.voices.find((v) => v.id == id.toLowerCase());
	return v ? `${c.chip} ${v.name}` : "RC8650 voice";
}

async function wavToMp3(wav:Buffer): Promise<Buffer> {
	const stream = await fileUtil.convertToMp3(Readable.from(wav), "wav");
	const chunks:Buffer[] = [];
	for await (const chunk of stream as unknown as AsyncIterable<Buffer>) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as any));
	}
	return Buffer.concat(chunks);
}

export async function synthesizeRc8650Voice(id:string, text:string): Promise<Buffer> {
	// the chip's input buffer is 2 KB; a line is far shorter than that anyway
	text = text.trim().slice(0, 1500);
	if (!text) throw new Error("There's nothing to say.");
	const c = await getRc8650Voices();
	if (!c.available) throw new Error("RC8650 voices only work on 64-bit Windows.");
	if (!c.firmware) throw new Error("The RC8650 needs its firmware file first. Choose RC8650 as the voice engine to add it.");
	const voice = c.voices.find((v) => v.id == id.toLowerCase());
	if (!voice) throw new Error("That RC8650 voice isn't in this firmware. Pick another voice.");
	const exe = await getBridge();
	if (!exe) throw new Error("RC8650 voices need the .NET Framework 4, which wasn't found on this computer.");
	const wav = tempFile(".wav");
	try {
		await execFileText(exe, [
			"speak",
			libraryPath(),
			c.firmware,
			id.slice("rc8650:".length),
			base64(text),
			base64(wav),
		], 120000);
		const data = await fs.promises.readFile(wav);
		if (data.length <= 44) throw new Error("The RC8650 made no sound for that line.");
		return await wavToMp3(data);
	} finally {
		removeQuiet(wav);
	}
}
