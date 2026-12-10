/*
accessible editor api
 data for the screen reader friendly video editor. everything here is read
 from the same files the flash editor uses, so both editors offer the same
 backgrounds, characters, actions, expressions and voices, and save videos in
 the same format. see docs/accessible-editor/movie-format.md
*/
import CharModel from "../models/char";
import Database from "../../storage/database";
import Directories from "../../storage/directories";
import fs from "fs";
import { getJob, jobInfo, startExport } from "../../exporter";
import { shell } from "electron";
import httpz from "@octanuary/httpz";
import MovieModel from "../models/movie";
import path from "path";
import sharp from "sharp";
import { canPreview, isBrokenSound, playableSound } from "../utils/swfSound";
import { CatalogBackground, mergeBackgrounds } from "../utils/backgrounds";
import { getSapiVoices } from "../utils/sapi";
import { addRc8650Firmware, getRc8650Voices } from "../utils/rc8650";
import voiceInfo from "../data/voices.json";
import familyParts from "../data/cc_parts/family.json";
import cc2Parts from "../data/cc_parts/cc2.json";
import stockCharNames from "../data/stock_char_names.json";
import { XmlDocument, XmlElement } from "xmldoc";

const group = new httpz.Group();

/** studio theme -> character creator theme used for user characters (same as getUserAssetsXml) */
function userCharTheme(themeId:string, ccThemeId:string): string {
	switch (themeId) {
		case "custom": return "family";
		case "action":
		case "animal":
		case "space":
		case "vietnam": return "cc2";
		default: return ccThemeId || themeId;
	}
}

/**
 * makes a readable name from a file name, eg. "barn_ext_bg.swf" -> "Barn exterior"
 * used when the theme gives a background no name (some are just named "Y")
 */
function nameFromId(id:string): string {
	const words = id
		.replace(/\.\w+$/, "")
		.replace(/^cbg_/, "")
		.split(/[_\s]+/)
		.filter((w) => w.length > 0 && w.toLowerCase() != "bg");
	const expand:Record<string, string> = {
		ext: "exterior",
		int: "interior",
	};
	const text = words.map((w) => expand[w.toLowerCase()] ?? w.toLowerCase()).join(" ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function goodName(name:string | undefined, id:string): string {
	if (!name || name.trim().length < 2) {
		return nameFromId(id);
	}
	return name.trim();
}

function readThemeXml(themeId:string): XmlDocument {
	if (!/^[\w-]+$/.test(themeId)) {
		throw "400";
	}
	const file = path.join(Directories.store, themeId, "theme.xml");
	if (!fs.existsSync(file)) {
		throw "404";
	}
	return new XmlDocument(fs.readFileSync(file, "utf8"));
}

/** converts an xml element with simple children into an object */
function propFromXml(el:XmlElement) {
	const val = (name:string) => el.childNamed(name)?.val ?? "";
	return {
		id: el.attr.id,
		index: Number(el.attr.index ?? 0),
		file: val("file"),
		x: val("x"),
		y: val("y"),
		xscale: val("xscale") || "1",
		yscale: val("yscale") || "1",
		face: val("face") || "1",
		rotation: val("rotation") || "0",
	};
}

/*
theme catalog: backgrounds (ready-made rooms first) and characters
*/
group.route("GET", "/api/accessible/theme", (req, res) => {
	const themeId = String(req.query.id || "");
	let theme:XmlDocument;
	try {
		theme = readThemeXml(themeId);
	} catch (e) {
		return res.status(e == "404" ? 404 : 400).json({ msg: "Unknown theme" });
	}

	const backgrounds:CatalogBackground[] = [];
	// ready-made rooms: a background plus furniture
	for (const cbg of theme.childrenNamed("compositebg")) {
		if (cbg.attr.enable == "N") continue;
		const bg = cbg.childNamed("bg");
		if (!bg) continue;
		backgrounds.push({
			kind: "room",
			id: cbg.attr.id,
			name: goodName(cbg.attr.name, cbg.attr.id),
			isDefault: cbg.attr.default == "Y",
			order: Number(cbg.attr.display_order ?? 999),
			bg: { id: bg.attr.id, file: bg.childNamed("file")?.val ?? "" },
			props: cbg.childrenNamed("prop").map(propFromXml),
		});
	}
	backgrounds.sort((a, b) => a.order - b.order);
	// plain backgrounds
	const plain:CatalogBackground[] = [];
	for (const bg of theme.childrenNamed("background")) {
		if (bg.attr.enable == "N") continue;
		plain.push({
			kind: "background",
			id: bg.attr.id,
			name: goodName(bg.attr.name, bg.attr.id),
			isDefault: false,
			file: `${themeId}.${bg.attr.id}`,
		});
	}
	plain.sort((a, b) => a.name.localeCompare(b.name));

	// characters
	const ccThemeId = theme.attr.cc_theme_id || "";
	const characters = [];
	if (ccThemeId) {
		// your own characters
		// (Database.select lets entries that lack a field through, so filter exactly)
		const wantTheme = userCharTheme(themeId, ccThemeId);
		const mine = (Database.select("assets", { type: "char" }) as any[])
			.filter((c) => c.type == "char" && c.themeId == wantTheme);
		for (const c of mine) {
			characters.push({ id: String(c.id), name: c.title || "Untitled character", category: "Your characters" });
		}
		// stock character creator characters
		const indexFile = path.join(Directories.static, "characters/index.json");
		const index = JSON.parse(fs.readFileSync(indexFile, "utf8"));
		// some themes' stock characters have no names (only pictures in the
		// flash editor): use names written by looking at each one, else number them
		let unnamed = 0;
		for (const c of index[themeId] || []) {
			characters.push({
				id: String(c.id),
				name: c.name || (stockCharNames as any)[themeId]?.[String(c.id)] || `${theme.attr.name || themeId} character ${++unnamed}`,
				category: c.category || "Stock characters",
			});
		}
	}

	// props: the theme's own (marked holdable/wearable/placeable with 1 or 0)
	// and the user's uploads (their prop type says how they're used)
	const props = [];
	for (const p of theme.childrenNamed("prop")) {
		if (p.attr.enable == "N" || !p.attr.id) continue;
		props.push({
			file: `${themeId}.${p.attr.id}`,
			name: goodName(p.attr.name, p.attr.id.replace(/^cc_/, "")),
			holdable: p.attr.holdable == "1" || p.attr.holdable == "Y",
			wearable: p.attr.wearable == "1" || p.attr.wearable == "Y",
			placeable: p.attr.placeable != "0" && p.attr.placeable != "N",
			source: theme.attr.name,
		});
	}
	const myProps = (Database.select("assets", { type: "prop" }) as any[])
		.filter((a) => a.type == "prop" && a.subtype != "video");
	for (const a of myProps) {
		props.push({
			file: `ugc.${a.id}`,
			name: a.title || "Untitled prop",
			holdable: a.ptype == "holdable",
			wearable: a.ptype == "wearable",
			placeable: true,
			source: "Your props",
		});
	}
	props.sort((a, b) => a.name.localeCompare(b.name));

	res.json({
		id: themeId,
		name: theme.attr.name,
		ccThemeId,
		backgrounds: mergeBackgrounds(backgrounds, plain),
		characters,
		props,
		// themes whose characters come from the theme itself (not the character
		// creator) aren't supported by the accessible editor yet
		supportsCharacters: ccThemeId.length > 0,
	});
});

/*
a character's actions and facial expressions
*/
group.route("GET", "/api/accessible/char", (req, res) => {
	const id = String(req.query.id || "");
	if (!/^[\w-]+$/.test(id)) {
		return res.status(400).json({ msg: "Bad id" });
	}
	let charXml:string;
	try {
		charXml = CharModel.charXml(id).toString("utf8").replace(/^﻿/, "");
	} catch (e) {
		return res.status(404).json({ msg: "Character not found" });
	}
	const shapeMatch = charXml.match(/<component type="bodyshape" component_id="([^"]+)" theme_id="([^"]+)"/);
	if (!shapeMatch) {
		return res.status(422).json({ msg: "Character has no body type" });
	}
	const [, bodyshapeId, ccThemeId] = shapeMatch;
	const ccFile = path.join(Directories.store, "cc_store", ccThemeId, "cc_theme.xml");
	if (!/^[\w-]+$/.test(ccThemeId) || !fs.existsSync(ccFile)) {
		return res.status(404).json({ msg: "Character theme not found" });
	}
	const cc = new XmlDocument(fs.readFileSync(ccFile, "utf8"));
	const shape = cc.childrenNamed("bodyshape").find((b) => b.attr.id == bodyshapeId);
	if (!shape) {
		return res.status(404).json({ msg: "Body type not found" });
	}
	// newer character styles keep most actions in packs (fighting, sword
	// fighting, victim...), one level further down
	const packs = shape.childrenNamed("actionpack").filter((p) => p.attr.enable != "N");
	const actions = [...shape.childrenNamed("action"), ...packs.flatMap((p) => p.childrenNamed("action"))]
		.filter((a) => a.attr.enable == "Y")
		.map((a) => ({
			id: a.attr.id,
			name: a.attr.name,
			category: a.attr.category || "",
			isMotion: a.attr.is_motion == "Y",
			loop: a.attr.loop == "Y",
		}));
	const facials = cc.childrenNamed("facial")
		.filter((f) => f.attr.enable != "N")
		.map((f) => ({ id: f.attr.id, name: f.attr.name }));
	// the name of a user character, if it is one
	const dbChar = Database.get("assets", id) as any;
	res.json({
		id,
		name: dbChar?.data?.title,
		ccThemeId,
		bodyshape: bodyshapeId,
		defaultAction: shape.attr.default_action || "stand",
		defaultMotion: shape.attr.default_motion || "walk",
		actions,
		facials,
	});
});

/*
voices, grouped by speech engine
*/
const ENGINE_NAMES:Record<string, string> = {
	acapela: "Acapela",
	cepstral: "Cepstral",
	cereproc: "CereProc",
	nuance: "Nuance",
	readloud: "ReadLoud",
	streamlabs: "Streamlabs",
	svox: "SVOX (iSpeech)",
	svox2: "SVOX 2 (iSpeech)",
	tiktok: "TikTok",
	vocalware: "VocalWare",
	watson: "IBM Watson",
};
/** engines the text-to-speech code can actually generate audio with (models/tts.ts) */
const WORKING_ENGINES = new Set([
	"acapela", "cepstral", "cereproc", "nuance", "readloud",
	"streamlabs", "svox", "svox2", "tiktok", "vocalware",
]);
group.route("GET", "/api/accessible/voices", async (req, res) => {
	const voices = voiceInfo.voices as Record<string, any>;
	const languages = voiceInfo.languages as Record<string, string>;
	const engines:Record<string, any> = {};
	for (const [id, v] of Object.entries(voices)) {
		const source = v.source as string;
		engines[source] ||= {
			id: source,
			name: ENGINE_NAMES[source] ?? source,
			working: WORKING_ENGINES.has(source),
			voices: [],
		};
		// many descriptions end with the engine's name, eg. "Joey (Streamlabs)";
		// the engine is already chosen in its own box, so leave it out here
		const engineName = (ENGINE_NAMES[source] ?? source).toLowerCase();
		const name = String(v.desc).replace(/\s*\(([^)]*)\)\s*$/, (whole, inner:string) =>
			inner.toLowerCase() == source || inner.toLowerCase() == engineName ? "" : whole);
		engines[source].voices.push({
			id,
			name: name || v.desc,
			language: v.language,
			languageName: languages[v.language] ?? v.language,
			gender: v.gender == "F" ? "female" : v.gender == "M" ? "male" : "",
			country: v.country,
		});
	}
	const list:any[] = Object.values(engines);
	// voices installed on this computer, only when they can actually be used
	const sapi = await getSapiVoices();
	for (const [engineId, sapiVoices] of [["sapi5", sapi.sapi5], ["sapi4", sapi.sapi4]] as const) {
		if (!sapiVoices.length) continue;
		// SAPI 4 voices are tested in the background. a voice that can't make
		// audio is marked instead of hidden, so the engine and its working
		// voices stay available. "checking" says how many are still untested
		// (SAPI 5 voices are listed by Windows itself, so there's nothing to test)
		const checking = engineId == "sapi4" ?
			sapiVoices.filter((v) => v.working === undefined).length : 0;
		list.push({
			id: engineId,
			name: engineId == "sapi5" ? "SAPI 5 (Windows)" : "SAPI 4 (Windows)",
			working: true,
			checking,
			voices: sapiVoices.map((v) => ({
				id: v.id,
				name: v.name,
				language: v.language,
				languageName: v.languageName,
				gender: v.gender,
				country: v.country,
				working: v.working,
			})),
		});
	}
	// the emulated RC8650 speech chip. it's listed even before its firmware has
	// been added, so the editor can offer to add it
	const rc = await getRc8650Voices();
	if (rc.available) {
		list.push({
			id: "rc8650",
			name: `${rc.chip} DoubleTalk`,
			working: true,
			needsFirmware: rc.voices.length == 0,
			firmwareError: rc.error,
			voices: rc.voices.map((v) => ({
				id: v.id,
				name: v.name,
				language: "en-US",
				languageName: "English",
				gender: "",
				country: "",
			})),
		});
	}
	list.sort((a, b) => a.name.localeCompare(b.name));
	for (const e of list) {
		e.voices.sort((a:any, b:any) =>
			a.languageName.localeCompare(b.languageName) || a.name.localeCompare(b.name));
	}
	res.json({ engines: list });
});

/*
adds the user's own RC8650 firmware image (RC Systems' code can't be shipped)
*/
group.route("POST", "/api/accessible/rc8650/firmware", async (req, res) => {
	const file = req.files?.firmware;
	if (!file) {
		return res.status(400).json({ msg: "Choose a firmware file first." });
	}
	try {
		const rc = await addRc8650Firmware(file.filepath, file.originalFilename || "");
		res.json({ chip: rc.chip, version: rc.version, voices: rc.voices.length });
	} catch (e) {
		res.status(400).json({ msg: e instanceof Error ? e.message : String(e) });
	}
});

/*
music and sound effects: the theme's own sounds, the shared ones every theme
can use ("common") and the user's uploads
*/
function themeSounds(themeId:string) {
	let theme:XmlDocument;
	try {
		theme = readThemeXml(themeId);
	} catch (e) {
		return [];
	}
	const soundDir = path.join(Directories.store, themeId, "sound");
	return theme.childrenNamed("sound")
		.filter((s) => s.attr.enable != "N")
		// a few sound files are saved error pages instead of audio; they can't
		// play in either editor, so they aren't offered
		.map((s) => {
			const p = path.join(soundDir, s.attr.id);
			if (!fs.existsSync(p)) return null;
			const fd = fs.openSync(p, "r");
			const head = Buffer.alloc(16);
			fs.readSync(fd, head, 0, 16, 0);
			fs.closeSync(fd);
			if (isBrokenSound(head) && fs.statSync(p).size < 2048) return null;
			return { el: s, preview: canPreview(head) };
		})
		.filter((x) => x != null)
		.map(({ el: s, preview }) => ({
			file: `${themeId}.${s.attr.id}`,
			name: (s.attr.name || nameFromId(s.attr.id)).trim(),
			// tribeofnoise is a group of music tracks
			kind: s.attr.subtype == "soundeffect" ? "effect" : "music",
			durationMs: Number(s.attr.duration) || 0,
			tags: s.childrenNamed("tag").map((t) => t.val),
			source: themeId == "common" ? "Shared" : theme.attr.name,
			canPreview: preview,
		}));
}

group.route("GET", "/api/accessible/sounds", (req, res) => {
	const themeId = String(req.query.theme || "");
	const sounds = [];
	if (/^[\w-]+$/.test(themeId) && themeId != "common") {
		sounds.push(...themeSounds(themeId));
	}
	sounds.push(...themeSounds("common"));
	// the user's uploads. text-to-speech recordings are left out, they're lines
	const mine = (Database.select("assets", { type: "sound" }) as any[])
		.filter((a) => a.type == "sound" && a.subtype != "tts");
	for (const a of mine) {
		sounds.push({
			file: `ugc.${a.id}`,
			name: a.title || "Untitled sound",
			kind: a.subtype == "soundeffect" ? "effect" : a.subtype == "voiceover" ? "voiceover" : "music",
			durationMs: Number(a.duration) || 0,
			tags: [],
			source: "Your sounds",
			canPreview: true,
		});
	}
	res.json({ sounds });
});

/** plays any sound used in a movie, by its movie file name (eg. common.soft.swf) */
group.route("GET", "/api/accessible/sound", (req, res) => {
	const file = String(req.query.file || "");
	const dot = file.indexOf(".");
	const themeId = file.slice(0, dot), id = file.slice(dot + 1);
	if (dot < 1 || !/^[\w-]+$/.test(themeId) || !id || id.includes("/") || id.includes("\\") || id.includes("..")) {
		return res.status(400).end();
	}
	const filepath = themeId == "ugc" ?
		path.join(Directories.asset, id) :
		path.join(Directories.store, themeId, "sound", id);
	if (!fs.existsSync(filepath)) {
		return res.status(404).end();
	}
	if (themeId == "ugc") {
		res.setHeader("Content-Type", "audio/mpeg");
		fs.createReadStream(filepath).pipe(res);
		return;
	}
	// theme sounds may be inside encrypted flash files; get the mp3 out
	const cached = previewCache.get(file);
	const mp3 = cached ?? playableSound(fs.readFileSync(filepath));
	if (!mp3) {
		return res.status(415).json({ msg: "This sound can't be previewed" });
	}
	if (!cached) {
		previewCache.set(file, mp3);
		// keep the cache small
		if (previewCache.size > 30) previewCache.delete(previewCache.keys().next().value);
	}
	res.setHeader("Content-Type", "audio/mpeg");
	res.end(mp3);
});
const previewCache = new Map<string, Buffer>();

/*
load and save the movie xml directly
*/
group.route("GET", "/api/accessible/movie", (req, res) => {
	const id = String(req.query.id || "");
	if (!/^[\w-]+$/.test(id) || !MovieModel.exists(id)) {
		return res.status(404).json({ msg: "Video not found" });
	}
	const file = path.join(MovieModel.folder, `${id}.xml`);
	res.setHeader("Content-Type", "application/xml; charset=utf-8");
	res.end(fs.readFileSync(file));
});

group.route("POST", "/api/accessible/save", async (req, res) => {
	const xml = req.body.xml as string;
	const movieId = (req.body.movieId as string) || undefined;
	const thumbB64 = req.body.thumbnail as string;
	if (!xml || !xml.startsWith("<film")) {
		return res.status(400).json({ msg: "Expected a movie xml" });
	}
	try {
		// make sure it's well formed before writing anything
		new XmlDocument(xml);
	} catch (e) {
		return res.status(400).json({ msg: "The movie xml is not valid: " + e });
	}
	if (movieId && !/^[\w-]+$/.test(movieId)) {
		return res.status(400).json({ msg: "Bad id" });
	}
	const thumb = thumbB64 ? Buffer.from(thumbB64, "base64") : undefined;
	try {
		const id = await MovieModel.save(Buffer.from(xml, "utf8"), thumb, movieId, false);
		res.json({ id });
	} catch (e) {
		if (e == "404") {
			return res.status(404).json({ msg: "Video not found" });
		}
		console.error("Accessible editor save failed:", e);
		res.status(500).json({ msg: "Could not save the video" });
	}
});

/*
mp4 export: a bare page with the flash player, loaded in a hidden window by
the exporter (src/main/exporter.ts). autostart is off so the exporter knows
exactly when playback begins: it presses play itself once everything's loaded
*/
group.route("GET", "/api/export/player", (req, res) => {
	const movieId = String(req.query.movieId || "");
	if (!/^[\w-]+$/.test(movieId) || !(MovieModel.exists(movieId) || MovieModel.exportCopies.has(movieId))) {
		return res.status(404).end();
	}
	const api = `${process.env.API_SERVER_HOST}:${process.env.API_SERVER_PORT}`;
	const stat = `${process.env.STATIC_SERVER_HOST}:${process.env.STATIC_SERVER_PORT}`;
	const flashvars = new URLSearchParams({
		appCode: "go",
		autostart: req.query.autostart == "1" ? "1" : "0",
		collab: "0",
		ctc: "go",
		goteam_draft_only: "1",
		isLogin: "Y",
		isWide: req.query.wide == "0" ? "0" : "1",
		lid: "0",
		nextUrl: "/",
		page: "",
		retut: "1",
		siteId: "go",
		tlang: "en_US",
		ut: "60",
		apiserver: api + "/",
		storePath: stat + process.env.STORE_URL + "/<store>",
		clientThemePath: stat + process.env.CLIENT_URL + "/<client_theme>",
		movieId,
	}).toString();
	const swf = stat + process.env.SWF_URL + "/player.swf";
	const esc = (s:string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Exporting</title>
<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}
object{display:block;width:100%;height:100%}</style></head><body>
<object id="player" type="application/x-shockwave-flash" data="${esc(swf)}">
<param name="movie" value="${esc(swf)}"><param name="flashvars" value="${esc(flashvars)}">
<param name="allowScriptAccess" value="always"><param name="wmode" value="direct">
<param name="quality" value="high"></object></body></html>`);
});

/*
mp4 export: start, follow and cancel an export, and show the file
*/
group.route("POST", "/api/export/start", (req, res) => {
	const movieId = String(req.body?.movieId || req.query.movieId || "");
	if (!/^[\w-]+$/.test(movieId) || !MovieModel.exists(movieId)) {
		return res.status(404).json({ msg: "This video couldn't be found. Save it first." });
	}
	try {
		const job = startExport(movieId);
		res.json(jobInfo(job));
	} catch (e) {
		res.status(409).json({ msg: String(e?.message || e) });
	}
});

group.route("GET", "/api/export/status", (req, res) => {
	const job = getJob(String(req.query.id || ""));
	if (!job) {
		return res.status(404).json({ msg: "No such export" });
	}
	res.json(jobInfo(job));
});

group.route("POST", "/api/export/cancel", (req, res) => {
	const job = getJob(String(req.body?.id || req.query.id || ""));
	if (!job) {
		return res.status(404).json({ msg: "No such export" });
	}
	job.cancel();
	res.json(jobInfo(job));
});

/** opens the exports folder with the finished file selected */
group.route("POST", "/api/export/show", (req, res) => {
	const job = getJob(String(req.body?.id || req.query.id || ""));
	if (job?.file && fs.existsSync(job.file)) {
		shell.showItemInFolder(job.file);
	} else {
		if (!fs.existsSync(Directories.export)) fs.mkdirSync(Directories.export, { recursive: true });
		shell.openPath(Directories.export);
	}
	res.json({ ok: true });
});

/*
accessible character creator
 the original character creator is flash (cc.swf), and only shows pictures.
 this reads the same theme files (cc_store/{theme}/cc_theme.xml) and builds
 characters the same way: each body type comes with a complete default
 character, which gets its parts and colours swapped. saved characters are
 the same xml the flash creator saves, so both editors can use them
*/
const CC_THEMES:Record<string, string> = {
	family: "Comedy World",
	cc2: "Lil' Peepz",
	anime: "Anime",
	chibi: "Chibi Peepz",
	ninja: "Chibi Ninjas",
	ninjaanime: "Ninja Anime",
	spacecitizen: "Space Citizens",
	cctoonadventure: "Toon Adventure",
};
/** what the parts are called, as far as the type names tell */
const PART_LABELS:Record<string, string> = {
	skeleton: "Body build",
	upper_body: "Top (shirt, jacket)",
	lower_body: "Bottom (trousers, skirt)",
	GoUpper: "Top (shirt, jacket)",
	GoLower: "Bottom (trousers, skirt)",
	GoHands: "Hands",
	GoBehindBody: "Behind the body (cape, backpack, wings)",
	faceshape: "Face shape",
	hair: "Hair",
	eye: "Eyes",
	eyebrow: "Eyebrows",
	ear: "Ears",
	nose: "Nose",
	mouth: "Mouth",
	facedecoration: "Extras (hats, masks, earrings, scars, freckles)",
	glasses: "Glasses",
	beard: "Beard",
	mustache: "Moustache",
};
/** where a theme uses a part type for something else (checked by looking) */
const THEME_PART_LABELS:Record<string, Record<string, string>> = {
	// Lil' Peepz has no legs: "lower" is only the shoes or feet
	cc2: { GoLower: "Shoes and feet" },
};
const THEME_COLOR_LABELS:Record<string, Record<string, string>> = {
	cc2: { ccLowerMain: "Shoes, main colour", ccLowerMinor: "Shoes, second colour" },
};
const PART_ORDER = Object.keys(PART_LABELS);
const COLOR_LABELS:Record<string, string> = {
	ccSkinColor: "Skin",
	ccHairMajor: "Hair",
	ccHairMinor: "Hair, second colour",
	ccEyebrow: "Eyebrows",
	ccEyeIris: "Eyes",
	ccEyeLib: "Eyelids",
	ccMouthLip: "Lips",
	ccBeard: "Beard",
	ccMustache: "Moustache",
	ccGlassesFrame: "Glasses frame",
	ccGlassesLens: "Glasses lenses",
	ccUpperMain: "Top, main colour",
	ccUpperMinor: "Top, second colour",
	ccLowerMain: "Bottom, main colour",
	ccLowerMinor: "Bottom, second colour",
	ccBackMajor: "Behind the body, main colour",
	ccBackMinor: "Behind the body, second colour",
	ccDecMajor: "Extras, main colour",
	ccDecMinor: "Extras, second colour",
};
/** body types, described (the theme only gives first names) */
const BODY_LABELS:Record<string, string> = {
	"family.adam": "Adam: man",
	"family.eve": "Eve: woman",
	"family.bob": "Bob: heavier man",
	"family.rocky": "Rocky: muscular man",
	"anime.guy": "Guy",
	"anime.girl": "Girl",
};

/**
 * words for each part style, written by looking at every one of them (the
 * theme files only number them). by theme, then part type, then style id
 */
const PART_NAMES:Record<string, Record<string, Record<string, string>>> = {
	family: familyParts as any,
	cc2: cc2Parts as any,
};

function ccThemeXml(themeId:string): XmlDocument | null {
	if (!(themeId in CC_THEMES)) return null;
	const file = path.join(Directories.store, "cc_store", themeId, "cc_theme.xml");
	if (!fs.existsSync(file)) return null;
	return new XmlDocument(fs.readFileSync(file, "utf8"));
}

/** the part choices for one body type: element kind, type, required, ids */
function ccParts(cc:XmlDocument, shape:XmlElement, themeId = "") {
	const def = shape.childNamed("default_char");
	const used = new Map<string, string>();
	for (const el of def?.children.filter((c) => c instanceof XmlElement) as XmlElement[] ?? []) {
		if (el.name == "component" || el.name == "library") used.set(el.attr.type, el.attr.component_id);
	}
	const options = new Map<string, { kind:string, ids:string[] }>();
	const add = (el:XmlElement) => {
		if ((el.name != "component" && el.name != "library") || !el.attr.id || el.attr.enable == "N") return;
		const type = el.attr.type;
		if (!(type in PART_LABELS)) return;
		if (!options.has(type)) options.set(type, { kind: el.name, ids: [] });
		const list = options.get(type)!.ids;
		if (!list.includes(el.attr.id)) list.push(el.attr.id);
	};
	// body parts are listed under the body type, head parts for the whole theme
	for (const el of shape.children) if (el instanceof XmlElement) add(el);
	for (const el of cc.children) if (el instanceof XmlElement) add(el);
	return [...options.entries()]
		.sort((a, b) => PART_ORDER.indexOf(a[0]) - PART_ORDER.indexOf(b[0]))
		.map(([type, o]) => ({
			type,
			kind: o.kind,
			label: THEME_PART_LABELS[themeId]?.[type] ?? PART_LABELS[type],
			required: used.has(type),
			current: used.get(type) ?? "",
			options: o.ids,
			/** descriptions of the styles, where there are some */
			names: Object.fromEntries(o.ids
				.map((id) => [id, PART_NAMES[themeId]?.[type]?.[id]])
				.filter(([, n]) => n)),
		}));
}

group.route("GET", "/api/accessible/cc/themes", (req, res) => {
	const themes = Object.entries(CC_THEMES)
		.filter(([id]) => fs.existsSync(path.join(Directories.store, "cc_store", id, "cc_theme.xml")))
		.map(([id, name]) => ({ id, name }));
	res.json({ themes });
});

group.route("GET", "/api/accessible/cc", (req, res) => {
	const themeId = String(req.query.theme || "");
	const cc = ccThemeXml(themeId);
	if (!cc) {
		return res.status(404).json({ msg: "That character style wasn't found" });
	}
	const bodies = cc.childrenNamed("bodyshape").filter((b) => b.attr.enable != "N").map((shape) => {
		const def = shape.childNamed("default_char");
		const colors = (def?.childrenNamed("color") ?? []).map((c) => ({
			slot: c.attr.r,
			label: THEME_COLOR_LABELS[themeId]?.[c.attr.r] ?? COLOR_LABELS[c.attr.r] ?? c.attr.r,
			value: c.val.trim().replace(/^0x/i, "#").toUpperCase(),
		}));
		return {
			id: shape.attr.id,
			name: BODY_LABELS[`${themeId}.${shape.attr.id}`] ?? shape.attr.name ?? shape.attr.id,
			colors,
			parts: ccParts(cc, shape, themeId),
		};
	});
	res.json({ id: themeId, name: CC_THEMES[themeId], bodies });
});

/*
the user's saved characters, for the character creator's edit list
*/
group.route("GET", "/api/accessible/cc/mine", (req, res) => {
	const characters = (Database.select("assets", { type: "char" }) as any[])
		.filter((a) => a.type == "char" && typeof CC_THEMES[a.themeId] == "string")
		.map((a) => ({
			id: String(a.id),
			title: String(a.title || "Untitled character"),
			theme: a.themeId,
			themeName: CC_THEMES[a.themeId],
		}))
		.sort((a, b) => a.title.localeCompare(b.title));
	res.json({ characters });
});

/*
a saved character's current look, to load back into the creator for editing
*/
group.route("GET", "/api/accessible/cc/char", (req, res) => {
	const id = String(req.query.id || "");
	if (!/^[\w-]+$/.test(id)) {
		return res.status(400).json({ msg: "Bad id" });
	}
	const row = Database.get("assets", id) as any;
	if (!row || row.data.type != "char") {
		return res.status(404).json({ msg: "That character isn't in your characters." });
	}
	const theme = String(row.data.themeId || "");
	const cc = ccThemeXml(theme);
	if (!cc) {
		return res.status(422).json({ msg: "This character's style can't be edited here." });
	}
	let doc:XmlDocument;
	try {
		doc = new XmlDocument(CharModel.charXml(id).toString("utf8").replace(/^\uFEFF/, ""));
	} catch (e) {
		return res.status(500).json({ msg: "This character's file couldn't be read." });
	}
	const elements = doc.children.filter((c) => c instanceof XmlElement) as XmlElement[];
	const bodyElement = elements.find((el) =>
		(el.name == "component" || el.name == "library") && el.attr.type == "bodyshape");
	const body = bodyElement?.attr.component_id || "";
	if (!cc.childrenNamed("bodyshape").some((b) => b.attr.id == body && b.attr.enable != "N")) {
		return res.status(422).json({ msg: "This character's body type wasn't found." });
	}
	const colors:Record<string, string> = {};
	for (const el of elements) {
		if (el.name != "color" || !el.attr.r) continue;
		const value = el.val.trim();
		if (/^0x[0-9a-f]{6}$/i.test(value)) {
			colors[el.attr.r] = "#" + value.slice(2).toUpperCase();
		}
	}
	const parts:Record<string, string> = {};
	for (const el of elements) {
		if ((el.name != "component" && el.name != "library") || !(el.attr.type in PART_LABELS)) continue;
		if (el.attr.component_id) parts[el.attr.type] = el.attr.component_id;
	}
	res.json({
		id,
		title: String(row.data.title || "Untitled character"),
		theme,
		themeName: CC_THEMES[theme],
		body,
		colors,
		parts,
	});
});

group.route("POST", "/api/accessible/cc/save", async (req, res) => {
	let data:{ theme:string, body:string, title:string, id?:string, colors:Record<string, string>, parts:Record<string, string> };
	try {
		data = JSON.parse(String(req.body.data || ""));
	} catch (e) {
		return res.status(400).json({ msg: "Bad request" });
	}
	// when an id is given the character is updated instead of copied
	const editingId = String(data.id || "");
	let existing:any = null;
	if (editingId) {
		existing = Database.get("assets", editingId) as any;
		if (!/^[\w-]+$/.test(editingId) || !existing || existing.data.type != "char") {
			return res.status(404).json({ msg: "That character isn't in your characters." });
		}
	}
	const cc = ccThemeXml(data.theme);
	const shape = cc?.childrenNamed("bodyshape").find((b) => b.attr.id == data.body);
	const def = shape?.childNamed("default_char");
	if (!cc || !shape || !def) {
		return res.status(404).json({ msg: "That body type wasn't found" });
	}
	const title = String(data.title || "").trim().slice(0, 60);
	if (!title) {
		return res.status(400).json({ msg: "Give the character a name first" });
	}
	const parts = ccParts(cc, shape);
	const hex = (v:string) => /^#?[0-9a-f]{6}$/i.test(v) ? "0x" + v.replace("#", "").toUpperCase() : null;
	const attrs = (o:Record<string, string>) => Object.entries(o).map(([k, v]) => ` ${k}="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("");
	const colors = data.colors ?? {};
	const chosen = data.parts ?? {};

	/*
	when a character is edited, keep it as it was wherever this creator has no
	say: its header (scale, head position), part positions, extra decorations and
	anything else in its file. only a change of style or body type rebuilds from
	defaults, because the old parts and positions may not fit the new one.
	*/
	let existingRoot:XmlDocument | null = null;
	if (editingId && existing.data.themeId == data.theme) {
		let savedXml:string | null = null;
		try {
			savedXml = CharModel.charXml(editingId).toString("utf8").replace(/^\uFEFF/, "");
		} catch (e) {}
		if (savedXml) {
			let doc:XmlDocument;
			try {
				doc = new XmlDocument(savedXml);
			} catch (e) {
				return res.status(422).json({ msg: "This character's file couldn't be read." });
			}
			// XmlDocument is the <cc_char> element itself
			if (doc.name != "cc_char") {
				return res.status(422).json({ msg: "This character's file couldn't be read." });
			}
			let oldBody = "";
			for (const el of doc.children) {
				if (el instanceof XmlElement && (el.name == "component" || el.name == "library") && el.attr.type == "bodyshape") {
					oldBody = el.attr.component_id || "";
					break;
				}
			}
			// a different body type gets rebuilt from its own default: part
			// positions and extras drawn for the old body don't fit the new one
			if (oldBody == data.body) existingRoot = doc;
		}
	}

	let xml:string;
	if (existingRoot) {
		const root = existingRoot;
		const out:string[] = [];
		const colorDone = new Set<string>();
		const partDone = new Set<string>();
		// the editor showed the last element of each part type
		const lastPart = new Map<string, number>();
		root.children.forEach((el, i) => {
			if (el instanceof XmlElement && (el.name == "component" || el.name == "library") && el.attr.type in PART_LABELS) {
				lastPart.set(el.attr.type, i);
			}
		});
		let bodies = 0;
		root.children.forEach((el, i) => {
			if (!(el instanceof XmlElement)) {
				out.push(el.toString({ compressed: true }));
				return;
			}
			if (el.name == "color" && el.attr.r) {
				const v = hex(colors[el.attr.r] ?? "");
				if (v) {
					out.push(`<color${attrs(el.attr)}>${v}</color>`);
					colorDone.add(el.attr.r);
				} else {
					out.push(el.toString({ compressed: true }));
				}
				return;
			}
			if ((el.name == "component" || el.name == "library") && el.attr.type) {
				const type = el.attr.type;
				if (type == "bodyshape") {
					out.push(`<${el.name}${attrs({ ...el.attr, component_id: data.body })}/>`);
					bodies++;
					return;
				}
				const part = parts.find((p) => p.type == type);
				if (!part) {
					out.push(el.toString({ compressed: true }));
					return;
				}
				const want = chosen[type];
				partDone.add(type);
				if (want === undefined) {
					out.push(el.toString({ compressed: true }));
					return;
				}
				// "None" removes every one of an optional part; otherwise only the
				// last one is the one the editor showed, so leave extras alone
				if (want == "" && !part.required) return;
				if (!part.options.includes(want)) {
					out.push(el.toString({ compressed: true }));
					return;
				}
				if (lastPart.get(type) != i) {
					out.push(el.toString({ compressed: true }));
					return;
				}
				out.push(`<${el.name}${attrs({ ...el.attr, component_id: want })}/>`);
				return;
			}
			out.push(el.toString({ compressed: true }));
		});
		// colours and parts the character didn't have yet
		for (const c of def.childrenNamed("color")) {
			const v = hex(colors[c.attr.r] ?? "");
			if (colorDone.has(c.attr.r) || !v) continue;
			out.push(`<color${attrs(c.attr)}>${v}</color>`);
			colorDone.add(c.attr.r);
		}
		for (const p of parts) {
			const want = chosen[p.type];
			if (partDone.has(p.type) || !want || !p.options.includes(want)) continue;
			const template = def.children.find((el) => el instanceof XmlElement &&
				(el.name == "component" || el.name == "library") && el.attr.type == p.type);
			if (template instanceof XmlElement) {
				out.push(`<${template.name}${attrs({ ...template.attr, component_id: want })}/>`);
			} else {
				out.push(`<${p.kind}${attrs({
					type: p.type, component_id: want, theme_id: data.theme,
					x: "0", y: "0", xscale: "1", yscale: "1", offset: "0", rotation: "0",
					// face markings can be added more than once, so each one needs its
					// own id, like in stock characters (without it the player skips them)
					...(p.type == "facedecoration" ? { id: `ID${Math.floor(1000 + Math.random() * 9000)}` } : { gobucks: "0", gopoints: "0" }),
				})}/>`);
			}
		}
		if (!bodies) {
			return res.status(422).json({ msg: "This character's body type wasn't found." });
		}
		xml = `<${root.name}${attrs(root.attr)}>${out.join("")}</${root.name}>`;
	} else {
		const out:string[] = [];
		const done = new Set<string>();
		for (const el of def.children) {
			if (!(el instanceof XmlElement)) continue;
			if (el.name == "color") {
				const v = hex(colors[el.attr.r] ?? "") ?? el.val.trim();
				out.push(`<color${attrs(el.attr)}>${v}</color>`);
				continue;
			}
			if (el.name == "component" || el.name == "library") {
				const part = parts.find((p) => p.type == el.attr.type);
				const want = chosen[el.attr.type];
				done.add(el.attr.type);
				if (part && want !== undefined) {
					if (want == "" && !part.required) continue;
					if (part.options.includes(want)) {
						out.push(`<${el.name}${attrs({ ...el.attr, component_id: want })}/>`);
						continue;
					}
				}
				out.push(`<${el.name}${attrs(el.attr)}/>`);
				continue;
			}
			out.push(el.toString({ compressed: true }));
		}
		// optional parts the default character doesn't have (glasses, beard...)
		for (const p of parts) {
			const want = chosen[p.type];
			if (done.has(p.type) || !want || !p.options.includes(want)) continue;
			out.push(`<${p.kind}${attrs({
				type: p.type, component_id: want, theme_id: data.theme,
				x: "0", y: "0", xscale: "1", yscale: "1", offset: "0", rotation: "0",
				// face markings can be added more than once, so each one needs its
				// own id, like in stock characters (without it the player skips them)
				...(p.type == "facedecoration" ? { id: `ID${Math.floor(1000 + Math.random() * 9000)}` } : { gobucks: "0", gopoints: "0" }),
			})}/>`);
		}
		// (the older "skeleton" styles use a plain header, like their stock characters)
		const head = CharModel.isSkeleton(data.theme) ? "<cc_char>" :
			'<cc_char xscale="1" yscale="1" hxscale="1" hyscale="1" headdx="0" headdy="0" version="2.0">';
		xml = `${head}${out.join("")}</cc_char>`;
	}
	try {
		new XmlDocument(xml);
	} catch (e) {
		return res.status(500).json({ msg: "The character couldn't be put together" });
	}

	// a simple picture for the character list (the flash creator draws a
	// real one). an existing character keeps its own picture when it's edited
	// without changing what it's built from, so a character made in the flash
	// creator doesn't lose its drawing
	const keepThumb = !!existingRoot &&
		fs.existsSync(path.join(CharModel.folder, `${editingId}.png`));
	let thumb:Buffer = Buffer.alloc(0);
	if (!keepThumb) {
		const col = (slot:string, fallback:string) => (hex(colors[slot] ?? "") ?? def.childrenNamed("color").find((c) => c.attr.r == slot)?.val.trim() ?? fallback).replace(/^0x/i, "#");
		const initial = title.charAt(0).toUpperCase().replace(/[<&>"]/g, "");
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
			<rect width="200" height="200" fill="#f0eef6"/>
			<rect x="45" y="128" width="110" height="72" rx="30" fill="${col("ccUpperMain", "#3366AA")}"/>
			<circle cx="100" cy="82" r="48" fill="${col("ccSkinColor", "#FFCE95")}"/>
			<path d="M52 78 Q100 10 148 78 Q130 48 100 46 Q70 48 52 78 Z" fill="${col("ccHairMajor", "#663300")}"/>
			<text x="100" y="196" font-family="Arial" font-size="20" text-anchor="middle" fill="#333">${initial}</text>
		</svg>`;
		try {
			thumb = await sharp(Buffer.from(svg)).png().toBuffer();
		} catch (e) {}
	}
	const meta = { type: "char", subtype: "0", title, themeId: data.theme } as any;
	const xmlBuffer = Buffer.from(xml, "utf8");
	let id:string;
	if (editingId) {
		if (!CharModel.update(editingId, xmlBuffer, meta)) {
			return res.status(404).json({ msg: "That character isn't in your characters." });
		}
		id = editingId;
	} else {
		id = CharModel.save(xmlBuffer, meta);
	}
	if (thumb.length) CharModel.saveThumb(id, thumb);
	res.json({ id, title, updated: !!editingId });
});

export default group;
