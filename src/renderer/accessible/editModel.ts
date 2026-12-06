/*
accessible editor: scenes made of steps
 in a saved video, each character has one action, one expression and at most
 one movement per scene. to let users write "walk to the bed, then say this
 line angrily, then walk back", a scene in the accessible editor is a starting
 setup plus a list of steps:
  - speak: a character says a line, optionally with an expression and/or
    action just for that line
  - move: a character walks, runs or slides to a new position
  - pause: nothing happens for a while
 when saving, each step becomes its own short scene that continues from the
 previous one (what "add scene" does in the flash editor). the first of those
 scenes stores the step list in an a11yscene attribute so the accessible
 editor can show them as one scene again. the flash editor drops that
 attribute when it saves, which just leaves ordinary scenes.
*/
import {
	type Character,
	type Line,
	type Motion,
	type MotionMode,
	type Movie,
	type Scene,
	DEFAULT_SCENE_FRAMES,
	IdMaker,
	continueScene,
	newScene,
	parseMovie,
	sceneFrames,
	serializeMovie,
	takeMotionTimings,
	travelFace,
} from "./movieModel";

export interface SpeakStep {
	kind: "speak",
	line: Line,
	/** expression just for this line; undefined = no change, null = automatic */
	expression?: string | null,
	/** action just for this line; undefined = no change */
	action?: string,
}
export interface MoveStep {
	kind: "move",
	charRef: string,
	mode: MotionMode,
	toX: number,
	toY: number,
	frames: number,
}
export interface PauseStep {
	kind: "pause",
	frames: number,
}
/** what one character does during an action step */
export interface ActPart {
	charRef: string,
	/** action during the step; undefined = no change */
	action?: string,
	/** expression during the step; undefined = no change, null = automatic */
	expression?: string | null,
	/** turn to face this way (1 = left, -1 = right); undefined = no change */
	face?: 1 | -1,
	/** slide somewhere while doing it (eg. knocked back), keeping the action */
	moveTo?: { x:number, y:number },
	/** keep the action and expression after the step, or go back to before */
	stays: boolean,
}
/**
 * one or more characters do something without talking, at the same time:
 * eg. someone waves, or one character pushes another, who loses their balance
 */
export interface ActStep {
	kind: "act",
	who: ActPart[],
	frames: number,
}
export type Step = SpeakStep | MoveStep | PauseStep | ActStep;

/** the characters a step involves */
export function stepChars(step:Step): string[] {
	switch (step.kind) {
		case "speak": return [step.line.charRef];
		case "move": return [step.charRef];
		case "act": return step.who.map((w) => w.charRef);
		default: return [];
	}
}

export interface EditScene {
	/** the starting setup: background, characters and where they start */
	setup: Scene,
	steps: Step[],
	/**
	 * true for scenes made in the flash editor: all their lines play in that
	 * one scene, exactly as before. becomes false as soon as the user uses
	 * steps that need more than one scene (moves, pauses, per-line options)
	 */
	plain: boolean,
	/** ids of the extra scenes this scene is saved as, reused between saves */
	partIds: { id:string, guid:string }[],
}

/**
 * music or a sound effect, placed relative to a scene so it stays in place
 * when earlier scenes get longer or shorter
 */
export interface EditSound {
	id: string,
	file: string,
	/** guid of the scene it starts in */
	startScene: string,
	/** frames after that scene starts */
	offset: number,
	/** play a number of frames, or until a scene ends */
	length: { kind:"frames", frames:number } | { kind:"untilSceneEnd", scene:string },
	vol: number,
	fadeIn: number,
	fadeOut: number,
	fadeInVol: string,
	fadeOutVol: string,
}

export interface EditMovie {
	movie: Movie,
	scenes: EditScene[],
	sounds: EditSound[],
	ids: IdMaker,
}

/** where each scene starts and ends on the video's timeline, in frames */
export function sceneTimes(scenes:EditScene[]): { guid:string, start:number, end:number }[] {
	let at = 0;
	return scenes.map((s) => {
		const start = at;
		at += editSceneFrames(s);
		return { guid: s.setup.guid, start, end: at };
	});
}

function soundsToEdit(movie:Movie, scenes:EditScene[]): EditSound[] {
	const times = sceneTimes(scenes);
	return (movie.sounds ?? []).map((s) => {
		// the scene this sound starts in (frames start at 1)
		let i = times.findIndex((t) => s.start - 1 >= t.start && s.start - 1 < t.end);
		if (i == -1) i = Math.max(0, times.length - 1);
		const t = times[i];
		const endScene = times.find((x) => x.end == s.stop && x.end > s.start - 1);
		return {
			id: s.id,
			file: s.file,
			startScene: t?.guid ?? "",
			offset: Math.max(0, s.start - 1 - (t?.start ?? 0)),
			length: endScene ?
				{ kind: "untilSceneEnd", scene: endScene.guid } :
				{ kind: "frames", frames: s.stop - s.start },
			vol: s.vol,
			fadeIn: s.fadeIn,
			fadeOut: s.fadeOut,
			fadeInVol: s.fadeInVol,
			fadeOutVol: s.fadeOutVol,
		} as EditSound;
	});
}

/** absolute start and stop frames of a sound, or null if its scene is gone */
export function soundFrames(sound:EditSound, times:{ guid:string, start:number, end:number }[]): { start:number, stop:number } | null {
	const t = times.find((x) => x.guid == sound.startScene);
	if (!t) return null;
	const start = t.start + 1 + sound.offset;
	let stop:number;
	if (sound.length.kind == "untilSceneEnd") {
		const scene = sound.length.scene;
		const e = times.find((x) => x.guid == scene);
		stop = e ? e.end : start + 1;
	} else {
		stop = start + sound.length.frames;
	}
	return { start, stop: Math.max(start + 1, stop) };
}

const DATA_ATTR = "a11yscene";
const PART_ATTR = "a11ypart";

function clone<T>(v:T): T {
	return JSON.parse(JSON.stringify(v));
}

function encode(scene:EditScene): string {
	const data = clone(scene);
	data.setup.extraAttrs = {};
	const json = JSON.stringify({ v: 1, scene: data });
	return btoa(unescape(encodeURIComponent(json)));
}
function decode(text:string): EditScene | null {
	try {
		const json = JSON.parse(decodeURIComponent(escape(atob(text))));
		if (json.v != 1 || !json.scene?.setup || !Array.isArray(json.scene.steps)) return null;
		// fill in anything added to the editor after the video was saved
		// (eg. videos saved before props existed have no prop list)
		const setup = json.scene.setup;
		setup.props ??= [];
		setup.characters ??= [];
		setup.lines ??= [];
		setup.extraXml ??= [];
		setup.afterCameraXml ??= [];
		setup.extraAttrs ??= {};
		json.scene.partIds ??= [];
		return json.scene;
	} catch (e) {
		return null;
	}
}

/** a scene from the flash editor: its lines become plain speak steps */
function plainScene(shot:Scene): EditScene {
	const setup = { ...shot, lines: [], extraAttrs: { ...shot.extraAttrs } };
	delete setup.extraAttrs[DATA_ATTR];
	delete setup.extraAttrs[PART_ATTR];
	return {
		setup,
		steps: shot.lines.map((line) => ({ kind: "speak", line } as SpeakStep)),
		// kept exactly as it is (including any whole-scene movement) until the
		// user adds a step that needs it split; see makeStepped
		plain: true,
		partIds: [],
	};
}

/**
 * turns a scene from the flash editor into one that uses steps. movements
 * set for the whole scene become move steps at the start, so nothing is lost.
 * returns how many movements were converted
 */
export function makeStepped(scene:EditScene): number {
	if (!scene.plain) return 0;
	const timings = takeMotionTimings(scene.setup);
	const moves:MoveStep[] = [];
	for (const c of scene.setup.characters) {
		if (c.motion) {
			const t = timings.get(c.id);
			moves.push({
				kind: "move",
				charRef: c.id,
				mode: c.motion.mode,
				toX: c.motion.toX,
				toY: c.motion.toY,
				// keep how long the movement took in the flash editor
				frames: t && t.duration > 0 ? t.duration : sceneFrames({ ...scene.setup, lines: [] }),
			});
			c.motion = null;
		}
	}
	scene.steps = [...moves, ...scene.steps];
	scene.plain = false;
	return moves.length;
}

export function loadEditMovie(xml:string): EditMovie {
	const movie = parseMovie(xml);
	const shots = movie.scenes;
	const scenes:EditScene[] = [];
	for (let i = 0; i < shots.length; i++) {
		const shot = shots[i];
		const data = shot.extraAttrs[DATA_ATTR];
		if (data) {
			const decoded = decode(data);
			const parts = decoded ? decoded.steps.length - 1 : -1;
			// every following part must still be there, in order
			let ok = !!decoded && parts >= 0;
			for (let p = 1; ok && p <= parts; p++) {
				ok = shots[i + p]?.extraAttrs[PART_ATTR] == String(p);
			}
			if (ok && decoded) {
				decoded.setup.extraAttrs = {};
				scenes.push(decoded);
				i += parts;
				continue;
			}
		}
		scenes.push(plainScene(shot));
	}
	movie.scenes = [];
	const sounds = soundsToEdit(movie, scenes);
	movie.sounds = [];
	const em:EditMovie = { movie, scenes, sounds, ids: new IdMaker() };
	em.ids.scan(xml);
	return em;
}

function findChar(chars:Character[], ref:string): Character | undefined {
	return chars.find((c) => c.id == ref);
}

/** the characters' state after a step has played */
function afterStep(chars:Character[], step:Step): Character[] {
	if (step.kind == "act") {
		return chars.map((c) => {
			const part = step.who.find((w) => w.charRef == c.id);
			if (!part) return c;
			const next:Character = { ...c, motion: null };
			if (part.face) {
				next.face = part.face;
				next.motionFace = part.face;
			}
			if (part.moveTo) {
				next.x = part.moveTo.x;
				next.y = part.moveTo.y;
			}
			if (part.stays) {
				if (part.action) next.action = part.action;
				if (part.expression !== undefined) next.expression = part.expression;
			}
			return next;
		});
	}
	if (step.kind != "move") return chars;
	return chars.map((c) => {
		if (c.id != step.charRef) return c;
		const moving:Character = { ...c, motion: { mode: step.mode, toX: step.toX, toY: step.toY } };
		return {
			...c,
			x: step.toX,
			y: step.toY,
			face: travelFace(moving),
			motionFace: travelFace(moving),
			action: step.mode == "keep" ? c.action : "stand",
			motion: null,
		};
	});
}

/** the characters' state at the start of a given step (index = steps.length for the end) */
export function stateBeforeStep(scene:EditScene, index:number): Character[] {
	let chars:Character[] = clone(scene.setup.characters).map((c) => ({ ...c, motion: null }));
	for (let i = 0; i < index && i < scene.steps.length; i++) {
		chars = afterStep(chars, scene.steps[i]);
	}
	return chars;
}

/** turns an edit scene into the scenes that get saved */
export function expandScene(scene:EditScene, ids:IdMaker): Scene[] {
	const setup = scene.setup;
	if (scene.steps.length == 0 || scene.plain) {
		const shot = clone(setup);
		shot.lines = scene.steps.filter((s) => s.kind == "speak").map((s) => (s as SpeakStep).line);
		shot.extraAttrs = {};
		return [shot];
	}
	const shots:Scene[] = [];
	let chars = stateBeforeStep(scene, 0);
	scene.steps.forEach((step, i) => {
		let shot:Scene;
		if (i == 0) {
			shot = clone(setup);
		} else {
			if (!scene.partIds[i - 1]) {
				const s = newScene(ids);
				scene.partIds[i - 1] = { id: s.id, guid: s.guid };
			}
			shot = clone(setup);
			shot.id = scene.partIds[i - 1].id;
			shot.guid = scene.partIds[i - 1].guid;
		}
		shot.lines = [];
		// expression ids (head ids) are new in every scene, like the flash editor
		shot.characters = clone(chars).map((c) => ({ ...c, headId: i == 0 ? c.headId : null }));
		switch (step.kind) {
			case "speak": {
				shot.lines = [step.line];
				shot.frames = 1; // grows to fit the line
				const speaker = findChar(shot.characters, step.line.charRef);
				if (speaker) {
					if (step.expression !== undefined) speaker.expression = step.expression;
					if (step.action) speaker.action = step.action;
				}
				break;
			}
			case "move": {
				const mover = findChar(shot.characters, step.charRef);
				if (mover) {
					mover.motion = { mode: step.mode, toX: step.toX, toY: step.toY } as Motion;
					// the move keeps its own speed even if this part is held longer
					shot.motionFrames = { [mover.id]: Math.max(1, step.frames) };
				}
				shot.frames = Math.max(1, step.frames);
				break;
			}
			case "pause":
				shot.frames = Math.max(1, step.frames);
				break;
			case "act": {
				const motionFrames:Record<string, number> = {};
				for (const part of step.who) {
					const c = findChar(shot.characters, part.charRef);
					if (!c) continue;
					if (part.action) c.action = part.action;
					if (part.expression !== undefined) c.expression = part.expression;
					if (part.face) {
						c.face = part.face;
						c.motionFace = part.face;
					}
					if (part.moveTo && Math.abs(part.moveTo.x - c.x) + Math.abs(part.moveTo.y - c.y) > 0.5) {
						// slides there doing the action, at the step's speed
						// (knocked back: they keep facing the same way, not the way they slide)
						c.motion = {
							mode: "keep", toX: part.moveTo.x, toY: part.moveTo.y,
							keptFaces: { start: c.face, end: c.face, motionFace: c.face },
						} as Motion;
						motionFrames[c.id] = Math.max(1, step.frames);
					}
				}
				if (Object.keys(motionFrames).length) shot.motionFrames = motionFrames;
				shot.frames = Math.max(1, step.frames);
				break;
			}
		}
		shot.extraAttrs = i == 0 ? { [DATA_ATTR]: "" } : { [PART_ATTR]: String(i) };
		chars = afterStep(chars, step);
		shots.push(shot);
	});
	// the scene lasts at least its set length (2.5 seconds by default, like the
	// flash editor): if the steps finish early, hold on the last moment
	const total = shots.reduce((sum, s) => sum + sceneFrames(s), 0);
	if (total < setup.frames) {
		const last = shots[shots.length - 1];
		last.frames = sceneFrames(last) + (setup.frames - total);
	}
	// the step data is written last, once all part ids exist
	shots[0].extraAttrs[DATA_ATTR] = encode(scene);
	return shots;
}

/** the whole video as saved xml */
export function buildXml(em:EditMovie): string {
	const movie:Movie = { ...em.movie, scenes: [], sounds: [] };
	const times = sceneTimes(em.scenes);
	for (const s of em.scenes) {
		movie.scenes.push(...expandScene(s, em.ids));
	}
	for (const s of em.sounds ?? []) {
		const f = soundFrames(s, times);
		if (!f) continue;
		movie.sounds.push({
			id: s.id,
			file: s.file,
			start: f.start,
			stop: f.stop,
			vol: s.vol,
			fadeIn: s.fadeIn,
			fadeOut: s.fadeOut,
			fadeInVol: s.fadeInVol,
			fadeOutVol: s.fadeOutVol,
		});
	}
	return serializeMovie(movie);
}

/** how long an edit scene plays, in frames */
export function editSceneFrames(scene:EditScene): number {
	// a throwaway id maker: this only measures, nothing is saved
	return expandScene(clone(scene), new IdMaker()).reduce((sum, s) => sum + sceneFrames(s), 0);
}

export function newEditScene(ids:IdMaker): EditScene {
	return { setup: newScene(ids), steps: [], plain: false, partIds: [] };
}

/** a new scene that starts where the given one ends */
export function continueEditScene(prev:EditScene, ids:IdMaker): EditScene {
	const end:Scene = { ...prev.setup, characters: stateBeforeStep(prev, prev.steps.length) };
	return { setup: continueScene(end, ids), steps: [], plain: false, partIds: [] };
}

export { DEFAULT_SCENE_FRAMES };
