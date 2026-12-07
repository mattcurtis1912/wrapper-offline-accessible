/*
microsoft speech voices installed on this computer
 SAPI 5 is reached through PowerShell and System.Speech. SAPI 4 is 32-bit COM
 only, so it's reached through a tiny 32-bit program compiled on first use
 (see sapi4Bridge.ts). both are optional: a machine without them simply gets
 no SAPI engines in the voice list. SAPI 4 voices are checked in the
 background, so a broken voice is marked instead of hiding the whole engine
*/
import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import fileUtil from "./fileUtil";
import sapi4Source from "./sapi4Bridge";
import { escapeSapi4Backslashes, hasSapi4Tags, sapi5Markup } from "./sapiTags";

export interface SapiVoice {
	/** sapi5:<voice name> or sapi4:<mode guid> */
	id: string,
	name: string,
	language: string,
	languageName: string,
	gender: "" | "male" | "female",
	country: string,
	engine: "sapi5" | "sapi4",
	/** SAPI 4 only: false when a test found that it can't make audio, undefined until it's checked */
	working?: boolean,
}

export interface SapiCatalog {
	sapi5: SapiVoice[],
	sapi4: SapiVoice[],
}

const systemRoot = process.env.SystemRoot || process.env.windir || "";
const powerShellPaths = [
	path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
	// some voices are only registered for 32-bit programs
	path.join(systemRoot, "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe"),
].filter((p) => systemRoot.length > 0 && fs.existsSync(p));

const SAPI4_ENUM_CLSID = "D67C0280-C743-11cd-80E5-00AA003E4B50";

const SAPI5_LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
	Add-Type -AssemblyName System.Speech
	$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
	$list = @()
	foreach ($v in $synth.GetInstalledVoices()) {
		if (-not $v.Enabled) { continue }
		$info = $v.VoiceInfo
		$list += [pscustomobject]@{
			name = $info.Name
			culture = $info.Culture.Name
			language = $info.Culture.DisplayName
			gender = $info.Gender.ToString()
		}
	}
	$synth.Dispose()
	$json = ConvertTo-Json -InputObject @($list) -Compress -Depth 3
	if ($null -eq $json) { $json = '[]' }
	[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
} catch {
	[Console]::Out.Write('')
}
`;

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
				// the .NET compiler writes its errors to stdout, so include that
				// when there's nothing on stderr (eg. an unbuilt SAPI 4 bridge)
				const message = String(stderr || "").trim() || String(stdout || "").trim() || err.message || "";
				return reject(new Error(`${path.basename(exe)} failed: ${message || "it didn't answer"}`));
			}
			resolve(String(stdout));
		});
	});
}

function runPowerShell(exe:string, script:string, timeout:number): Promise<string> {
	const encoded = Buffer.from(script, "utf16le").toString("base64");
	return execFileText(exe, [
		"-NoProfile",
		"-NonInteractive",
		"-ExecutionPolicy", "Bypass",
		"-EncodedCommand", encoded,
	], timeout);
}

/* ---------- SAPI 5 ---------- */

async function listSapi5From(exe:string): Promise<SapiVoice[]> {
	const text = (await runPowerShell(exe, SAPI5_LIST_SCRIPT, 30000)).trim();
	if (!text) return [];
	const json = JSON.parse(Buffer.from(text, "base64").toString("utf8"));
	const rows = Array.isArray(json) ? json : [json];
	return rows
		.filter((r) => r && r.name)
		.map((r) => ({
			id: `sapi5:${String(r.name).trim()}`,
			name: String(r.name).trim(),
			language: String(r.culture || "").trim(),
			languageName: String(r.language || r.culture || "Windows").trim(),
			gender: (/female/i.test(r.gender) ? "female" : /male/i.test(r.gender) ? "male" : "") as SapiVoice["gender"],
			country: "",
			engine: "sapi5" as const,
		}));
}

async function listSapi5(): Promise<SapiVoice[]> {
	const lists = await Promise.all(powerShellPaths.map((exe) =>
		listSapi5From(exe).catch((e) => {
			console.warn("SAPI 5 voices couldn't be listed:", errorMessage(e));
			return [];
		})
	));
	const seen = new Set<string>();
	const voices:SapiVoice[] = [];
	for (const list of lists) {
		for (const voice of list) {
			const key = voice.name.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			voices.push(voice);
		}
	}
	return voices.sort((a, b) =>
		a.languageName.localeCompare(b.languageName) || a.name.localeCompare(b.name));
}

function sapi5Script(voice:string, text:string, out:string, lang:string): string {
	// SAPI 4 tags (\spd=245\ and so on) are spoken as words by SAPI 5, so they're
	// turned into the SSML it understands. ordinary text is spoken as it is
	const markup = sapi5Markup(text, lang);
	const speak = markup === null ? "$synth.Speak($text)" : "$synth.SpeakSsml($text)";
	// the markup is what gets spoken when there is some; otherwise the text
	const spoken = markup ?? text;
	return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$name = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64(voice)}'))
$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64(spoken)}'))
$out = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64(out)}'))
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
	$synth.SelectVoice($name)
	$synth.SetOutputToWaveFile($out)
	${speak}
} finally {
	$synth.Dispose()
}
`;
}

async function wavToMp3(wav:Buffer): Promise<Buffer> {
	const stream = await fileUtil.convertToMp3(Readable.from(wav), "wav");
	const chunks:Buffer[] = [];
	for await (const chunk of stream as unknown as AsyncIterable<Buffer>) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as any));
	}
	return Buffer.concat(chunks);
}

async function synthesizeSapi5(voice:string, text:string, lang = "en-US"): Promise<Buffer> {
	const wav = tempFile(".wav");
	const script = sapi5Script(voice, text, wav, lang);
	try {
		let lastError:unknown = null;
		for (const exe of powerShellPaths) {
			try {
				removeQuiet(wav);
				await runPowerShell(exe, script, 90000);
				const data = await fs.promises.readFile(wav);
				if (data.length <= 44) throw new Error("The voice made no sound.");
				return await wavToMp3(data);
			} catch (e) {
				lastError = e;
			}
		}
		throw lastError instanceof Error ? lastError : new Error("The voice couldn't be used.");
	} finally {
		removeQuiet(wav);
	}
}

/* ---------- SAPI 4 ---------- */

/** checks the registry for the SAPI 4 enumerator before trying to build the bridge */
function sapi4Registered(): Promise<boolean> {
	const subkey = `SOFTWARE\\Classes\\CLSID\\{${SAPI4_ENUM_CLSID}}`;
	const query = (hive:string, extra:string[]) => new Promise<boolean>((resolve) => {
		execFile("reg.exe", ["query", `${hive}\\${subkey}`, ...extra], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err));
	});
	// SAPI 4 is 32-bit, and some installers register voices for one user only
	const views = (extra:string[]) => query("HKLM", extra).then((found) => found || query("HKCU", extra));
	return views(["/reg:32"]).then((found) => found || views([]));
}

let bridgeBuild:Promise<string | null> | null = null;

function getSapi4Bridge(): Promise<string | null> {
	bridgeBuild ||= buildSapi4Bridge();
	return bridgeBuild;
}

async function buildSapi4Bridge(): Promise<string | null> {
	const csc = path.join(systemRoot, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe");
	if (!fs.existsSync(csc)) {
		console.warn("SAPI 4 is installed, but the .NET Framework compiler (csc.exe) wasn't found, so SAPI 4 isn't offered.");
		return null;
	}
	const hash = crypto.createHash("sha1").update(sapi4Source).digest("hex").slice(0, 12);
	const dir = path.join(os.tmpdir(), "wrapper-offline-sapi4", hash);
	const exe = path.join(dir, "sapi4bridge.exe");
	if (fs.existsSync(exe)) return exe;
	try {
		await fs.promises.mkdir(dir, { recursive: true });
		const source = path.join(dir, "sapi4bridge.cs");
		await fs.promises.writeFile(source, sapi4Source, "utf8");
		await execFileText(csc, [
			"/nologo",
			"/platform:x86",
			"/target:exe",
			`/out:${exe}`,
			source,
		], 60000);
		if (fs.existsSync(exe)) return exe;
		console.warn("SAPI 4 is installed, but its bridge couldn't be built, so SAPI 4 isn't offered.");
	} catch (e) {
		console.warn("SAPI 4 is installed, but its bridge couldn't be built, so SAPI 4 isn't offered:", errorMessage(e));
	}
	removeQuiet(exe);
	return null;
}

async function listSapi4Bridge(exe:string): Promise<SapiVoice[]> {
	const text = (await execFileText(exe, ["list"], 30000)).trim();
	if (!text) throw new Error("The SAPI 4 bridge didn't answer.");
	const json = JSON.parse(Buffer.from(text, "base64").toString("utf8"));
	const rows = Array.isArray(json) ? json : [];
	return rows
		.filter((r) => r && r.guid)
		.map((r) => ({
			id: `sapi4:${String(r.guid).toLowerCase()}`,
			name: String(r.name || r.speaker || "SAPI 4 voice").trim(),
			language: String(r.language || "").trim(),
			languageName: String(r.languageName || r.language || "SAPI 4").trim(),
			gender: (r.gender == "female" || r.gender == "male" ? r.gender : "") as SapiVoice["gender"],
			country: "",
			engine: "sapi4" as const,
		}));
}

/** a short, silent check that the bridge can really write audio for a voice */
async function selfTestSapi4(exe:string, guid:string): Promise<void> {
	const wav = tempFile(".wav");
	try {
		// a short word to a file should be quick; don't hold up the voice list
		// for a minute if a voice is broken
		await execFileText(exe, ["speak", guid, base64("Test"), base64(wav)], 8000);
		const size = (await fs.promises.stat(wav)).size;
		if (size <= 44) throw new Error("The voice made an empty file.");
	} finally {
		removeQuiet(wav);
	}
}

let sapi4Probe: Promise<void> | null = null;

/**
 * checks the voices one at a time, in the background. a voice list must never
 * wait for a slow or broken voice, and one broken voice must never hide the
 * engine: it's marked as not working, and the other voices stay usable
 */
function probeSapi4Voices(exe:string, voices:SapiVoice[]): Promise<void> {
	if (!sapi4Probe) {
		sapi4Probe = (async () => {
			for (const voice of voices) {
				if (voice.working !== undefined) continue;
				try {
					await selfTestSapi4(exe, voice.id.slice("sapi4:".length));
					voice.working = true;
				} catch (e) {
					voice.working = false;
					console.warn(`SAPI 4 voice ${voice.name} couldn't make audio:`, errorMessage(e));
				}
			}
		})();
		sapi4Probe.then(() => { sapi4Probe = null; }, () => { sapi4Probe = null; });
	}
	return sapi4Probe;
}

async function listSapi4(): Promise<SapiVoice[]> {
	if (!(await sapi4Registered())) return [];
	const exe = await getSapi4Bridge();
	if (!exe) return [];
	const voices = await listSapi4Bridge(exe);
	if (!voices.length) return [];
	// start the per-voice checks once this answer has gone out, so the first
	// voice list is never held up by them
	const timer = setTimeout(() => {
		probeSapi4Voices(exe, voices).catch(() => {});
	}, 0);
	if (typeof timer.unref == "function") timer.unref();
	return voices;
}

async function synthesizeSapi4(voice:SapiVoice, text:string): Promise<Buffer> {
	const exe = await getSapi4Bridge();
	if (!exe) throw new Error("SAPI 4 isn't available on this computer.");
	const wav = tempFile(".wav");
	try {
		// only parse tags when there are some: plain text with a backslash is
		// otherwise read as a tag and loses part of the line. when there are
		// tags, any other backslashes (a path, say) are escaped so they're read
		const tagged = hasSapi4Tags(text);
		const spoken = tagged ? escapeSapi4Backslashes(text) : text;
		await execFileText(exe, [
			"speak",
			voice.id.slice("sapi4:".length),
			base64(spoken),
			base64(wav),
			...(tagged ? ["tagged"] : []),
		], 120000);
		const data = await fs.promises.readFile(wav);
		if (data.length <= 44) throw new Error("The voice made no sound.");
		voice.working = true;
		return await wavToMp3(data);
	} finally {
		removeQuiet(wav);
	}
}

/* ---------- shared ---------- */

let catalog:Promise<SapiCatalog> | null = null;

export function getSapiVoices(): Promise<SapiCatalog> {
	catalog ||= loadSapiVoices();
	return catalog;
}

async function loadSapiVoices(): Promise<SapiCatalog> {
	if (process.platform != "win32") {
		return { sapi5: [], sapi4: [] };
	}
	const [sapi5, sapi4] = await Promise.all([
		listSapi5().catch((e) => {
			console.warn("SAPI 5 voices couldn't be listed:", errorMessage(e));
			return [];
		}),
		listSapi4().catch((e) => {
			console.warn("SAPI 4 voices couldn't be listed:", errorMessage(e));
			return [];
		}),
	]);
	return { sapi5, sapi4 };
}

export function isSapiVoice(id:string): boolean {
	return /^sapi[45]:/i.test(id);
}

/** the friendly name of a SAPI voice, for saving a line's title */
export async function sapiVoiceLabel(id:string): Promise<string | null> {
	if (/^sapi5:/i.test(id)) {
		return id.slice("sapi5:".length);
	}
	if (/^sapi4:/i.test(id)) {
		const voices = await getSapiVoices();
		return voices.sapi4.find((v) => v.id == id.toLowerCase())?.name ?? "SAPI 4 voice";
	}
	return null;
}

export async function synthesizeSapiVoice(id:string, text:string): Promise<Buffer> {
	text = text.trim().slice(0, 2000);
	if (!text) throw new Error("There's nothing to say.");
	if (/^sapi5:/i.test(id)) {
		const name = id.slice("sapi5:".length);
		const voices = await getSapiVoices();
		const voice = voices.sapi5.find((v) => v.name == name);
		if (!voice) {
			throw new Error("That SAPI 5 voice isn't installed any more. Pick another voice.");
		}
		return synthesizeSapi5(name, text, voice.language || "en-US");
	}
	if (/^sapi4:/i.test(id)) {
		const voices = await getSapiVoices();
		const voice = voices.sapi4.find((v) => v.id == id.toLowerCase());
		if (!voice) {
			throw new Error("That SAPI 4 voice isn't installed any more. Pick another voice.");
		}
		if (voice.working === false) {
			throw new Error(`The SAPI 4 voice ${voice.name} couldn't make audio on this computer. Pick another voice.`);
		}
		return synthesizeSapi4(voice, text);
	}
	throw new Error("That voice isn't supported.");
}
