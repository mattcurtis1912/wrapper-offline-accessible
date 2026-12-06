/*
accessible editor: movie model
 reads a movie xml (from either editor) into something easy to edit, and
 writes it back in the exact format the flash editor uses.
 the format is documented in docs/accessible-editor/movie-format.md, and every
 element written here matches an example in docs/accessible-editor/reference-movies.

 anything this editor doesn't understand yet (music, bubbles, props placed by
 hand, camera moves, characters it can't edit...) is kept as raw xml and
 written back unchanged, so opening a video here never loses anything.
*/

export const FPS = 24;
/** new scenes are 2.5 seconds, like in the flash editor */
export const DEFAULT_SCENE_FRAMES = 60;
/** default placement of a new character (observed) */
export const DEFAULT_CHAR_X = 322.6388889;
export const DEFAULT_CHAR_Y = 217.1527778;
/** the visible stage area in widescreen videos (from the default camera) */
export const STAGE_LEFT = 47;
export const STAGE_WIDTH = 550;

export type Facing = 1 | -1;

/** named positions across the stage, as a fraction of its width */
export const POSITIONS = [
	{ id: "far_left", name: "Far left", at: 0.12 },
	{ id: "left", name: "Left", at: 0.25 },
	{ id: "center_left", name: "Center left", at: 0.38 },
	{ id: "center", name: "Center", at: 0.5 },
	{ id: "center_right", name: "Center right", at: 0.62 },
	{ id: "right", name: "Right", at: 0.75 },
	{ id: "far_right", name: "Far right", at: 0.88 },
] as const;
export type PositionId = typeof POSITIONS[number]["id"];

export function positionX(id:PositionId): number {
	const p = POSITIONS.find((p) => p.id == id) ?? POSITIONS[3];
	// center lands exactly on the flash editor's default spot
	if (p.id == "center") return DEFAULT_CHAR_X;
	return Math.round((STAGE_LEFT + STAGE_WIDTH * p.at) * 1000) / 1000;
}

/** the named position closest to an x coordinate */
export function nearestPosition(x:number): PositionId {
	let best:PositionId = "center";
	let bestDist = Infinity;
	for (const p of POSITIONS) {
		const d = Math.abs(positionX(p.id) - x);
		if (d < bestDist) {
			best = p.id;
			bestDist = d;
		}
	}
	return best;
}

/**
 * walk and run use those actions while moving; keep moves without changing
 * the action. anything else is the id of another moving action the
 * character has, eg. "fight_fly" (fly)
 */
export type MotionMode = "walk" | "run" | "keep" | (string & {});

export interface Motion {
	mode: MotionMode,
	toX: number,
	toY: number,
	/**
	 * facing values exactly as a loaded video had them. removed whenever the
	 * movement is edited, then facing follows the direction of travel
	 */
	keptFaces?: { start:Facing, end:Facing, motionFace:Facing },
}

export interface Character {
	/** element id, eg. AVATOR129. the same character keeps its id in every scene */
	id: string,
	index: number,
	raceCode: string,
	/** character creator character id */
	charId: string,
	/** action id (eg. "stand"). while walking/running this is the action used before/after */
	action: string,
	/** 1 = facing left (default), -1 = facing right */
	face: Facing,
	/**
	 * the action element's motionface attribute. the flash editor keeps it
	 * separate from face (flipping a character doesn't change it) and sets
	 * it to the direction of travel when a movement is added
	 */
	motionFace: Facing,
	x: number,
	y: number,
	xscale: number,
	yscale: number,
	rotation: number,
	/** facial expression id (eg. "head_angry") or null for automatic */
	expression: string | null,
	/** id of the head element, kept if there already is one */
	headId: string | null,
	motion: Motion | null,
	/** prop held in the hand (written as <prop> inside the character) */
	held?: CharProp | null,
	/** prop worn on the head (written as <wear> inside the character) */
	worn?: CharProp | null,
}

/** a prop a character holds or wears; observed in reference 11 and 12 */
export interface CharProp {
	/** element id; null gets a new one when saving */
	id: string | null,
	/** eg. "custom.cc_interview_cup.swf" (names can contain spaces) */
	file: string,
}

/** a prop placed in the scene by the user (not part of a ready-made room) */
export interface PlacedProp extends PropData {
	/** drawn in front of or behind the characters */
	layer: "front" | "back",
}

export interface Line {
	/** element id, eg. SOUND1 */
	id: string,
	/** id of the speaking character (Character.id) */
	charRef: string,
	/** what they say. for recorded and uploaded lines it's only a note, for describing */
	text: string,
	/** voice id from voices.json, eg. "joey" ("" for recorded and uploaded lines) */
	voice: string,
	/**
	 * where the voice comes from: text to speech (the default), a microphone
	 * recording or an audio file. the flash editor offers the same four ways
	 * (it also reuses uploaded files); only text to speech has ttsdata
	 */
	source?: "tts" | "mic" | "file",
	/** sound file, eg. "ugc.fb5b1f72.mp3" */
	file: string,
	frames: number,
	/** extra attributes and children kept from the original sound element */
	vol: string,
	track: string,
}

export interface Background {
	/** id of the bg element */
	id: string,
	/** eg. "custom.bedroom_bg.swf" */
	file: string,
	/** ready-made room id (eg. "custom.cbg_bedroom") or null */
	roomId: string | null,
	/** the room's furniture, written as attached props */
	attachedProps: PropData[],
}

export interface PropData {
	id: string,
	index: number,
	file: string,
	x: string,
	y: string,
	xscale: string,
	yscale: string,
	face: string,
	rotation: string,
}

export interface Scene {
	id: string,
	guid: string,
	/** length the user asked for, in frames; grows automatically to fit lines */
	frames: number,
	color: string,
	lock: string,
	durationSettingXml: string,
	background: Background | null,
	characters: Character[],
	/** props placed in the scene */
	props: PlacedProp[],
	lines: Line[],
	/** elements this editor doesn't edit, kept as they were */
	extraXml: string[],
	/** the camera element, kept or generated */
	cameraXml: string | null,
	/** elements that came after the camera, eg. aTranList (movement timing) */
	afterCameraXml: string[],
	/** scene attributes this model doesn't use (kept, eg. the accessible editor's step data) */
	extraAttrs: Record<string, string>,
	/** how many frames a character's movement takes, when it's not the whole scene */
	motionFrames?: Record<string, number>,
}

/** music or a sound effect on the video's timeline (observed format, see reference 07-09) */
export interface MovieSound {
	id: string,
	/** eg. "common.elevator_beep_03.mp3" or "ugc.ab12cd34.mp3" */
	file: string,
	/** frames on the whole video's timeline, starting at 1 */
	start: number,
	stop: number,
	/** 1 = 100% */
	vol: number,
	/** fade lengths in frames (the flash editor's default fade is 48) */
	fadeIn: number,
	fadeOut: number,
	fadeInVol: string,
	fadeOutVol: string,
}

export interface Movie {
	title: string,
	tags: string,
	desc: string,
	filmAttrs: Record<string, string>,
	/** meta children other than title/tag/desc, kept as they were */
	metaExtraXml: string[],
	scenes: Scene[],
	/** music and sound effects this editor can edit */
	sounds: MovieSound[],
	/** sounds that aren't editable here, kept as they are */
	extraSoundsXml: string[],
	/** linkages that aren't between a line and a character */
	extraLinkagesXml: string[],
}

/* ---------- helpers ---------- */

function esc(text:string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function cdata(text:string): string {
	return `<![CDATA[${text.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}
function serializeNode(node:Element): string {
	return new XMLSerializer().serializeToString(node);
}
function childText(el:Element, name:string): string {
	const c = Array.from(el.children).find((c) => c.tagName == name);
	return c ? (c.textContent ?? "") : "";
}
function childEl(el:Element, name:string): Element | undefined {
	return Array.from(el.children).find((c) => c.tagName == name);
}
function newGuid(): string {
	const hex = (n:number) => Array.from({ length: n }, () => "0123456789ABCDEF"[Math.floor(Math.random() * 16)]).join("");
	return `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
}

/** film duration attribute: seconds rounded to one decimal (129 frames -> "5.4") */
export function durationAttr(frames:number): string {
	return (Math.round(frames / FPS * 10) / 10).toString();
}

/** frames needed to play a sound of this many milliseconds */
export function msToFrames(ms:number): number {
	return Math.max(1, Math.ceil(ms / 1000 * FPS));
}

/* ---------- ids ---------- */

/** hands out element ids that aren't used anywhere in the movie yet */
export class IdMaker {
	next:Record<string, number> = {};
	constructor(movie?:Movie) {
		if (movie) {
			this.scan(serializeMovie(movie, true));
		}
	}
	scan(text:string) {
		for (const m of text.matchAll(/\b(AVATOR|PROP|SOUND|SCENE|EFFECT)(\d+)\b/g)) {
			const n = Number(m[2]) + 1;
			if (!this.next[m[1]] || this.next[m[1]] < n) {
				this.next[m[1]] = n;
			}
		}
	}
	make(prefix:"AVATOR" | "PROP" | "SOUND" | "SCENE" | "EFFECT"): string {
		const n = this.next[prefix] ?? (prefix == "SCENE" || prefix == "EFFECT" ? 0 : 1);
		this.next[prefix] = n + 1;
		return prefix + n;
	}
}

/* ---------- parsing ---------- */

/**
 * reads a character element. returns null for characters this editor
 * can't edit (eg. stock theme characters), which are kept as raw xml
 */
function parseCharacter(el:Element): Character | null {
	const actionEl = childEl(el, "action");
	if (!actionEl) return null;
	const actionFile = (actionEl.textContent ?? "").trim();
	// character creator characters: ugc.{charId}.{action}.xml
	const m = actionFile.match(/^ugc\.([^.]+)\.(.+)\.xml$/);
	if (!m) return null;
	const [, charId, actionId] = m;

	const nums = (name:string) => childText(el, name).split(",").map((v) => Number(v));
	const xs = nums("x"), ys = nums("y");
	const faces = (actionEl.getAttribute("face") ?? "1").split(",").map((v) => (Number(v) < 0 ? -1 : 1) as Facing);
	const hasMotion = !!childEl(el, "assetMotion") && xs.length > 1;

	// held and worn props: <prop>/<wear> with just a file inside
	const charProp = (name:string): CharProp | null | undefined => {
		const p = childEl(el, name);
		if (!p) return null;
		if (Array.from(p.children).some((c) => c.tagName != "file")) return undefined;
		return { id: p.getAttribute("id"), file: childText(p, "file") };
	};
	const held = charProp("prop"), worn = charProp("wear");
	if (held === undefined || worn === undefined) return null;

	let expression:string | null = null;
	let headId:string | null = null;
	const head = childEl(el, "head");
	if (head) {
		headId = head.getAttribute("id");
		const hf = childText(head, "file").trim();
		const hm = hf.match(/\.head\.(.+)\.xml$/);
		if (!hm) return null; // a head we don't understand, keep raw
		expression = hm[1];
	}
	// anything else inside the character we don't understand: keep it raw
	const known = new Set(["action", "head", "prop", "wear", "x", "y", "xscale", "yscale", "rotation", "assetMotion"]);
	if (Array.from(el.children).some((c) => !known.has(c.tagName))) {
		return null;
	}

	const char:Character = {
		id: el.getAttribute("id") ?? "",
		index: Number(el.getAttribute("index") ?? 0),
		raceCode: el.getAttribute("raceCode") ?? "1",
		charId,
		action: actionId,
		face: faces[0],
		motionFace: Number(actionEl.getAttribute("motionface") ?? 1) < 0 ? -1 : 1,
		x: xs[0],
		y: ys[0],
		xscale: Number(childText(el, "xscale").split(",")[0] || 1),
		yscale: Number(childText(el, "yscale").split(",")[0] || 1),
		rotation: Number(childText(el, "rotation").split(",")[0] || 0),
		expression,
		headId,
		motion: null,
		held,
		worn,
	};
	if (hasMotion) {
		// size or rotation changing during the move isn't editable here: keep raw
		for (const name of ["xscale", "yscale", "rotation"]) {
			const v = childText(el, name).split(",");
			if (v.length > 1 && v.some((x) => x != v[0])) return null;
		}
		const mode:MotionMode = actionId == "walk" ? "walk" : actionId == "run" ? "run" : "keep";
		char.motion = {
			mode,
			toX: xs[xs.length - 1],
			toY: ys[ys.length - 1],
			keptFaces: {
				start: faces[0],
				end: faces[faces.length - 1],
				motionFace: char.motionFace,
			},
		};
		if (mode != "keep") {
			// the standing action isn't stored while moving; stand is the default
			char.action = "stand";
		}
	}
	return char;
}

function parsePropEl(el:Element): PropData {
	return {
		id: el.getAttribute("id") ?? "",
		index: Number(el.getAttribute("index") ?? 0),
		file: childText(el, "file"),
		x: childText(el, "x"),
		y: childText(el, "y"),
		xscale: childText(el, "xscale") || "1",
		yscale: childText(el, "yscale") || "1",
		face: childText(el, "face") || "1",
		rotation: childText(el, "rotation") || "0",
	};
}

export function parseMovie(xml:string): Movie {
	const doc = new DOMParser().parseFromString(xml, "application/xml");
	if (doc.querySelector("parsererror")) {
		throw new Error("This video's file couldn't be read.");
	}
	const film = doc.documentElement;
	if (film.tagName != "film") {
		throw new Error("This isn't a video file.");
	}
	const filmAttrs:Record<string, string> = {};
	for (const a of Array.from(film.attributes)) filmAttrs[a.name] = a.value;

	const movie:Movie = {
		title: "",
		tags: "",
		desc: "",
		filmAttrs,
		metaExtraXml: [],
		scenes: [],
		sounds: [],
		extraSoundsXml: [],
		extraLinkagesXml: [],
	};

	const meta = childEl(film, "meta");
	if (meta) {
		for (const c of Array.from(meta.children)) {
			switch (c.tagName) {
				case "title": movie.title = c.textContent ?? ""; break;
				case "tag": movie.tags = c.textContent ?? ""; break;
				case "desc": movie.desc = c.textContent ?? ""; break;
				default: movie.metaExtraXml.push(serializeNode(c));
			}
		}
	}

	// sounds and their links to characters
	const soundEls = Array.from(film.children).filter((c) => c.tagName == "sound");
	const links = new Map<string, { charRef:string, sceneId:string, xml:string }>();
	for (const l of Array.from(film.children).filter((c) => c.tagName == "linkage")) {
		const m = (l.textContent ?? "").match(/^(SOUND\d+),~~~(AVATOR\d+),(SCENE\d+)~~~$/);
		if (m) {
			links.set(m[1], { charRef: m[2], sceneId: m[3], xml: serializeNode(l) });
		} else {
			movie.extraLinkagesXml.push(serializeNode(l));
		}
	}
	const linesByScene = new Map<string, Line[]>();
	for (const s of soundEls) {
		const id = s.getAttribute("id") ?? "";
		const link = links.get(id);
		const tts = childEl(s, "ttsdata");
		const file = childText(s, "sfile");
		const start = Number(childText(s, "start"));
		const stop = Number(childText(s, "stop"));
		// a line: a sound linked to a character, either text to speech or a
		// recorded or uploaded voice (no ttsdata, tts="0")
		const isVoice = tts ? s.getAttribute("tts") == "1" : s.getAttribute("tts") != "1" &&
			Array.from(s.children).every((c) => ["sfile", "start", "stop", "fadein", "fadeout"].includes(c.tagName));
		const simple = link && isVoice && file.length > 0 &&
			!childText(s, "trimStart") && !childText(s, "trimEnd");
		// music and sound effects: not linked to anyone, no speech data,
		// nothing this editor doesn't know about
		const known = new Set(["sfile", "start", "stop", "fadein", "fadeout"]);
		const isMusic = !link && !tts && s.getAttribute("tts") != "1" &&
			Array.from(s.children).every((c) => known.has(c.tagName)) &&
			file.length > 0 && stop > start;
		if (isMusic) {
			const fin = childEl(s, "fadein"), fout = childEl(s, "fadeout");
			movie.sounds.push({
				id,
				file,
				start,
				stop,
				vol: Number(s.getAttribute("vol") ?? 1),
				fadeIn: Number(fin?.getAttribute("duration") ?? 0),
				fadeOut: Number(fout?.getAttribute("duration") ?? 0),
				fadeInVol: fin?.getAttribute("vol") ?? "0",
				fadeOutVol: fout?.getAttribute("vol") ?? "0",
			});
			continue;
		}
		if (!simple) {
			movie.extraSoundsXml.push(serializeNode(s));
			if (link) movie.extraLinkagesXml.push(link.xml);
			continue;
		}
		const line:Line = {
			id,
			charRef: link!.charRef,
			text: tts ? childText(tts, "text") : "",
			voice: tts ? childText(tts, "voice") : "",
			...(tts ? {} : { source: "file" as const }),
			file,
			frames: Math.max(1, stop - start),
			vol: s.getAttribute("vol") ?? "1",
			track: s.getAttribute("track") ?? "0",
		};
		// remember the start so lines stay in their original order
		(line as any)._start = start;
		const list = linesByScene.get(link!.sceneId) ?? [];
		list.push(line);
		linesByScene.set(link!.sceneId, list);
	}

	for (const sc of Array.from(film.children).filter((c) => c.tagName == "scene")) {
		const scene:Scene = {
			id: sc.getAttribute("id") ?? "",
			guid: sc.getAttribute("guid") ?? newGuid(),
			frames: Number(sc.getAttribute("adelay") ?? DEFAULT_SCENE_FRAMES),
			color: sc.getAttribute("color") ?? "16777215",
			lock: sc.getAttribute("lock") ?? "N",
			durationSettingXml: "",
			background: null,
			characters: [],
			props: [],
			lines: [],
			extraXml: [],
			cameraXml: null,
			afterCameraXml: [],
			extraAttrs: {},
		};
		const knownAttrs = new Set(["id", "guid", "adelay", "color", "lock", "index", "combgId"]);
		for (const a of Array.from(sc.attributes)) {
			if (!knownAttrs.has(a.name)) scene.extraAttrs[a.name] = a.value;
		}
		const roomId = sc.getAttribute("combgId");
		const attached:PropData[] = [];
		const placed:PropData[] = [];
		for (const c of Array.from(sc.children)) {
			switch (c.tagName) {
				case "durationSetting":
					scene.durationSettingXml = serializeNode(c);
					break;
				case "bg":
					scene.background = {
						id: c.getAttribute("id") ?? "",
						file: childText(c, "file"),
						roomId,
						attachedProps: [],
					};
					break;
				case "prop": {
					const simple = Array.from(c.children).every((k) =>
						["file", "x", "y", "xscale", "yscale", "face", "rotation"].includes(k.tagName)) &&
						Array.from(c.attributes).every((a) => ["id", "index", "attached"].includes(a.name));
					if (c.getAttribute("attached") == "Y" && roomId) {
						attached.push(parsePropEl(c));
					} else if (!c.getAttribute("attached") && simple && !scene.cameraXml) {
						placed.push(parsePropEl(c));
					} else {
						scene.extraXml.push(serializeNode(c));
					}
					break;
				}
				case "char": {
					const ch = parseCharacter(c);
					if (ch) scene.characters.push(ch);
					else scene.extraXml.push(serializeNode(c));
					break;
				}
				case "effectAsset": {
					const eff = childEl(c, "effect");
					// the default camera is kept separately; anything else is extra
					if (!scene.cameraXml && eff?.getAttribute("id") == "cut") {
						scene.cameraXml = serializeNode(c);
					} else if (scene.cameraXml) {
						scene.afterCameraXml.push(serializeNode(c));
					} else {
						scene.extraXml.push(serializeNode(c));
					}
					break;
				}
				default:
					if (scene.cameraXml) {
						scene.afterCameraXml.push(serializeNode(c));
					} else {
						scene.extraXml.push(serializeNode(c));
					}
			}
		}
		// placed props drawn above the lowest character are "in front"
		const lowestChar = Math.min(...scene.characters.map((ch) => ch.index), Infinity);
		scene.props = placed.map((p) => ({
			...p,
			layer: scene.characters.length > 0 && p.index < lowestChar ? "back" : "front",
		}));
		if (scene.background) {
			scene.background.attachedProps = attached;
		} else {
			// furniture without a background? keep it as is
			scene.extraXml.push(...attached.map((p) => propXml(p, true)));
		}
		scene.lines = (linesByScene.get(scene.id) ?? [])
			.sort((a, b) => (a as any)._start - (b as any)._start);
		movie.scenes.push(scene);
	}
	// lines that point to a scene that doesn't exist: keep them raw
	for (const [sceneId, lines] of linesByScene) {
		if (!movie.scenes.some((s) => s.id == sceneId)) {
			for (const l of lines) {
				const s = soundEls.find((e) => e.getAttribute("id") == l.id);
				if (s) movie.extraSoundsXml.push(serializeNode(s));
				const link = links.get(l.id);
				if (link) movie.extraLinkagesXml.push(link.xml);
			}
		}
	}
	return movie;
}

/* ---------- writing ---------- */

function propXml(p:PropData, attached = false): string {
	return `<prop id="${esc(p.id)}" index="${p.index}"${attached ? ` attached="Y"` : ""}>` +
		`<file>${esc(p.file)}</file><x>${esc(p.x)}</x><y>${esc(p.y)}</y>` +
		`<xscale>${esc(p.xscale)}</xscale><yscale>${esc(p.yscale)}</yscale>` +
		`<face>${esc(p.face)}</face><rotation>${esc(p.rotation)}</rotation></prop>`;
}

/** facing while moving: towards where the character is going */
export function travelFace(c:Character): Facing {
	if (!c.motion) return c.face;
	if (c.motion.keptFaces) return c.motion.keptFaces.end;
	if (c.motion.toX > c.x) return -1;
	if (c.motion.toX < c.x) return 1;
	return c.face;
}

function charXml(c:Character, ids:IdMaker): string {
	const n = (v:number) => String(Math.round(v * 1e7) / 1e7);
	let action:string, faceAttr:string, motionFace:Facing;
	let x:string, y:string, xs:string, ys:string, rot:string;
	if (c.motion) {
		const f = travelFace(c);
		const actionId = c.motion.mode == "keep" ? c.action : c.motion.mode;
		action = `ugc.${c.charId}.${actionId}.xml`;
		const kept = c.motion.keptFaces;
		faceAttr = kept ? `${kept.start},${kept.end}` : `${f},${f}`;
		motionFace = kept ? kept.motionFace : f;
		x = `${n(c.x)},${n(c.motion.toX)}`;
		y = `${n(c.y)},${n(c.motion.toY)}`;
		xs = `${n(c.xscale)},${n(c.xscale)}`;
		ys = `${n(c.yscale)},${n(c.yscale)}`;
		rot = `${n(c.rotation)},${n(c.rotation)}`;
	} else {
		action = `ugc.${c.charId}.${c.action}.xml`;
		faceAttr = String(c.face);
		motionFace = c.motionFace ?? 1;
		x = n(c.x); y = n(c.y);
		xs = n(c.xscale); ys = n(c.yscale); rot = n(c.rotation);
	}
	let head = "";
	if (c.expression) {
		c.headId ||= ids.make("PROP");
		head = `<head id="${esc(c.headId)}" raceCode="${esc(c.raceCode)}">` +
			`<file>ugc.${esc(c.charId)}.head.${esc(c.expression)}.xml</file></head>`;
	}
	// order observed in reference 12: action, held prop, head, worn prop
	let held = "", worn = "";
	if (c.held) {
		c.held.id ||= ids.make("PROP");
		held = `<prop id="${esc(c.held.id)}"><file>${esc(c.held.file)}</file></prop>`;
	}
	if (c.worn) {
		c.worn.id ||= ids.make("PROP");
		worn = `<wear id="${esc(c.worn.id)}"><file>${esc(c.worn.file)}</file></wear>`;
	}
	return `<char id="${esc(c.id)}" index="${c.index}" raceCode="${esc(c.raceCode)}">` +
		`<action face="${faceAttr}" motionface="${motionFace}">${esc(action)}</action>` +
		held + head + worn +
		`<x>${x}</x><y>${y}</y><xscale>${xs}</xscale><yscale>${ys}</yscale><rotation>${rot}</rotation>` +
		(c.motion ? `<assetMotion ver="2"/>` : "") +
		`</char>`;
}

/** the default camera every scene gets (observed, widescreen) */
export function defaultCameraXml(id:string, index:number): string {
	return `<effectAsset id="${id}" themecode="common" index="${index}">` +
		`<effect x="0" y="0" w="550" h="310" rotate="0" id="cut" type="ZOOM" isCut="true" isPan="false"/>` +
		`<x>47</x><y>24</y><width>550</width><height>354</height><speech>0</speech></effectAsset>`;
}

const DEFAULT_DURATION_SETTING = `<durationSetting countMinimum="1" countTransition="1" countAction="1" countBubble="1" countSpeech="1"/>`;

/** frames a scene really lasts: what the user asked for, or longer to fit its lines */
export function sceneFrames(scene:Scene): number {
	const needed = scene.lines.reduce((sum, l) => sum + l.frames, 0) + (scene.lines.length > 0 ? 1 : 0);
	return Math.max(scene.frames, needed);
}

/**
 * music and sound effects. each one gets a track so that sounds playing at
 * the same time are on different tracks (observed: music track 0, a sound
 * effect overlapping it track 1), and an index in order.
 */
function musicXml(sounds:MovieSound[]): string {
	const order = sounds.map((s, i) => ({ s, i }))
		.sort((a, b) => a.s.start - b.s.start || a.i - b.i);
	const trackEnds:number[] = [];
	const out:string[] = [];
	order.forEach(({ s }, index) => {
		let track = trackEnds.findIndex((end) => end <= s.start);
		if (track == -1) {
			track = trackEnds.length;
			trackEnds.push(0);
		}
		trackEnds[track] = s.stop;
		const vol = String(Math.round(s.vol * 1000) / 1000);
		out.push(`<sound id="${esc(s.id)}" index="${index}" track="${track}" vol="${vol}" tts="0">` +
			`<sfile>${esc(s.file)}</sfile><start>${s.start}</start><stop>${s.stop}</stop>` +
			`<fadein duration="${Math.round(s.fadeIn)}" vol="${esc(s.fadeInVol)}"/>` +
			`<fadeout duration="${Math.round(s.fadeOut)}" vol="${esc(s.fadeOutVol)}"/>` +
			`</sound>`);
	});
	return out.join("");
}

/**
 * movement timing. every movement has an aTran entry in the scene's aTranList
 * (observed: duration 24, delay 0 for a default walk). entries for characters
 * that no longer move are removed; movements without an entry get one that
 * lasts the whole scene. the direction/section/timing values are copied from
 * what the flash editor wrote; their meaning isn't known yet.
 */
function withMotionTiming(scene:Scene, frames:number): string[] {
	const moving = new Set(scene.characters.filter((c) => c.motion).map((c) => c.id));
	const editable = new Set(scene.characters.map((c) => c.id));
	const out:string[] = [];
	const covered = new Set<string>();
	let list:Element | null = null;
	let listDoc:Document | null = null;
	for (const xml of scene.afterCameraXml ?? []) {
		if (!xml.startsWith("<aTranList")) {
			out.push(xml);
			continue;
		}
		const doc = new DOMParser().parseFromString(xml, "application/xml");
		const root = doc.documentElement;
		for (const t of Array.from(root.children)) {
			const target = t.getAttribute("target") ?? "";
			if (t.getAttribute("type") == "MotionPath" && editable.has(target)) {
				if (!moving.has(target) || covered.has(target)) {
					root.removeChild(t);
					continue;
				}
				covered.add(target);
			}
		}
		if (!list) {
			list = root;
			listDoc = doc;
			out.push("\u0000ATRAN\u0000");
		} else if (root.children.length > 0) {
			out.push(new XMLSerializer().serializeToString(root));
		}
	}
	const missing = [...moving].filter((id) => !covered.has(id));
	if (missing.length > 0 && !list) {
		listDoc = new DOMParser().parseFromString("<aTranList/>", "application/xml");
		list = listDoc.documentElement;
		out.push("\u0000ATRAN\u0000");
	}
	if (list && listDoc) {
		let nextId = Array.from(list.children).reduce((m, t) => Math.max(m, Number(t.getAttribute("id") ?? -1) + 1), 0);
		for (const id of missing) {
			const t = listDoc.createElement("aTran");
			t.setAttribute("id", String(nextId++));
			t.setAttribute("target", id);
			t.setAttribute("type", "MotionPath");
			t.setAttribute("atype", "Character");
			t.setAttribute("direction", "2");
			t.setAttribute("section", "6");
			t.setAttribute("timing", "3");
			t.setAttribute("duration", String(scene.motionFrames?.[id] ?? frames));
			t.setAttribute("delay", "0");
			t.textContent = "null";
			list.appendChild(t);
		}
		const text = list.children.length > 0 ? new XMLSerializer().serializeToString(list) : "";
		const i = out.indexOf("\u0000ATRAN\u0000");
		if (text) out[i] = text;
		else out.splice(i, 1);
	}
	return out;
}

/**
 * removes movement timing entries from a scene and returns them
 * (used when a scene's movements are turned into steps)
 */
export function takeMotionTimings(scene:Scene): Map<string, { duration:number, delay:number }> {
	const found = new Map<string, { duration:number, delay:number }>();
	scene.afterCameraXml = (scene.afterCameraXml ?? []).map((xml) => {
		if (!xml.startsWith("<aTranList")) return xml;
		const doc = new DOMParser().parseFromString(xml, "application/xml");
		const root = doc.documentElement;
		for (const t of Array.from(root.children)) {
			if (t.getAttribute("type") == "MotionPath") {
				found.set(t.getAttribute("target") ?? "", {
					duration: Number(t.getAttribute("duration") ?? 0),
					delay: Number(t.getAttribute("delay") ?? 0),
				});
				root.removeChild(t);
			}
		}
		return root.children.length > 0 ? new XMLSerializer().serializeToString(root) : "";
	}).filter((x) => x.length > 0);
	return found;
}

function setCameraIndex(xml:string, index:number): string {
	return xml.replace(/^(<effectAsset\b[^>]*?\bindex=")\d+(")/, `$1${index}$2`);
}

/**
 * writes the movie as the xml the flash editor and player read
 * @param forScan only used internally to look for ids, skips id generation
 */
export function serializeMovie(movie:Movie, forScan = false): string {
	const ids = forScan ? new IdMaker() : new IdMaker(undefined);
	if (!forScan) ids.scan(serializeMovie(movie, true));

	let totalFrames = 0;
	const sceneXml:string[] = [];
	const soundXml:string[] = [];
	const linkXml:string[] = [];
	movie.scenes.forEach((scene, sIndex) => {
		const frames = sceneFrames(scene);
		const sceneStart = totalFrames;
		totalFrames += frames;

		// same element order as the flash editor: background, characters,
		// the room's furniture, everything else, camera
		const parts:string[] = [];
		parts.push(scene.durationSettingXml || DEFAULT_DURATION_SETTING);
		let maxIndex = 0;
		const bg = scene.background;
		if (bg) {
			parts.push(`<bg id="${esc(bg.id)}" index="0"><file>${esc(bg.file)}</file></bg>`);
			for (const p of bg.attachedProps) maxIndex = Math.max(maxIndex, p.index);
		}
		// room furniture kept as-is (eg. a copied scene without the room's name,
		// reference 06) also sits below the characters
		for (const x of scene.extraXml) {
			if (x.startsWith("<prop") && /\battached="Y"/.test(x)) {
				const m = x.match(/\bindex="(\d+)"/);
				if (m) maxIndex = Math.max(maxIndex, Number(m[1]));
			}
		}
		// layers above the room: props behind the characters, the characters,
		// then props in front of them (reference 10: char 4, coffin in front 5)
		const placedProps = scene.props ?? [];
		if (!forScan) {
			let next = maxIndex + 1;
			for (const p of placedProps.filter((p) => p.layer == "back")) p.index = next++;
			for (const c of scene.characters) c.index = next++;
			for (const p of placedProps.filter((p) => p.layer != "back")) p.index = next++;
			maxIndex = next - 1;
		}
		for (const c of scene.characters) {
			maxIndex = Math.max(maxIndex, c.index);
			parts.push(forScan ?
				`<char id="${c.id}"/>${c.headId ? `<x id="${c.headId}"/>` : ""}` +
				`${c.held?.id ? `<x id="${c.held.id}"/>` : ""}${c.worn?.id ? `<x id="${c.worn.id}"/>` : ""}` :
				charXml(c, ids));
		}
		if (bg) {
			for (const p of bg.attachedProps) parts.push(propXml(p, true));
		}
		// placed props come after the room's furniture (reference 10)
		for (const p of placedProps) {
			parts.push(propXml(p));
			maxIndex = Math.max(maxIndex, p.index);
		}
		for (const x of scene.extraXml) {
			parts.push(x);
			for (const m of x.matchAll(/\bindex="(\d+)"/g)) maxIndex = Math.max(maxIndex, Number(m[1]));
		}
		if (scene.cameraXml) {
			parts.push(forScan ? scene.cameraXml : setCameraIndex(scene.cameraXml, maxIndex + 1));
		} else if (!forScan) {
			scene.cameraXml = defaultCameraXml(ids.make("EFFECT"), maxIndex + 1);
			parts.push(scene.cameraXml);
		}
		parts.push(...(forScan ? scene.afterCameraXml ?? [] : withMotionTiming(scene, frames)));

		const roomAttr = scene.background?.roomId ? ` combgId="${esc(scene.background.roomId)}"` : "";
		const extraAttrs = Object.entries(scene.extraAttrs ?? {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
		sceneXml.push(`<scene id="${esc(scene.id)}" adelay="${frames}" lock="${esc(scene.lock)}" index="${sIndex}" color="${esc(scene.color)}" guid="${esc(scene.guid)}"${roomAttr}${extraAttrs}>` +
			parts.join("") + `</scene>`);

		// lines play one after another, starting one frame into the scene
		let at = sceneStart + 1;
		for (const line of scene.lines) {
			const start = at;
			const stop = at + line.frames;
			at = stop;
			const isTts = !line.source || line.source == "tts";
			soundXml.push(`<sound id="${esc(line.id)}" index="0" track="${esc(line.track)}" vol="${esc(line.vol)}" tts="${isTts ? 1 : 0}">` +
				`<sfile>${esc(line.file)}</sfile><start>${start}</start><stop>${stop}</stop>` +
				`<fadein duration="0" vol="0"/><fadeout duration="0" vol="0"/>` +
				(isTts ? `<ttsdata><type>${cdata("tts")}</type><text>${cdata(line.text)}</text><voice>${cdata(line.voice)}</voice></ttsdata>` : "") +
				`</sound>`);
			linkXml.push(`<linkage>${esc(line.id)},~~~${esc(line.charRef)},${esc(scene.id)}~~~</linkage>`);
		}
	});

	const attrs = { ...movie.filmAttrs };
	attrs.copyable ??= "0";
	attrs.published ??= "0";
	attrs.pshare ??= "0";
	attrs.isWide ??= "1";
	attrs.duration = durationAttr(totalFrames);
	// keep the flash editor's attribute order
	const order = ["copyable", "duration", "published", "pshare", "isWide"];
	const attrText = [...order.filter((k) => k in attrs), ...Object.keys(attrs).filter((k) => !order.includes(k))]
		.map((k) => `${k}="${esc(attrs[k])}"`).join(" ");

	const meta = `<meta><title>${cdata(movie.title)}</title><tag>${cdata(movie.tags)}</tag>` +
		movie.metaExtraXml.filter((x) => x.startsWith("<hiddenTag")).join("") +
		`<desc>${cdata(movie.desc)}</desc>` +
		movie.metaExtraXml.filter((x) => !x.startsWith("<hiddenTag")).join("") +
		`</meta>`;

	return `<film ${attrText}>` + meta + sceneXml.join("") +
		soundXml.join("") + musicXml(movie.sounds ?? []) + movie.extraSoundsXml.join("") +
		linkXml.join("") + movie.extraLinkagesXml.join("") +
		`</film>`;
}

/* ---------- creating ---------- */

/** the meta block of a new video, same as the flash editor writes */
const NEW_META_EXTRA = [
	`<hiddenTag><![CDATA[]]></hiddenTag>`,
	`<mver><![CDATA[4]]></mver>`,
	`<studio>d7446f28669693f5b7a35d41831e43c3662c48bf</studio>`,
	`<thumbnail index="0"/>`,
	`<palette>` + ["333333", "999999", "fbfbfb", "669999", "55bbaa", "7fbb11", "15709b", "9a5d1",
		"6ab8d6", "da2021", "fecd31", "28c6c1", "37444f"].map((c) => `<color value="${c}"/>`).join("") + `</palette>`,
];

export function newMovie(title:string): Movie {
	return {
		title,
		tags: "",
		desc: "",
		filmAttrs: { copyable: "0", published: "0", pshare: "0", isWide: "1" },
		metaExtraXml: [...NEW_META_EXTRA],
		scenes: [],
		sounds: [],
		extraSoundsXml: [],
		extraLinkagesXml: [],
	};
}

export function newScene(ids:IdMaker): Scene {
	return {
		id: ids.make("SCENE"),
		guid: newGuid(),
		frames: DEFAULT_SCENE_FRAMES,
		color: "16777215",
		lock: "N",
		durationSettingXml: DEFAULT_DURATION_SETTING,
		background: null,
		characters: [],
		props: [],
		lines: [],
		extraXml: [],
		cameraXml: null,
		afterCameraXml: [],
		extraAttrs: {},
	};
}

/**
 * a new scene that starts how the given one ends, like "add scene" in the
 * flash editor: characters stand where their movement ended
 */
export function continueScene(prev:Scene, ids:IdMaker): Scene {
	const scene = newScene(ids);
	scene.background = prev.background ? {
		...prev.background,
		attachedProps: prev.background.attachedProps.map((p) => ({ ...p })),
	} : null;
	// placed props carry over unchanged
	scene.props = (prev.props ?? []).map((p) => ({ ...p }));
	scene.characters = prev.characters.map((c) => {
		const copy:Character = {
			...c,
			motion: null,
			headId: null,
			held: c.held ? { file: c.held.file, id: null } : null,
			worn: c.worn ? { file: c.worn.file, id: null } : null,
		};
		if (c.motion) {
			copy.face = travelFace(c);
			copy.motionFace = travelFace(c);
			copy.x = c.motion.toX;
			copy.y = c.motion.toY;
			copy.action = c.motion.mode == "keep" ? c.action : "stand";
		}
		return copy;
	});
	// props placed by hand and other kept things carry over too
	scene.extraXml = prev.extraXml.filter((x) => x.startsWith("<prop"));
	return scene;
}
