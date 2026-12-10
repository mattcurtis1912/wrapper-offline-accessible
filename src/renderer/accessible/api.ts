/*
accessible editor: server calls
*/
import { apiServer } from "../utils/AppInit";

export interface ThemeBackground {
	kind: "room" | "background",
	id: string,
	name: string,
	isDefault: boolean,
	/** plain backgrounds */
	file?: string,
	/** ready-made rooms */
	bg?: { id:string, file:string },
	props?: {
		id:string, index:number, file:string, x:string, y:string,
		xscale:string, yscale:string, face:string, rotation:string,
	}[],
}

export interface ThemeCharacter {
	id: string,
	name: string,
	category: string,
}

export interface ThemeProp {
	/** movie file name, eg. "custom.cc_coffin.swf" or "ugc.ab12cd34.png" */
	file: string,
	name: string,
	holdable: boolean,
	wearable: boolean,
	placeable: boolean,
	/** the theme's name, or "Your props" */
	source: string,
}

export interface ThemeCatalog {
	id: string,
	name: string,
	ccThemeId: string,
	backgrounds: ThemeBackground[],
	characters: ThemeCharacter[],
	props: ThemeProp[],
	supportsCharacters: boolean,
}

/**
 * uploads a picture (or swf) as a prop, like the flash editor's importer
 * @param kind placeable, holdable or wearable
 */
export async function uploadProp(file:File, name:string, kind:"placeable" | "holdable" | "wearable"): Promise<ThemeProp> {
	const body = new FormData();
	body.append("import", file);
	body.append("name", name);
	body.append("type", "prop");
	body.append("subtype", "0");
	body.append("ptype", kind);
	const res = await fetch(`${apiServer}/api/asset/upload`, { method: "POST", body });
	const json = await res.json().catch(() => ({}));
	if (!res.ok || !json.id) {
		throw new Error(json.msg || "The picture couldn't be uploaded. Check that it's a PNG, JPG, GIF, WEBP or SWF file.");
	}
	return {
		file: `ugc.${json.id}`,
		name: json.title || name,
		holdable: kind == "holdable",
		wearable: kind == "wearable",
		placeable: true,
		source: "Your props",
	};
}

export interface CharAction {
	id: string,
	name: string,
	category: string,
	isMotion: boolean,
	loop: boolean,
}

export interface CharInfo {
	id: string,
	name?: string,
	ccThemeId: string,
	bodyshape: string,
	defaultAction: string,
	defaultMotion: string,
	actions: CharAction[],
	facials: { id:string, name:string }[],
}

export interface Voice {
	id: string,
	name: string,
	language: string,
	languageName: string,
	gender: string,
	country: string,
	/** SAPI 4 only: false when the voice can't make audio on this computer, undefined until tested */
	working?: boolean,
}

export interface Engine {
	id: string,
	name: string,
	working: boolean,
	/** SAPI 4 only: how many voices are still being tested */
	checking?: number,
	/** RC8650 only: true until the user adds the chip's firmware file */
	needsFirmware?: boolean,
	/** RC8650 only: why the firmware that was found couldn't be used */
	firmwareError?: string,
	voices: Voice[],
}

/**
 * adds the user's RC8650 firmware image (.srec or .srec.gz)
 * @returns what the firmware turned out to be, eg. "RC8650 2.60, 8 voices"
 */
export async function addRc8650Firmware(file:File): Promise<{ chip:string, version:string, voices:number }> {
	const body = new FormData();
	body.append("firmware", file);
	const res = await fetch(`${apiServer}/api/accessible/rc8650/firmware`, { method: "POST", body });
	const json = await res.json().catch(() => ({}));
	if (!res.ok) {
		throw new Error(json.msg || "The firmware couldn't be added.");
	}
	return json;
}

async function getJson<T>(url:string): Promise<T> {
	const res = await fetch(url);
	if (!res.ok) {
		let msg = res.statusText;
		try {
			msg = (await res.json()).msg || msg;
		} catch (e) {}
		throw new Error(msg);
	}
	return res.json();
}

export function getThemeCatalog(themeId:string) {
	return getJson<ThemeCatalog>(`${apiServer}/api/accessible/theme?id=${encodeURIComponent(themeId)}`);
}

const charCache = new Map<string, Promise<CharInfo>>();
export function getCharInfo(charId:string) {
	if (!charCache.has(charId)) {
		const p = getJson<CharInfo>(`${apiServer}/api/accessible/char?id=${encodeURIComponent(charId)}`);
		p.catch(() => charCache.delete(charId));
		charCache.set(charId, p);
	}
	return charCache.get(charId)!;
}

let voiceCache:Promise<Engine[]> | null = null;
/**
 * the voice list. SAPI 4 voices finish being checked after the first answer,
 * so pass refresh to get their updated status
 */
export function getEngines(refresh = false) {
	if (refresh || !voiceCache) {
		const request = getJson<{ engines:Engine[] }>(`${apiServer}/api/accessible/voices`).then((r) => r.engines);
		voiceCache = request;
		request.catch(() => {
			if (voiceCache === request) voiceCache = null;
		});
	}
	return voiceCache;
}

export async function loadMovieXml(movieId:string): Promise<string> {
	const res = await fetch(`${apiServer}/api/accessible/movie?id=${encodeURIComponent(movieId)}`);
	if (!res.ok) {
		throw new Error("This video couldn't be found.");
	}
	return res.text();
}

export async function saveMovieXml(xml:string, thumbnailB64:string, movieId?:string): Promise<string> {
	const body = new FormData();
	body.append("xml", xml);
	body.append("thumbnail", thumbnailB64);
	if (movieId) body.append("movieId", movieId);
	const res = await fetch(`${apiServer}/api/accessible/save`, { method: "POST", body });
	const json = await res.json().catch(() => ({}));
	if (!res.ok || !json.id) {
		throw new Error(json.msg || "The video couldn't be saved.");
	}
	return json.id;
}

export interface SpokenLine {
	/** sound file for the movie xml, eg. "ugc.fb5b1f72.mp3" */
	file: string,
	/** asset id, eg. "fb5b1f72.mp3" */
	assetId: string,
	durationMs: number,
	/** url to play it */
	url: string,
}

/**
 * makes a text-to-speech recording, the same way the flash editor does
 * @param voice voice id
 * @param text what to say
 */
export async function makeSpeech(voice:string, text:string): Promise<SpokenLine> {
	const body = new URLSearchParams({ voice, text });
	const res = await fetch(`${apiServer}/goapi/convertTextToSoundAsset/`, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: body.toString(),
	});
	const text2 = await res.text();
	if (!res.ok || !text2.startsWith("0")) {
		const msg = text2.match(/<message>([\s\S]*?)<\/message>/)?.[1];
		throw new Error(msg ? `The voice service failed: ${msg}` : "The voice service didn't answer.");
	}
	const id = text2.match(/<id>([^<]+)<\/id>/)?.[1];
	const duration = Number(text2.match(/<duration>([^<]+)<\/duration>/)?.[1]);
	if (!id || !duration) {
		throw new Error("The voice service sent back something unexpected.");
	}
	return {
		file: `ugc.${id}`,
		assetId: id,
		durationMs: duration,
		url: `${apiServer}/assets/${id}`,
	};
}

export interface CatalogSound {
	/** movie file name, eg. "common.elevator_beep_03.mp3" */
	file: string,
	name: string,
	kind: "music" | "effect" | "voiceover",
	durationMs: number,
	tags: string[],
	/** "Shared", the theme's name, or "Your sounds" */
	source: string,
	canPreview: boolean,
}

export async function getSounds(themeId:string): Promise<CatalogSound[]> {
	const r = await getJson<{ sounds:CatalogSound[] }>(`${apiServer}/api/accessible/sounds?theme=${encodeURIComponent(themeId)}`);
	return r.sounds;
}

/** url to listen to any sound used in a video */
export function previewUrl(file:string): string {
	return `${apiServer}/api/accessible/sound?file=${encodeURIComponent(file)}`;
}

/**
 * uploads a sound file to your library (it's converted to mp3 if needed)
 * @param kind bgmusic, soundeffect or voiceover
 */
export async function uploadSound(file:File, name:string, kind:"bgmusic" | "soundeffect" | "voiceover"): Promise<CatalogSound> {
	const body = new FormData();
	body.append("import", file);
	body.append("name", name);
	body.append("type", "sound");
	body.append("subtype", kind);
	const res = await fetch(`${apiServer}/api/asset/upload`, { method: "POST", body });
	const json = await res.json().catch(() => ({}));
	if (!res.ok || !json.id) {
		throw new Error(json.msg || "The sound couldn't be uploaded. Check that it's an audio file.");
	}
	return {
		file: `ugc.${json.id}`,
		name: json.title || name,
		kind: kind == "soundeffect" ? "effect" : kind == "voiceover" ? "voiceover" : "music",
		durationMs: Number(json.duration) || 0,
		tags: [],
		source: "Your sounds",
		canPreview: true,
	};
}

/** url to play a line's sound file */
export function soundUrl(file:string): string {
	return `${apiServer}/assets/${file.replace(/^ugc\./, "")}`;
}
