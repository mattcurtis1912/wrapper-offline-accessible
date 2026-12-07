/*
mp4 export
 turns a saved video into an mp4 file you can upload anywhere.

 picture: the video is played by the real flash player in a small window
 that never takes focus. every frame the player paints is recorded, then
 lined up on a steady 24 frames per second clock (the movie's frame rate).
 the exporter presses play itself once the player has loaded, and takes the
 first change on screen after that as the start of the video.

 sound: the soundtrack isn't recorded from the speakers (that would pick up
 the screen reader too). it's mixed with ffmpeg straight from the movie's
 sound list: the same files, start times, volumes and fades the player uses.
*/
import { BrowserWindow, NativeImage, screen } from "electron";
import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import Directories from "./storage/directories";
import fs from "fs";
import { join } from "path";
import os from "os";
import { performance } from "perf_hooks";
import { path as ffmpegPath } from "@ffmpeg-installer/ffmpeg";
import { EXPORT_MARKER_FILE } from "./server/utils/movieParser";
import MovieModel from "./server/models/movie";
import { playableSound } from "./server/utils/swfSound";
import { XmlDocument } from "xmldoc";

const FPS = 24;

/**
 * deletes a file if it exists. (fs.rmSync isn't in the Node 12 that Electron 11
 * runs, even though the build machine's Node has it)
 */
function removeFile(file:string) {
	try {
		if (fs.existsSync(file)) fs.unlinkSync(file);
	} catch (e) {}
}

/** deletes a folder and everything in it, without fs.rmSync */
function removeDir(dir:string) {
	if (!fs.existsSync(dir)) return;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, entry.name);
		if (entry.isDirectory()) removeDir(p);
		else removeFile(p);
	}
	try {
		fs.rmdirSync(dir);
	} catch (e) {}
}

export type ExportState = "preparing" | "loading" | "recording" | "mixing" | "done" | "failed" | "cancelled";

export interface ExportJob {
	id: string,
	movieId: string,
	title: string,
	state: ExportState,
	/** 0 to 100 for the whole export */
	percent: number,
	/** what's happening, in words */
	message: string,
	/** full path of the finished mp4 */
	file?: string,
	fileName?: string,
	/** sounds that couldn't be used, by name */
	skippedSounds: string[],
	durationSeconds: number,
	/** the longest pause between two pictures while recording, in ms */
	longestGapMs?: number,
	/** how many scene starts were lined up using the markers */
	scenesLinedUp?: number,
	/** average time to handle one picture while recording, in ms */
	handlerMs?: number,
	error?: string,
	cancel: () => void,
}

interface MovieSoundInfo {
	file: string,
	path: string,
	startFrame: number,
	stopFrame: number,
	trimStart: number,
	trimEnd: number,
	vol: number,
	fadeIn: number,
	fadeOut: number,
	tts: boolean,
}

const jobs = new Map<string, ExportJob>();
let running:ExportJob | null = null;

export function getJob(id:string) {
	return jobs.get(id);
}

/** a job's details without the cancel function, for sending as json */
export function jobInfo(job:ExportJob) {
	const { cancel, ...rest } = job;
	return rest;
}

/**
 * starts exporting a video. only one export runs at a time, since it plays
 * the video in real time
 */
export function startExport(movieId:string): ExportJob {
	if (running) {
		throw new Error(`Another video is being exported (${running.title}). Wait for it to finish or cancel it first.`);
	}
	const xmlPath = join(Directories.saved, `${movieId}.xml`);
	if (!fs.existsSync(xmlPath)) {
		throw new Error("This video couldn't be found.");
	}
	let cancelled = false;
	const cleanups:(() => void)[] = [];
	const job:ExportJob = {
		id: Math.random().toString(36).slice(2, 10),
		movieId,
		title: "",
		state: "preparing",
		percent: 0,
		message: "Getting ready",
		skippedSounds: [],
		durationSeconds: 0,
		cancel: () => {
			if (["done", "failed", "cancelled"].includes(job.state)) return;
			cancelled = true;
			job.state = "cancelled";
			job.message = "Export cancelled";
			for (const c of cleanups.splice(0)) {
				try { c(); } catch (e) {}
			}
			// free up the exporter now: the cancelled run may be waiting on a
			// page load that never finishes once its window is closed
			if (running == job) running = null;
		},
	};
	jobs.set(job.id, job);
	running = job;
	const isCancelled = () => cancelled;
	run(job, xmlPath, isCancelled, cleanups)
		.catch((e) => {
			if (!cancelled) {
				console.error("Export failed:", e);
				job.state = "failed";
				job.error = String(e?.message || e);
				job.message = "Export failed: " + job.error;
			}
		})
		.finally(() => {
			for (const c of cleanups.splice(0)) {
				try { c(); } catch (e) {}
			}
			if (running == job) running = null;
		});
	return job;
}

async function run(job:ExportJob, xmlPath:string, isCancelled:() => boolean, cleanups:(() => void)[]) {
	const xml = new XmlDocument(fs.readFileSync(xmlPath, "utf8"));
	job.title = xml.childNamed("meta")?.childNamed("title")?.val?.trim() || "Untitled";

	const copy = makeExportCopy(fs.readFileSync(xmlPath, "utf8"), EXPORT_MARKER_FILE);
	const totalFrames = copy.totalFrames;
	if (totalFrames <= 0) {
		throw new Error("This video has no scenes.");
	}
	job.durationSeconds = totalFrames / FPS;
	const wide = xml.attr.isWide != "0";

	const tmp = fs.mkdtempSync(join(os.tmpdir(), "wo-export-"));
	cleanups.push(() => removeDir(tmp));

	// the soundtrack's files
	job.message = "Preparing the sounds";
	const sounds = await prepareSounds(xml, tmp, job);
	if (isCancelled()) return;

	// record the picture
	const videoPath = join(tmp, "picture.mp4");
	// the player plays the marked copy, which only exists in memory
	const copyId = "a11yexport" + job.id;
	MovieModel.exportCopies.set(copyId, Buffer.from(copy.xml, "utf8"));
	cleanups.push(() => MovieModel.exportCopies.delete(copyId));
	await recordPicture(job, copy, copyId, wide, videoPath, isCancelled, cleanups);
	if (isCancelled()) return;

	// mix the sound and put it all together
	job.state = "mixing";
	job.percent = 92;
	job.message = "Mixing the sound and saving the MP4 file";
	const outName = uniqueName(Directories.export, safeFileName(job.title), ".mp4");
	const outPath = join(Directories.export, outName);
	await mixAndMux(videoPath, sounds, totalFrames, outPath, cleanups);
	if (isCancelled()) {
		removeFile(outPath);
		return;
	}
	job.file = outPath;
	job.fileName = outName;
	job.state = "done";
	job.percent = 100;
	job.message = `Saved ${outName}`;
}

/*
sounds
*/

async function prepareSounds(xml:XmlDocument, tmp:string, job:ExportJob): Promise<MovieSoundInfo[]> {
	const list:MovieSoundInfo[] = [];
	const ready = new Map<string, string | null>();
	// sounds linked to a character are voices, recorded or text to speech
	const voices = new Set<string>();
	for (const l of xml.childrenNamed("linkage")) {
		const id = l.val.split(",")[0]?.trim();
		if (id) voices.add(id);
	}
	let n = 0;
	for (const el of xml.childrenNamed("sound")) {
		const file = el.childNamed("sfile")?.val?.trim();
		if (!file) continue;
		if (el.attr.enable == "N") continue;
		if (!ready.has(file)) {
			ready.set(file, soundFile(file, tmp, n++));
		}
		const path = ready.get(file);
		if (!path) {
			const name = el.childNamed("ttsdata")?.childNamed("text")?.val?.trim() || file;
			if (!job.skippedSounds.includes(name)) job.skippedSounds.push(name);
			continue;
		}
		const fadein = el.childNamed("fadein");
		const fadeout = el.childNamed("fadeout");
		list.push({
			file,
			path,
			startFrame: Number(el.childNamed("start")?.val) || 1,
			stopFrame: Number(el.childNamed("stop")?.val) || 1,
			trimStart: Number(el.childNamed("trimStart")?.val) || 0,
			trimEnd: Number(el.childNamed("trimEnd")?.val) || 0,
			vol: el.attr.vol === undefined ? 1 : Number(el.attr.vol),
			fadeIn: Number(fadein?.attr.duration) || 0,
			fadeOut: Number(fadeout?.attr.duration) || 0,
			tts: el.attr.tts == "1" || voices.has(el.attr.id),
		});
	}
	return list;
}

/**
 * finds a sound's file, or makes a playable copy of it
 * @returns the path, or null when it can't be used
 */
function soundFile(file:string, tmp:string, n:number): string | null {
	const dot = file.indexOf(".");
	const themeId = file.slice(0, dot), id = file.slice(dot + 1);
	if (dot < 1 || !id || id.includes("/") || id.includes("\\") || id.includes("..")) {
		return null;
	}
	const path = themeId == "ugc" ?
		join(Directories.asset, id) :
		join(Directories.store, themeId, "sound", id);
	if (!fs.existsSync(path)) {
		return null;
	}
	if (themeId == "ugc") {
		return path;
	}
	// theme sounds may be mp3s inside (encrypted) flash files
	const mp3 = playableSound(fs.readFileSync(path));
	if (!mp3) {
		return null;
	}
	const out = join(tmp, `sound${n}.mp3`);
	fs.writeFileSync(out, mp3);
	return out;
}

/** how long a sound file really is, in seconds (ffmpeg decodes it) */
async function audioLength(path:string): Promise<number> {
	const { stderr } = await runFfmpeg(["-hide_banner", "-nostdin", "-i", path, "-vn", "-f", "null", "-"]);
	const times = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
	const last = times.pop();
	if (!last) return 0;
	return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}

async function mixAndMux(videoPath:string, sounds:MovieSoundInfo[], totalFrames:number, outPath:string, cleanups:(() => void)[]) {
	const total = totalFrames / FPS;
	const args = ["-hide_banner", "-nostdin", "-y", "-i", videoPath];
	const filters:string[] = [];
	const labels:string[] = [];
	const lengths = new Map<string, number>();
	let input = 1;
	for (const s of sounds) {
		const start = (s.startFrame - 1) / FPS;
		if (start >= total) continue;
		const trimStart = s.trimStart / FPS;
		// the frames it covers on the timeline
		let len = (s.stopFrame - s.startFrame + 1) / FPS;
		len = Math.min(len, total - start);
		if (len <= 0) continue;
		if (!lengths.has(s.path)) {
			lengths.set(s.path, await audioLength(s.path));
		}
		const fileLen = lengths.get(s.path) - trimStart;
		// music stretched past its end starts over, like in the player.
		// voices never repeat
		const loop = !s.tts && fileLen > 0.5 && len > fileLen + 0.5;
		if (loop) args.push("-stream_loop", "-1");
		args.push("-i", s.path);
		const parts = [`[${input}:a]aresample=44100`, "aformat=channel_layouts=stereo"];
		if (trimStart > 0) parts.push(`atrim=start=${trimStart.toFixed(3)}`, "asetpts=PTS-STARTPTS");
		parts.push(`atrim=duration=${len.toFixed(3)}`, "asetpts=PTS-STARTPTS");
		parts.push(`volume=${Math.max(0, s.vol).toFixed(3)}`);
		const played = loop ? len : Math.min(len, Math.max(fileLen, 0));
		if (s.fadeIn > 0) {
			parts.push(`afade=t=in:st=0:d=${Math.min(s.fadeIn / FPS, played).toFixed(3)}`);
		}
		if (s.fadeOut > 0) {
			const d = Math.min(s.fadeOut / FPS, played);
			parts.push(`afade=t=out:st=${Math.max(0, played - d).toFixed(3)}:d=${d.toFixed(3)}`);
		}
		const ms = Math.round(start * 1000);
		if (ms > 0) parts.push(`adelay=${ms}|${ms}`);
		// every input lasts the whole video, so the mixer's level stays fixed
		parts.push("apad", `atrim=duration=${total.toFixed(3)}`);
		filters.push(parts.join(",") + `[s${input}]`);
		labels.push(`[s${input}]`);
		input++;
	}
	if (labels.length == 0) {
		// silent video: still give it a (silent) sound track, some sites want one
		args.push("-f", "lavfi", "-t", total.toFixed(3), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
		args.push("-map", "0:v", "-map", "1:a");
	} else {
		// amix divides each input by the number of inputs; undo that, then
		// keep loud overlaps from clipping
		filters.push(`${labels.join("")}amix=inputs=${labels.length}:duration=longest:dropout_transition=0,volume=${labels.length},alimiter=limit=0.97[mix]`);
		args.push("-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[mix]");
	}
	args.push(
		"-c:v", "copy",
		"-c:a", "aac", "-b:a", "192k", "-ar", "44100",
		"-t", total.toFixed(3),
		"-movflags", "+faststart",
		outPath,
	);
	const { code, stderr } = await runFfmpeg(args, cleanups);
	if (code != 0) {
		removeFile(outPath);
		throw new Error("ffmpeg couldn't mix the sound: " + stderr.split("\n").filter(Boolean).slice(-3).join(" "));
	}
}

function runFfmpeg(args:string[], cleanups?:(() => void)[]): Promise<{ code:number, stderr:string }> {
	return new Promise((res, rej) => {
		const p = spawn(ffmpegPath, args, { windowsHide: true });
		let stderr = "";
		p.stderr.on("data", (d) => {
			stderr += d;
			if (stderr.length > 200000) stderr = stderr.slice(-100000);
		});
		p.stdout.resume();
		const kill = () => p.kill();
		cleanups?.push(kill);
		p.on("error", rej);
		p.on("close", (code) => {
			const i = cleanups?.indexOf(kill) ?? -1;
			if (i >= 0) cleanups.splice(i, 1);
			res({ code: code ?? -1, stderr });
		});
	});
}

/*
picture
*/

const sleep = (ms:number) => new Promise((r) => setTimeout(r, ms));

async function recordPicture(
	job:ExportJob,
	copy:ExportCopy,
	copyId:string,
	wide:boolean,
	outPath:string,
	isCancelled:() => boolean,
	cleanups:(() => void)[],
) {
	const { sceneStarts, totalFrames } = copy;
	const outW = wide ? 1280 : 960, outH = 720;
	// with markers, the player shows 10% more to the right and below, which
	// is cropped off again at the end
	const zoom = copy.marked ? EXPORT_ZOOM : 1;
	const display = screen.getPrimaryDisplay();
	const scale = display.scaleFactor || 1;
	let recW = outW * zoom;
	let recH = wide ? recW * 310 / 550 : outH * zoom;
	// keep the window on the screen
	const fit = Math.min(1, display.workArea.width * scale * 0.95 / recW, display.workArea.height * scale * 0.95 / recH);
	recW = Math.round(recW * fit);
	recH = Math.round(recH * fit);
	const win = new BrowserWindow({
		width: Math.round(recW / scale),
		height: Math.round(recH / scale),
		useContentSize: true,
		show: false,
		frame: false,
		resizable: false,
		focusable: false,
		skipTaskbar: true,
		title: "Exporting video",
		backgroundColor: "#000000",
		webPreferences: {
			plugins: true,
			backgroundThrottling: false,
			contextIsolation: true,
		},
	});
	cleanups.push(() => {
		if (!win.isDestroyed()) win.destroy();
	});
	win.webContents.setAudioMuted(true);
	// the player shows its controls when the mouse is over it; never let it
	win.setIgnoreMouseEvents(true);
	const area = display.workArea;
	win.setPosition(area.x + Math.max(0, area.width - win.getSize()[0]), area.y + Math.max(0, area.height - win.getSize()[1]));
	win.showInactive();

	job.state = "loading";
	job.message = "Loading the video in the player";
	job.percent = 1;

	// encoder: raw pictures in, h.264 out. it's started with the first
	// picture, once the size is known. the pictures go to ffmpeg as they are:
	// compressing them here would slow down this (main) thread, and pictures
	// waiting in line would get stamped late
	let encoder:ChildProcessWithoutNullStreams | null = null;
	let encErr = "";
	let encoderDone:Promise<number> = Promise.resolve(0);
	const startEncoder = (w:number, h:number) => {
		// (an even size, which the encoder needs)
		const crop = zoom > 1 ? `crop=trunc(iw*${EXPORT_KEEP}/2)*2:trunc(ih*${EXPORT_KEEP}/2)*2:0:0,` : "";
		const p = spawn(ffmpegPath, [
			"-hide_banner", "-nostdin", "-y",
			"-f", "rawvideo", "-pix_fmt", "bgra", "-s", `${w}x${h}`, "-framerate", String(FPS), "-i", "-",
			"-vf", `${crop}scale=${outW}:${outH}:flags=bicubic,format=yuv420p`,
			"-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
			"-r", String(FPS),
			outPath,
		], { windowsHide: true }) as ChildProcessWithoutNullStreams;
		p.stderr.on("data", (d) => {
			encErr = (encErr + d).slice(-5000);
		});
		encoderDone = new Promise<number>((res) => p.on("close", (c) => res(c ?? -1)));
		cleanups.push(() => p.kill());
		p.stdin.on("error", () => {});
		encoder = p;
	};

	let written = 0;
	let last:Buffer | null = null;
	let frameBytes = 0;
	const write = (bmp:Buffer) => {
		encoder.stdin.write(bmp);
		written++;
	};

	/*
	timing: the output follows the movie's own frame numbers. each scene is
	anchored to the moment its marker showed up, so a slow scene start in the
	player can't push everything after it out of step with the sound. without
	markers there's one anchor, at the start
	*/
	let started = false;
	let marked = copy.marked;
	let scene = 0;
	let anchorFrame = 0, anchorTime = 0;
	const sceneEnd = () => marked ? (sceneStarts[scene + 1] ?? totalFrames) : totalFrames;
	let finished = false;
	let resolveDone:() => void;
	const done = new Promise<void>((r) => resolveDone = r);
	job.longestGapMs = 0;
	job.scenesLinedUp = 0;
	let lastFrameAt = 0;
	let busyMs = 0, handled = 0;

	/** writes the last picture for every frame up to `upTo` (not past this scene) */
	const fillTo = (upTo:number) => {
		const end = Math.min(upTo, sceneEnd(), totalFrames);
		while (written < end) write(last);
	};
	const progress = () => {
		job.percent = Math.min(90, 2 + Math.round(written / totalFrames * 88));
		job.message = `Recording: ${Math.floor(written / FPS)} of ${Math.ceil(totalFrames / FPS)} seconds`;
		if (written >= totalFrames && !finished) {
			finished = true;
			resolveDone();
		}
	};
	/** moves on to scene `to`, which started at `time` */
	const enterScene = (to:number, time:number) => {
		// anything left of the scenes before it keeps their last picture
		while (written < Math.min(sceneStarts[to], totalFrames)) write(last);
		scene = to;
		anchorFrame = sceneStarts[to];
		anchorTime = time;
	};
	/** the frame the clock says we're at */
	const frameAt = (time:number) => anchorFrame + Math.floor((time - anchorTime) / 1000 * FPS);

	let firstPicture:{ at:number, bmp:Buffer, width:number, height:number } | null = null;
	const begin = (bmp:Buffer, width:number, height:number, at:number) => {
		started = true;
		anchorTime = at;
		lastFrameAt = performance.now();
		frameBytes = width * height * 4;
		startEncoder(width, height);
		last = bmp;
		job.state = "recording";
		job.message = `Recording: 0 of ${Math.ceil(totalFrames / FPS)} seconds`;
	};

	const onFrame = (image:NativeImage) => {
		if (finished) return;
		const now = performance.now();
		const size = image.getSize();
		const bmp = image.toBitmap();
		const mark = marked ? findMarker(bmp, size.width, size.height) : -1;
		if (!started) {
			// the player loads everything first, showing a black screen with a
			// small loading bar, then goes straight to the first frame. the video
			// starts with the first scene's marker, or without markers, the
			// first real picture. (if the marker never shows, the wait below
			// starts without it: a still picture doesn't send more frames)
			const picture = playerScreen(bmp, size.width, size.height) == "picture";
			if (picture) {
				firstPicture ??= { at: now, bmp, width: size.width, height: size.height };
				firstPicture.bmp = bmp;
			}
			if (marked ? mark == 0 : picture) {
				begin(bmp, size.width, size.height, marked ? now : firstPicture!.at);
			}
			return;
		}
		// a picture of a different size (shouldn't happen) can't go in the stream
		if (bmp.length != frameBytes) return;
		job.longestGapMs = Math.max(job.longestGapMs, Math.round(now - lastFrameAt));
		lastFrameAt = now;

		if (marked && mark >= 0 && mark != scene % 4) {
			// a new scene started. (if scenes too short to be seen went by, the
			// marker skips spots; the next scene with this spot is the one)
			let to = scene + 1;
			while (to % 4 != mark) to++;
			if (to < sceneStarts.length) {
				// this picture is the new scene's first
				fillTo(sceneEnd());
				enterScene(to, now);
				job.scenesLinedUp++;
				last = bmp;
				progress();
				return;
			}
		}
		// this picture shows from "now" on. everything before it is the last one
		fillTo(frameAt(now));
		last = bmp;
		progress();
		busyMs += performance.now() - now;
		handled++;
		job.handlerMs = Math.round(busyMs / handled * 10) / 10;
	};
	const api = `${process.env.API_SERVER_HOST}:${process.env.API_SERVER_PORT}`;
	await win.loadURL(`${api}/api/export/player?movieId=${encodeURIComponent(copyId)}&wide=${wide ? 1 : 0}&autostart=1`);
	// (after loading: the page gets a new view, which would drop an earlier subscription)
	win.webContents.beginFrameSubscription(false, onFrame);
	cleanups.push(() => {
		try { win.webContents.endFrameSubscription(); } catch (e) {}
	});
	const loadStart = Date.now();
	while (!started) {
		if (isCancelled()) return;
		if (Date.now() - loadStart > 180000) {
			throw new Error("The player took more than 3 minutes to load the video.");
		}
		// a picture but no marker after a second and a half: do without
		if (marked && firstPicture && performance.now() - firstPicture.at > 1500) {
			marked = false;
			begin(firstPicture.bmp, firstPicture.width, firstPicture.height, firstPicture.at);
			break;
		}
		await sleep(250);
	}

	// the screen doesn't repaint during still moments, so keep the clock
	// going. if a scene's marker never shows (eg. covered by something), move
	// on after a second and take it that the scene started on time
	const ticker = setInterval(() => {
		if (finished || !last) return;
		const now = performance.now();
		// allow a moment for a late paint before filling in
		fillTo(frameAt(now) - 2);
		if (marked && written >= sceneEnd() && scene + 1 < sceneStarts.length &&
			frameAt(now) > sceneEnd() + FPS) {
			const next = scene + 1;
			enterScene(next, anchorTime + (sceneStarts[next] - anchorFrame) / FPS * 1000);
		}
		progress();
	}, 200);
	cleanups.push(() => clearInterval(ticker));

	await Promise.race([
		done,
		new Promise<void>((r) => {
			const check = setInterval(() => {
				if (isCancelled()) {
					clearInterval(check);
					r();
				}
			}, 300);
			done.then(() => clearInterval(check));
		}),
	]);
	clearInterval(ticker);
	try { win.webContents.endFrameSubscription(); } catch (e) {}
	if (!win.isDestroyed()) win.destroy();
	if (isCancelled()) return;

	if (!encoder) throw new Error("Nothing was recorded.");
	encoder.stdin.end();
	const code = await encoderDone;
	if (code != 0) {
		throw new Error("ffmpeg couldn't encode the picture: " + encErr.split("\n").filter(Boolean).slice(-2).join(" "));
	}
}

/**
 * what the player shows, judged from a few hundred sample pixels:
 * - "blank": all one colour (the page before flash draws, or an empty scene)
 * - "loading": one colour with the loading bar in the middle
 * - "picture": anything else, which means the video is playing
 * @param bmp BGRA pixels
 */
function playerScreen(bmp:Buffer, width:number, height:number): "blank" | "loading" | "picture" {
	if (!width || !height || bmp.length < width * height * 4) return "blank";
	const r = bmp[0], g = bmp[1], b = bmp[2];
	let outside = 0, middle = 0;
	const stepX = Math.max(1, Math.floor(width / 64)), stepY = Math.max(1, Math.floor(height / 36));
	for (let y = 0; y < height; y += stepY) {
		const barRows = y > height * 0.4 && y < height * 0.6;
		for (let x = 0; x < width; x += stepX) {
			const i = (y * width + x) * 4;
			if (Math.abs(bmp[i] - r) + Math.abs(bmp[i + 1] - g) + Math.abs(bmp[i + 2] - b) <= 40) continue;
			if (barRows && x > width * 0.3 && x < width * 0.7) middle++;
			else outside++;
		}
	}
	if (outside > 3) return "picture";
	return middle > 0 ? "loading" : "blank";
}

/*
file names
*/

function safeFileName(title:string): string {
	const name = title
		.replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[. ]+$/, "")
		.slice(0, 100);
	return name || "Untitled";
}

function uniqueName(folder:string, base:string, ext:string): string {
	if (!fs.existsSync(folder)) {
		fs.mkdirSync(folder, { recursive: true });
	}
	let name = base + ext;
	for (let i = 2; fs.existsSync(join(folder, name)); i++) {
		name = `${base} (${i})${ext}`;
	}
	return name;
}

/*
scene markers
 the flash player sometimes takes a little longer than a frame to start a
 scene (setting up characters), so over a long video the picture would fall
 behind the sound. to line every scene up exactly, the exporter plays a copy
 of the video with the camera showing 10% more to the right and below (the
 player won't move the camera left or up past the stage edge). in the extra
 strip on the right it puts a small magenta square, in one of four spots
 that changes with every scene. the recording shows the moment each scene
 really starts; the extra strip is cropped off again, so the finished video
 looks just like the original.
 (the player hides props that are completely off the stage, so the square
 overlaps the stage edge by a hair: 0.8 units, about 2 pixels. the crop
 takes a few pixels more than the strip, so none of it ends up in the video)
*/

/** how much bigger the recorded view is than the real one */
export const EXPORT_ZOOM = 1.1;
/** the marker is 8 units wide at the normal camera size... */
const MARK_W = 8;
/** ...and pokes this far onto the stage */
const MARK_OVERLAP = 0.8;
/** share of the recorded width and height kept by the crop (strip + a bit more) */
export const EXPORT_KEEP = 1 / EXPORT_ZOOM - 2 / (550 * EXPORT_ZOOM);
/** the marker spots in the recorded picture, as fractions */
const SLOT_X = (550 - MARK_OVERLAP + MARK_W / 2) / (550 * EXPORT_ZOOM);
const SLOT_Y = [0.2, 0.4, 0.6, 0.8].map((y) => y / EXPORT_ZOOM);
/**
 * where the camera is: the effectAsset's <x> and <y> place it (47 and 24 for
 * the normal view); the zoom effect inside only sets its size. picture props
 * are drawn centred at their x, and 22.1 above their y, in those same units
 * (all measured in the player)
 */
const DEFAULT_CAMERA_X = 47, DEFAULT_CAMERA_Y = 24;
const PROP_SHIFT_X = -0.2, PROP_SHIFT_Y = 22.1;

export interface ExportCopy {
	xml: string,
	/** each scene's first frame, counting from 0 */
	sceneStarts: number[],
	totalFrames: number,
	/** false if the scenes couldn't be marked (the old timing is used) */
	marked: boolean,
}

/**
 * makes the marked copy of a movie xml (see above)
 */
export function makeExportCopy(xml:string, markerFile:string): ExportCopy {
	const sceneStarts:number[] = [];
	let totalFrames = 0;
	// (only wide videos: the default camera for the old 4:3 size isn't known)
	const marked = /\bisWide="1"/.test(xml.slice(0, xml.indexOf(">")));
	let n = 0;
	const out = xml.replace(/<scene\b[^>]*>[\s\S]*?<\/scene>/g, (scene) => {
		const open = scene.slice(0, scene.indexOf(">") + 1);
		const frames = Number(open.match(/\badelay="(\d+)"/)?.[1]) || 0;
		sceneStarts.push(totalFrames);
		totalFrames += frames;
		const i = n++;
		if (!marked) return scene;

		const body = scene.slice(open.length);
		// the camera: every zoom rectangle gets 10% bigger, to the right and down
		let view:number[] = [];
		// the first camera's position
		const camAsset = body.match(/<effectAsset\b[^>]*>(?:(?!<\/effectAsset>)[\s\S])*?type="ZOOM"[\s\S]*?<\/effectAsset>/)?.[0] ?? "";
		const camX = Number(camAsset.match(/<x>(-?[\d.]+)<\/x>/)?.[1] ?? DEFAULT_CAMERA_X);
		const camY = Number(camAsset.match(/<y>(-?[\d.]+)<\/y>/)?.[1] ?? DEFAULT_CAMERA_Y);
		let newBody = body.replace(/<effect\b[^>]*\btype="ZOOM"[^>]*>/g, (tag) => {
			const num = (name:string) => Number(tag.match(new RegExp(String.raw`\b${name}="(-?[\d.]+)"`))?.[1]);
			const x = num("x"), y = num("y"), w = num("w"), h = num("h");
			if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return tag;
			if (view.length == 0) view = [x, y, w, h];
			return tag
				.replace(/\bw="[^"]*"/, `w="${round(w * EXPORT_ZOOM)}"`)
				.replace(/\bh="[^"]*"/, `h="${round(h * EXPORT_ZOOM)}"`);
		});
		let maxIndex = 0;
		for (const m of body.matchAll(/\bindex="(\d+)"/g)) maxIndex = Math.max(maxIndex, Number(m[1]));
		if (view.length == 0) {
			// no camera: the player shows the whole stage. add one that shows a bit more
			view = [0, 0, 550, 310];
			maxIndex++;
			newBody = newBody.replace(/<\/scene>$/, `<effectAsset id="A11YEXPORTCAM" themecode="common" index="${maxIndex}">` +
				`<effect x="0" y="0" w="${round(550 * EXPORT_ZOOM)}" h="${round(310 * EXPORT_ZOOM)}" rotate="0" id="cut" type="ZOOM" isCut="true" isPan="false"/>` +
				`<x>47</x><y>24</y><width>550</width><height>354</height><speech>0</speech></effectAsset></scene>`);
		}
		const [, , vw, vh] = view;
		const k = vw / 550;
		const mx = camX + vw + (MARK_W / 2 - MARK_OVERLAP) * k + PROP_SHIFT_X;
		const my = camY + vh * EXPORT_ZOOM * SLOT_Y[i % 4] + PROP_SHIFT_Y;
		// the marker is 16 pixels; at the normal camera size, shown 8 wide
		const scale = round(k * MARK_W / 16);
		const marker = `<prop id="A11YEXPORTMARK" index="${maxIndex + 1}"><file>${markerFile}</file>` +
			`<x>${round(mx)}</x><y>${round(my)}</y><xscale>${scale}</xscale><yscale>${scale}</yscale>` +
			`<face>1</face><rotation>0</rotation></prop>`;
		// (it has to come before the camera, or the player skips it)
		const cam = newBody.indexOf("<effectAsset");
		newBody = cam >= 0 ?
			newBody.slice(0, cam) + marker + newBody.slice(cam) :
			newBody.replace(/<\/scene>$/, marker + "</scene>");
		return open + newBody;
	});
	return { xml: out, sceneStarts, totalFrames, marked };
}

function round(n:number) {
	return Math.round(n * 1000) / 1000;
}

/**
 * which marker spot (0 to 3) shows the magenta square, or -1 for none
 * @param bmp BGRA pixels of the recorded picture
 */
export function findMarker(bmp:Buffer, width:number, height:number): number {
	let found = -1;
	for (let k = 0; k < 4; k++) {
		const cx = Math.round(SLOT_X * width), cy = Math.round(SLOT_Y[k] * height);
		let hits = 0;
		for (let dy = -2; dy <= 2; dy += 2) {
			for (let dx = -2; dx <= 2; dx += 2) {
				const i = ((cy + dy) * width + (cx + dx)) * 4;
				if (i < 0 || i + 2 >= bmp.length) continue;
				const b = bmp[i], g = bmp[i + 1], r = bmp[i + 2];
				if (r > 200 && b > 200 && g < 70) hits++;
			}
		}
		if (hits >= 6) {
			if (found >= 0) return -1; // two at once: not a marker
			found = k;
		}
	}
	return found;
}
