<style lang="css" scoped>
.a11y_editor {
	background: #f4f3f8;
	color: #222;
	overflow-y: auto;
	padding: 0 24px 60px;
	width: 100%;
	height: 100%;
}
html.dark .a11y_editor {
	background: hsl(250 9% 14%);
	color: #e8e8e8;
}
/* busy buttons stay focusable (so a screen reader doesn't lose its place) but look dimmed */
.a11y_editor :deep(.btn[aria-disabled="true"]) {
	opacity: 0.6;
	cursor: default;
}
.editor_top {
	background: inherit;
	border-bottom: 1px solid #c9c6d8;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	position: sticky;
	top: 0;
	z-index: 2;
	padding: 8px 0;
}
.editor_top h1 {
	font-size: 20px;
	margin: 0 12px 0 0;
}
.editor_top .btn {
	margin: 0;
}
section {
	margin-top: 18px;
}
h2 {
	font-size: 18px;
	margin: 0 0 8px;
}
h3 {
	font-size: 16px;
	margin: 16px 0 6px;
}
label {
	display: inline-block;
	font-weight: bold;
	margin-right: 6px;
}
.field {
	margin: 6px 0;
}
input[type=text], input[type=number], select, textarea {
	font: inherit;
	padding: 3px 6px;
	max-width: 100%;
}
textarea {
	display: block;
	width: 520px;
	height: 70px;
}
fieldset {
	border: 1px solid #b9b5cc;
	border-radius: 4px;
	margin: 8px 0;
	padding: 6px 12px 10px;
}
legend {
	font-weight: bold;
	padding: 0 4px;
}
.list {
	margin: 0;
	padding-left: 24px;
}
.list li {
	margin: 4px 0;
}
.list li button.item {
	background: none;
	border: 1px solid transparent;
	border-radius: 3px;
	color: inherit;
	cursor: pointer;
	font: inherit;
	text-align: left;
	padding: 2px 6px;
}
.list li button.item[aria-current="true"] {
	background: #fc4f7d;
	color: #fff;
	font-weight: bold;
}
.small_btns .btn {
	font-size: 13px;
	margin: 2px 4px 2px 0;
	padding: 2px 8px;
}
.note {
	color: #5d6878;
	font-size: 14px;
}
html.dark .note {
	color: #b3b7be;
}
.description {
	background: #fff;
	border-left: 4px solid #fc4f7d;
	padding: 6px 10px;
	white-space: pre-line;
}
html.dark .description {
	background: hsl(250 9% 20%);
}
.error {
	color: #b00020;
	font-weight: bold;
}
html.dark .error {
	color: #ff8a9b;
}
</style>

<script setup lang="ts">
/*
accessible video editor
 a screen reader friendly editor that opens and saves the same videos as the
 flash editor. see docs/accessible-editor/ for the format and how it was
 checked against the flash editor.
*/
import {
	type CatalogSound,
	type CharInfo,
	type Engine,
	type ThemeBackground,
	type ThemeCatalog,
	type ThemeProp,
	addRc8650Firmware,
	uploadProp,
	getCharInfo,
	getEngines,
	getSounds,
	getThemeCatalog,
	loadMovieXml,
	makeSpeech,
	previewUrl,
	saveMovieXml,
	soundUrl,
	uploadSound,
} from "../accessible/api";
import {
	type EditMovie,
	type EditScene,
	type ActPart,
	type ActStep,
	type EditSound,
	type MoveStep,
	type PauseStep,
	type SpeakStep,
	type Step,
	buildXml,
	continueEditScene,
	editSceneFrames,
	loadEditMovie,
	makeStepped,
	newEditScene,
	sceneTimes,
	soundFrames,
	stateBeforeStep,
	stepChars,
} from "../accessible/editModel";
import {
	type Character,
	type MotionMode,
	type PlacedProp,
	type PositionId,
	DEFAULT_CHAR_X,
	DEFAULT_CHAR_Y,
	FPS,
	IdMaker,
	POSITIONS,
	msToFrames,
	nearestPosition,
	newMovie,
	positionX,
	sceneFrames,
} from "../accessible/movieModel";
import { announce, focusMainHeading } from "../utils/a11y";
import Button from "../components/controls/Button.vue";
import ExportDialog from "../components/ExportDialog.vue";
import { computed, markRaw, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import openPlayerWindow from "../utils/openPlayerWindow";
import ThemeSelector from "../components/ThemeSelector.vue";
import { useRoute, useRouter } from "vue-router";

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const loadError = ref("");
const showThemeSelector = ref(false);
const saving = ref(false);
const dirty = ref(false);
const showExport = ref(false);
const movieId = ref<string | undefined>(undefined);
const em = ref<EditMovie | null>(null);
const catalog = ref<ThemeCatalog | null>(null);
const engines = ref<Engine[]>([]);
const charInfo = reactive<Record<string, CharInfo>>({});
const selectedScene = ref(0);
const description = ref("");

/* ---------- names ---------- */

function charName(charId:string): string {
	return catalog.value?.characters.find((c) => c.id == charId)?.name ||
		charInfo[charId]?.name || "Character";
}
/** name of a character in a scene by its element id */
function refName(scene:EditScene, ref:string): string {
	const c = scene.setup.characters.find((c) => c.id == ref);
	return c ? charName(c.charId) : "A character";
}
function backgroundName(scene:EditScene): string {
	const bg = scene.setup.background;
	if (!bg) return "No background";
	const themeId = catalog.value?.id;
	const found = catalog.value?.backgrounds.find((b) =>
		(b.kind == "room" && bg.roomId == `${themeId}.${b.id}`) ||
		(b.kind == "background" && !bg.roomId && b.file == bg.file));
	if (found) return found.name;
	// not from this theme's list, describe it from the file name
	const file = bg.file.split(".").slice(1, -1).join(" ").replace(/_bg$/, "").replace(/_/g, " ");
	return file ? file.charAt(0).toUpperCase() + file.slice(1) : "Background";
}
/**
 * action names a screen reader can tell apart: some characters have several
 * actions with the same name in a category (eg. five called Kiss), so those
 * get numbers, eg. "Kiss 2"
 */
const actionLabelCache = new Map<string, { count:number, labels:Map<string, string> }>();
function actionLabels(charId:string): Map<string, string> {
	const actions = charInfo[charId]?.actions ?? [];
	const cached = actionLabelCache.get(charId);
	if (cached && cached.count == actions.length) return cached.labels;
	const total = new Map<string, number>();
	for (const a of actions) {
		const key = a.category + "|" + a.name;
		total.set(key, (total.get(key) ?? 0) + 1);
	}
	const seen = new Map<string, number>();
	const labels = new Map<string, string>();
	for (const a of actions) {
		const key = a.category + "|" + a.name;
		const n = (seen.get(key) ?? 0) + 1;
		seen.set(key, n);
		labels.set(a.id, total.get(key)! > 1 ? `${a.name} ${n}` : a.name);
	}
	actionLabelCache.set(charId, { count: actions.length, labels });
	return labels;
}
function actionName(charId:string, actionId:string): string {
	return actionLabels(charId).get(actionId) ?? actionId;
}
function facialName(charId:string, id:string | null | undefined): string {
	if (!id) return "automatic";
	return (charInfo[charId]?.facials.find((f) => f.id == id)?.name ?? id).toLowerCase();
}
function positionName(x:number): string {
	return POSITIONS.find((p) => p.id == nearestPosition(x))!.name.toLowerCase();
}
/** a voice's name with its engine, eg. "Joey (Streamlabs)" */
function voiceName(id:string): string {
	for (const e of engines.value) {
		const v = e.voices.find((v) => v.id == id);
		if (v) return `${v.name} (${e.name})`;
	}
	return id;
}
function seconds(frames:number): string {
	const s = Math.round(frames / FPS * 10) / 10;
	return `${s} ${s == 1 ? "second" : "seconds"}`;
}

/* ---------- loading ---------- */

/** works out a video's theme from its first background */
function guessTheme(m:EditMovie): string {
	for (const s of m.scenes) {
		const bg = s.setup.background;
		const src = bg?.roomId || bg?.file;
		if (src && !src.startsWith("ugc.")) return src.split(".")[0];
	}
	return "custom";
}

async function loadCharInfos() {
	if (!em.value) return;
	const ids = new Set<string>();
	for (const s of em.value.scenes) {
		for (const c of s.setup.characters) ids.add(c.charId);
	}
	await Promise.all([...ids].map(async (id) => {
		if (charInfo[id]) return;
		try {
			charInfo[id] = await getCharInfo(id);
		} catch (e) {
			// the character's file is missing; it can still be kept, just not edited
		}
	}));
}

async function startNew(themeId:string) {
	showThemeSelector.value = false;
	loading.value = true;
	try {
		catalog.value = await getThemeCatalog(themeId);
		const movie = newMovie("Untitled video");
		// handing out ids isn't a change the user made, so it isn't tracked
		const ids = markRaw(new IdMaker());
		const m:EditMovie = { movie, scenes: [], sounds: [], ids };
		const scene = newEditScene(ids);
		const bg = catalog.value.backgrounds.find((b) => b.isDefault) ?? catalog.value.backgrounds[0];
		if (bg) applyBackground(scene, bg, ids);
		m.scenes.push(scene);
		em.value = m;
		selectedScene.value = 0;
		await loadSoundCatalog();
		dirty.value = true;
		loading.value = false;
		await nextTick();
		focusMainHeading();
		announce(`New video in ${catalog.value.name}. One scene with ${bg ? bg.name : "no background"}.`);
	} catch (e) {
		loadError.value = `Couldn't start a new video: ${(e as Error).message}`;
		loading.value = false;
	}
}

async function loadExisting(id:string) {
	loading.value = true;
	try {
		const xml = await loadMovieXml(id);
		const m = loadEditMovie(xml);
		m.ids = markRaw(m.ids);
		catalog.value = await getThemeCatalog(guessTheme(m));
		em.value = m;
		movieId.value = id;
		await Promise.all([loadCharInfos(), loadSoundCatalog()]);
		selectedScene.value = 0;
		loading.value = false;
		await nextTick();
		dirty.value = false;
		focusMainHeading();
		announce(`Opened ${m.movie.title || "untitled video"}. ${m.scenes.length} ${m.scenes.length == 1 ? "scene" : "scenes"}.`);
	} catch (e) {
		loadError.value = `Couldn't open this video: ${(e as Error).message}`;
		loading.value = false;
	}
}

/* ---------- scene helpers ---------- */

const scene = computed(() => em.value?.scenes[selectedScene.value] ?? null);

function sceneSummary(s:EditScene, i:number): string {
	const chars = s.setup.characters.length;
	const steps = s.steps.length;
	const parts = [
		`Scene ${i + 1}: ${backgroundName(s)}`,
		`${chars} ${chars == 1 ? "character" : "characters"}`,
		`${steps} ${steps == 1 ? "step" : "steps"}`,
		seconds(editSceneFrames(s)),
	];
	return parts.join(", ");
}

function applyBackground(s:EditScene, bg:ThemeBackground, ids?:IdMaker) {
	const themeId = catalog.value!.id;
	// the room's furniture has fixed ids; make sure new ids never repeat them
	(ids ?? em.value?.ids)?.scan(JSON.stringify(bg.props ?? []));
	if (bg.kind == "room") {
		s.setup.background = {
			id: bg.bg!.id,
			file: bg.bg!.file,
			roomId: `${themeId}.${bg.id}`,
			attachedProps: (bg.props ?? []).map((p) => ({ ...p })),
		};
	} else {
		s.setup.background = {
			id: `${bg.id.replace(/\.\w+$/, "")}_BG`,
			file: bg.file!,
			roomId: null,
			attachedProps: [],
		};
	}
}

/** the id of the background option the current scene uses */
const backgroundChoice = computed({
	get() {
		const s = scene.value;
		const bg = s?.setup.background;
		if (!s || !bg || !catalog.value) return "";
		const themeId = catalog.value.id;
		const found = catalog.value.backgrounds.find((b) =>
			(b.kind == "room" && bg.roomId == `${themeId}.${b.id}`) ||
			(b.kind == "background" && !bg.roomId && b.file == bg.file));
		return found ? `${found.kind}:${found.id}` : "current";
	},
	set(value:string) {
		const s = scene.value;
		if (!s || !catalog.value || value == "current") return;
		const [kind, ...rest] = value.split(":");
		const id = rest.join(":");
		const bg = catalog.value.backgrounds.find((b) => b.kind == kind && b.id == id);
		if (bg) {
			applyBackground(s, bg);
			announce(`Background: ${bg.name}`);
		}
	},
});
const rooms = computed(() => catalog.value?.backgrounds.filter((b) => b.kind == "room") ?? []);
const plainBgs = computed(() => catalog.value?.backgrounds.filter((b) => b.kind == "background") ?? []);

/* ---------- scenes ---------- */

function selectScene(i:number) {
	selectedScene.value = i;
	description.value = "";
	announce(`Scene ${i + 1} selected`);
}

function addSceneAfter() {
	const m = em.value;
	if (!m) return;
	const prev = m.scenes[selectedScene.value];
	const s = prev ? continueEditScene(prev, m.ids) : newEditScene(m.ids);
	m.scenes.splice(selectedScene.value + 1, 0, s);
	selectedScene.value++;
	announce(`Scene ${selectedScene.value + 1} added. It starts where the previous scene ends.`);
}

function addEmptyScene() {
	const m = em.value;
	if (!m) return;
	const s = newEditScene(m.ids);
	const prevBg = m.scenes[selectedScene.value]?.setup.background;
	if (prevBg) s.setup.background = JSON.parse(JSON.stringify(prevBg));
	m.scenes.splice(selectedScene.value + 1, 0, s);
	selectedScene.value++;
	announce(`Empty scene ${selectedScene.value + 1} added, with the same background.`);
}

function moveScene(dir:-1 | 1) {
	const m = em.value;
	if (!m) return;
	const i = selectedScene.value, j = i + dir;
	if (j < 0 || j >= m.scenes.length) {
		announce(dir < 0 ? "Already the first scene" : "Already the last scene");
		return;
	}
	[m.scenes[i], m.scenes[j]] = [m.scenes[j], m.scenes[i]];
	selectedScene.value = j;
	announce(`Scene moved to position ${j + 1}`);
}

function deleteScene() {
	const m = em.value;
	if (!m) return;
	if (m.scenes.length == 1) {
		announce("A video needs at least one scene", true);
		return;
	}
	const doomed = m.scenes[selectedScene.value];
	const guid = doomed.setup.guid;
	const startingHere = m.sounds.filter((s) => s.startScene == guid);
	const soundNote = startingHere.length ?
		` ${startingHere.length} ${startingHere.length == 1 ? "sound starts" : "sounds start"} in it and will be removed too.` : "";
	if (!confirm(`Delete scene ${selectedScene.value + 1}? This can't be undone.${soundNote}`)) return;
	// sounds that played until the end of this scene keep their current length
	const times = sceneTimes(m.scenes);
	for (const s of m.sounds) {
		if (s.length.kind == "untilSceneEnd" && s.length.scene == guid) {
			const f = soundFrames(s, times);
			s.length = { kind: "frames", frames: f ? f.stop - f.start : 1 };
		}
	}
	m.sounds = m.sounds.filter((s) => s.startScene != guid);
	m.scenes.splice(selectedScene.value, 1);
	selectedScene.value = Math.min(selectedScene.value, m.scenes.length - 1);
	announce(`Scene deleted. Scene ${selectedScene.value + 1} selected.`);
}

/** scene length in seconds, for scenes without steps */
const sceneSeconds = computed({
	get: () => scene.value ? Math.round(scene.value.setup.frames / FPS * 10) / 10 : 0,
	set(v:number) {
		if (!scene.value || !(v > 0)) return;
		scene.value.setup.frames = Math.max(1, Math.round(v * FPS));
	},
});
const sceneUsesSteps = computed(() => !!scene.value && !scene.value.plain && scene.value.steps.length > 0);

/* ---------- characters ---------- */

const characterGroups = computed(() => {
	const groups = new Map<string, { id:string, name:string }[]>();
	for (const c of catalog.value?.characters ?? []) {
		if (!groups.has(c.category)) groups.set(c.category, []);
		groups.get(c.category)!.push(c);
	}
	return [...groups.entries()];
});
const newCharId = ref("");

function freePosition(s:EditScene): number {
	const used = s.setup.characters.map((c) => nearestPosition(c.x));
	const order:PositionId[] = ["center", "center_left", "center_right", "left", "right", "far_left", "far_right"];
	const free = order.find((p) => !used.includes(p)) ?? "center";
	return positionX(free);
}

async function addCharacter() {
	const s = scene.value;
	const m = em.value;
	if (!s || !m || !newCharId.value) {
		announce("Choose a character first", true);
		return;
	}
	let info:CharInfo;
	try {
		info = charInfo[newCharId.value] ?? await getCharInfo(newCharId.value);
		charInfo[newCharId.value] = info;
	} catch (e) {
		announce(`Couldn't load that character: ${(e as Error).message}`, true);
		return;
	}
	const c:Character = {
		id: m.ids.make("AVATOR"),
		index: 1,
		raceCode: "1",
		charId: newCharId.value,
		action: info.defaultAction,
		face: 1,
		motionFace: 1,
		x: freePosition(s),
		y: DEFAULT_CHAR_Y,
		xscale: 1,
		yscale: 1,
		rotation: 0,
		expression: null,
		headId: null,
		motion: null,
	};
	s.setup.characters.push(c);
	announce(`${charName(c.charId)} added at ${positionName(c.x)}, ${actionName(c.charId, c.action).toLowerCase()}, facing left.`);
}

function removeCharacter(c:Character) {
	const s = scene.value;
	if (!s) return;
	const used = s.steps.some((st) => stepChars(st).includes(c.id));
	if (used && !confirm(`${charName(c.charId)} has lines, moves or actions in this scene. Remove the character and those steps?`)) return;
	if (editingStep.value != null) resetStepForm();
	s.steps = s.steps.filter((st) => !stepChars(st).includes(c.id));
	s.setup.characters = s.setup.characters.filter((x) => x !== c);
	announce(`${charName(c.charId)} removed from the scene`);
}

function actionGroups(charId:string): [string, { id:string, name:string }[]][] {
	const info = charInfo[charId];
	if (!info) return [];
	const groups = new Map<string, { id:string, name:string }[]>();
	for (const a of info.actions) {
		if (a.isMotion) continue;
		const g = a.category ? a.category.charAt(0).toUpperCase() + a.category.slice(1) : "Basic";
		if (!groups.has(g)) groups.set(g, []);
		groups.get(g)!.push({ id: a.id, name: actionName(charId, a.id) });
	}
	return [...groups.entries()];
}
function sortedFacials(charId:string) {
	return [...(charInfo[charId]?.facials ?? [])].sort((a, b) => a.name.localeCompare(b.name));
}

function setPosition(c:Character, id:PositionId) {
	c.x = positionX(id);
	if (c.motion) c.motion.keptFaces = undefined;
}
function stopWholeSceneMove(c:Character) {
	c.motion = null;
	announce(`${charName(c.charId)} no longer moves in this scene`);
}

/* ---------- steps ---------- */

type StepKind = "speak" | "move" | "pause" | "act" | "interact";
const newStepKind = ref<StepKind>("speak");
const stepChar = ref("");
const lineText = ref("");
const lineVolume = ref(1);
const lineExpression = ref<string>("__keep");
const lineAction = ref<string>("__keep");
const moveMode = ref<MotionMode>("walk");
const moveTo = ref<PositionId>("right");
const moveSeconds = ref(2);
const pauseSeconds = ref(1);

/*
 the visible count is only a note for sighted users: a changing description
 makes screen readers read the whole thing again on every character typed,
 so the limit is in the label and the count is said only when it gets low
*/
let lastCharactersLeft = -1;
watch(lineText, (text) => {
	const left = 180 - text.length;
	if (left > 20) {
		lastCharactersLeft = -1;
		return;
	}
	if (left != 0 && left != 10 && left != 20) return;
	if (left == lastCharactersLeft) return;
	lastCharactersLeft = left;
	announce(left == 0 ? "No characters left." : `${left} characters left.`);
});

const stepBusy = ref(false);
const stepError = ref("");
/** the step being changed, or null when the form adds a new one */
const editingStep = ref<number | null>(null);
/** the voice the changed line started with, to tell a real change from a fallback */
const editVoice = ref("");
/** a working copy of an act step's parts while it's being changed */
const actPartDrafts = ref<{ charRef:string, action:string, expression:string, stays:boolean, end:string, endPos:PositionId, endProp:string }[]>([]);
const stepFormEl = ref<HTMLFieldSetElement | null>(null);

/** the parts of an act step being changed, or null when it isn't one */
const editingActParts = computed(() => {
	const s = scene.value;
	const i = editingStep.value;
	if (!s || i == null) return null;
	const step = s.steps[i];
	return step && step.kind == "act" ? actPartDrafts.value : null;
});

/* ---------- recorded and uploaded voices ---------- */

/*
besides text to speech, a line can be recorded with the microphone or come
from an audio file (eg. made with another text-to-speech site). the flash
editor offers the same: record, upload, reuse an upload, or text to speech
*/
type LineSource = "tts" | "mic" | "file";
const lineSource = ref<LineSource>("tts");
/** the chosen audio file for a line, eg. "ugc.ab12cd34.mp3" */
const voiceClip = ref("");
const voiceUploadInput = ref<HTMLInputElement | null>(null);
const voiceUploadBusy = ref(false);
/** your uploaded sounds (and earlier recordings) */
const myClips = computed(() => soundCatalog.value.filter((s) => s.source == "Your sounds"));

type RecState = "idle" | "waiting" | "recording" | "processing";
const recState = ref<RecState>("idle");
const recordedMs = ref(0);
let recorded:{ blob:Blob, url:string } | null = null;
let recStream:MediaStream | null = null;
let recorder:MediaRecorder | null = null;
let recChunks:Blob[] = [];

const recLabel = computed(() => {
	switch (recState.value) {
		case "waiting": return "Cancel recording";
		case "recording": return "Stop recording";
		case "processing": return "Getting the recording ready…";
		default: return recordedMs.value ? "Record again" : "Start recording";
	}
});

/** a short tone, so you know when recording starts and stops */
function beep(freq:number, ms:number): Promise<void> {
	return new Promise((res) => {
		try {
			const ctx = new AudioContext();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			gain.gain.value = 0.2;
			osc.frequency.value = freq;
			osc.connect(gain).connect(ctx.destination);
			osc.start();
			window.setTimeout(() => {
				osc.stop();
				ctx.close();
				res();
			}, ms);
		} catch (e) {
			res();
		}
	});
}

function stopMic() {
	recStream?.getTracks().forEach((t) => t.stop());
	recStream = null;
}

async function toggleRecording() {
	if (recState.value == "processing" || stepBusy.value) return;
	if (recState.value == "recording") {
		recState.value = "processing";
		if (recorder && recorder.state != "inactive") recorder.stop();
		return;
	}
	if (recState.value == "waiting") {
		recState.value = "idle";
		stopMic();
		announce("Recording cancelled");
		return;
	}
	if (recState.value != "idle") return;
	stepError.value = "";
	try {
		recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
	} catch (e) {
		stepError.value = "The microphone couldn't be used. Check that one is plugged in, and that Windows lets desktop apps use it " +
			"(Settings, Privacy and security, Microphone).";
		announce(stepError.value, true);
		return;
	}
	recState.value = "waiting";
	// give the screen reader time to finish talking, so it isn't recorded
	announce("Recording starts after the beep. Press Stop recording when you're done.");
	await new Promise((r) => window.setTimeout(r, 3000));
	if (recState.value != "waiting") return;
	await beep(880, 150);
	if (recState.value != "waiting" || !recStream) return;
	recChunks = [];
	recorder = new MediaRecorder(recStream);
	recorder.ondataavailable = (e) => {
		if (e.data.size) recChunks.push(e.data);
	};
	recorder.onstop = finishRecording;
	recorder.start();
	recState.value = "recording";
}

async function finishRecording() {
	stopMic();
	beep(440, 150);
	try {
		const blob = new Blob(recChunks, { type: recorder?.mimeType || "audio/webm" });
		const wav = await trimmedWav(blob);
		if (!wav) {
			stepError.value = "Nothing was heard in the recording. Check the microphone and try again.";
			announce(stepError.value, true);
			return;
		}
		if (recorded) URL.revokeObjectURL(recorded.url);
		recorded = { blob: wav.blob, url: URL.createObjectURL(wav.blob) };
		recordedMs.value = wav.ms;
		announce(`Recorded ${lengthText(wav.ms)}. You can listen to it, record again, or ${editingStep.value != null ? "save the change" : "add the line"}.`);
	} catch (e) {
		stepError.value = "The recording couldn't be read: " + (e as Error).message;
		announce(stepError.value, true);
	} finally {
		recState.value = "idle";
	}
}

/**
 * turns a recording into a wav file, without the silence at the start and
 * end (so the mouth starts moving when the talking does)
 * @returns null when there's nothing but silence
 */
async function trimmedWav(blob:Blob): Promise<{ blob:Blob, ms:number } | null> {
	const ctx = new AudioContext();
	let buf:AudioBuffer;
	try {
		buf = await ctx.decodeAudioData(await blob.arrayBuffer());
	} finally {
		ctx.close();
	}
	const rate = buf.sampleRate;
	const data = new Float32Array(buf.length);
	for (let c = 0; c < buf.numberOfChannels; c++) {
		const ch = buf.getChannelData(c);
		for (let i = 0; i < ch.length; i++) data[i] += ch[i] / buf.numberOfChannels;
	}
	// loud enough to be talking: louder than 2% of full volume
	const loud = (i:number) => Math.abs(data[i]) > 0.02;
	let first = 0, last = data.length - 1;
	while (first < data.length && !loud(first)) first++;
	while (last > first && !loud(last)) last--;
	if (last - first < rate * 0.15) return null;
	// keep a little air around it
	const start = Math.max(0, first - Math.round(rate * 0.08));
	const end = Math.min(data.length, last + Math.round(rate * 0.2));
	const n = end - start;
	const out = new DataView(new ArrayBuffer(44 + n * 2));
	const str = (o:number, s:string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
	str(0, "RIFF");
	out.setUint32(4, 36 + n * 2, true);
	str(8, "WAVE");
	str(12, "fmt ");
	out.setUint32(16, 16, true);
	out.setUint16(20, 1, true);
	out.setUint16(22, 1, true);
	out.setUint32(24, rate, true);
	out.setUint32(28, rate * 2, true);
	out.setUint16(32, 2, true);
	out.setUint16(34, 16, true);
	str(36, "data");
	out.setUint32(40, n * 2, true);
	for (let i = 0; i < n; i++) {
		const v = Math.max(-1, Math.min(1, data[start + i]));
		out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
	}
	return { blob: new Blob([out.buffer], { type: "audio/wav" }), ms: Math.round(n / rate * 1000) };
}

function listenToRecording() {
	if (recorded) play(recorded.url);
}

async function uploadVoiceClip() {
	if (voiceUploadBusy.value) return;
	const file = voiceUploadInput.value?.files?.[0];
	if (!file) {
		announce("Choose an audio file first", true);
		return;
	}
	voiceUploadBusy.value = true;
	stepError.value = "";
	announce(`Uploading ${file.name}`);
	try {
		const s = await uploadSound(file, file.name.replace(/\.\w+$/, ""), "voiceover");
		soundCatalog.value = [...soundCatalog.value, s];
		if (voiceUploadInput.value) voiceUploadInput.value.value = "";
		voiceClip.value = s.file;
		announce(`${s.name} uploaded, ${lengthText(s.durationMs)}. It's chosen as the audio file for this line.`);
	} catch (e) {
		stepError.value = (e as Error).message;
		announce(stepError.value, true);
	} finally {
		voiceUploadBusy.value = false;
	}
}

onUnmounted(() => {
	stopMic();
	if (recorded) URL.revokeObjectURL(recorded.url);
});

let savedEngine = "streamlabs";
let savedVoice = "joey";
try {
	savedEngine = localStorage.getItem("a11yEditorEngine") || savedEngine;
	savedVoice = localStorage.getItem("a11yEditorVoice") || savedVoice;
} catch (e) {}
const engineId = ref(savedEngine);
const voiceId = ref(savedVoice);
const engine = computed(() => engines.value.find((e) => e.id == engineId.value));
const voiceGroups = computed(() => {
	const groups = new Map<string, Engine["voices"]>();
	for (const v of engine.value?.voices ?? []) {
		if (!groups.has(v.languageName)) groups.set(v.languageName, []);
		groups.get(v.languageName)!.push(v);
	}
	return [...groups.entries()];
});
watch(engineId, (id) => {
	try { localStorage.setItem("a11yEditorEngine", id); } catch (e) {}
	const e = engines.value.find((e) => e.id == id);
	if (e && !e.voices.some((v) => v.id == voiceId.value)) {
		// prefer a voice that's known to work; the first one may have failed its check
		voiceId.value = firstUsableVoice(e.voices)?.id ?? e.voices[0]?.id ?? "";
	}
	if (e && !e.working) {
		announce(`${e.name} voices don't work in this version of Wrapper: Offline yet`, true);
	} else if (e?.needsFirmware) {
		announce(`${e.name} needs its firmware file before it can speak. You can add it below.`);
	}
});

/* ---------- RC8650 firmware ---------- */

const firmwareInput = ref<HTMLInputElement | null>(null);
const firmwareBusy = ref(false);

async function addFirmware() {
	if (firmwareBusy.value) return;
	const file = firmwareInput.value?.files?.[0];
	if (!file) {
		announce("Choose the firmware file first", true);
		return;
	}
	firmwareBusy.value = true;
	stepError.value = "";
	announce(`Adding ${file.name}`);
	try {
		const info = await addRc8650Firmware(file);
		applyEngines(await getEngines(true));
		const e = engines.value.find((e) => e.id == "rc8650");
		if (e) {
			engineId.value = e.id;
			voiceId.value = firstUsableVoice(e.voices)?.id ?? "";
		}
		announce(`Firmware added: ${info.chip} version ${info.version}, ${info.voices} voices. ${voiceId.value ? voiceName(voiceId.value) : "The first voice"} is chosen.`);
	} catch (e) {
		stepError.value = (e as Error).message;
		announce(stepError.value, true);
	} finally {
		firmwareBusy.value = false;
	}
}
watch(voiceId, (id) => {
	try { localStorage.setItem("a11yEditorVoice", id); } catch (e) {}
});

/** why the chosen voice can't be used, if it's known not to work */
function unusableVoiceError(): string {
	if (engine.value?.needsFirmware) {
		return `${engine.value.name} needs its firmware file first. Add it, or choose another voice engine.`;
	}
	const v = engine.value?.voices.find((v) => v.id == voiceId.value);
	return v?.working === false ?
		`${v.name} can't make audio on this computer. Choose another voice.` : "";
}

let engineRefreshTimer = 0;
let engineRefreshTries = 0;

function firstUsableVoice(voices:Engine["voices"]) {
	return voices.find((v) => v.working !== false);
}

/**
 * takes a new voice list, keeping the chosen engine and voice. SAPI 4 voices
 * are checked after the list has loaded, so this runs again as their results
 * come in: a voice that turns out not to work is marked, not hidden, and the
 * choice moves to a voice that does work
 */
function applyEngines(list:Engine[]) {
	engines.value = list;
	const chosenEngine = list.find((e) => e.id == engineId.value);
	if (chosenEngine) {
		if (!chosenEngine.voices.some((v) => v.id == voiceId.value)) {
			voiceId.value = firstUsableVoice(chosenEngine.voices)?.id ?? chosenEngine.voices[0]?.id ?? "";
		}
		const chosenVoice = chosenEngine.voices.find((v) => v.id == voiceId.value);
		if (chosenVoice?.working === false) {
			const usable = firstUsableVoice(chosenEngine.voices);
			if (usable && usable.id != chosenVoice.id) {
				voiceId.value = usable.id;
				announce(`${chosenVoice.name} can't make audio on this computer, so ${usable.name} is chosen instead.`);
			}
		}
	}
	scheduleEngineRefresh();
}

/** asks for the voice list again while SAPI 4 voices are still being checked */
function scheduleEngineRefresh() {
	if (engineRefreshTimer || engineRefreshTries >= 80) return;
	if (!engines.value.some((e) => (e.checking ?? 0) > 0)) return;
	const delay = 1000 + Math.min(engineRefreshTries, 5) * 500;
	engineRefreshTries++;
	engineRefreshTimer = window.setTimeout(async () => {
		engineRefreshTimer = 0;
		try {
			applyEngines(await getEngines(true));
		} catch (e) {
			scheduleEngineRefresh();
		}
	}, delay);
}

const sceneChars = computed(() => scene.value?.setup.characters ?? []);
// keep the step form's character valid as characters are added and removed
watch(() => sceneChars.value.map((c) => c.id).join(","), () => {
	const list = sceneChars.value;
	if (!list.some((c) => c.id == stepChar.value)) {
		stepChar.value = list[0]?.id ?? "";
	}
}, { immediate: true });

function stepCharInfo(): CharInfo | undefined {
	const c = sceneChars.value.find((c) => c.id == stepChar.value);
	return c ? charInfo[c.charId] : undefined;
}

/* ---------- actions without talking, and two characters together ---------- */

const actAction = ref("__keep");
const actExpression = ref("__keep");
const actSeconds = ref(2);
const actAfter = ref<"back" | "stays">("back");

const interTarget = ref("");
const interAction = ref("");
const interReaction = ref("");
const interEnd = ref<"stay" | "pos" | "prop">("stay");
const interPos = ref<PositionId>("far_right");
const interProp = ref("");
const interAfter = ref<"stays" | "back">("stays");
const interSeconds = ref(2);

/** a character's actions that aren't moving ones, sorted by category then name */
function stillActions(charId:string) {
	return (charInfo[charId]?.actions ?? []).filter((a) => !a.isMotion);
}
/** a character's other ways to move (fly, sneak...), besides walk and run */
function otherMotions(charId:string) {
	return (charInfo[charId]?.actions ?? []).filter((a) => a.isMotion && a.id != "walk" && a.id != "run");
}
const stepCharId = computed(() => sceneChars.value.find((c) => c.id == stepChar.value)?.charId ?? "");
const otherSceneChars = computed(() => sceneChars.value.filter((c) => c.id != stepChar.value));
const interTargetCharId = computed(() => sceneChars.value.find((c) => c.id == interTarget.value)?.charId ?? "");
/**
 * true when the character has no touching or fighting actions at all, like
 * comedy world characters: their theme lists punch, grab, blow kiss and so on,
 * but switched off, and the animations were never made
 */
const noContactActions = computed(() => {
	const list = stillActions(stepCharId.value);
	return list.length > 0 && !list.some((a) => /push|punch|kick|slap|hug|kiss|grab|hit|fight|shove/i.test(a.name + " " + a.category));
});

// keep the other character valid
watch(() => [stepChar.value, sceneChars.value.map((c) => c.id).join(",")], () => {
	if (!otherSceneChars.value.some((c) => c.id == interTarget.value)) {
		interTarget.value = otherSceneChars.value[0]?.id ?? "";
	}
}, { immediate: true });

/**
 * picks an action whose name matches, for sensible starting choices: from the
 * same category as `likeCategory` if possible (a fight punch gets a fight
 * reaction), then the victim actions, then any
 */
function suggestAction(charId:string, patterns:RegExp[], likeCategory = ""): string {
	const list = stillActions(charId);
	const rank = (cat:string) => cat && cat == likeCategory ? 0 : /victim/i.test(cat) ? 1 : 2;
	for (const re of patterns) {
		const found = list.filter((a) => re.test(a.name)).sort((a, b) => rank(a.category) - rank(b.category))[0];
		if (found) return found.id;
	}
	return "";
}
/** a character's other ways to move, grouped by category */
function motionGroups(charId:string): [string, { id:string, name:string }[]][] {
	const groups = new Map<string, { id:string, name:string }[]>();
	for (const a of otherMotions(charId)) {
		const g = a.category ? a.category.charAt(0).toUpperCase() + a.category.slice(1) : "Other";
		if (!groups.has(g)) groups.set(g, []);
		groups.get(g)!.push({ id: a.id, name: actionName(charId, a.id) });
	}
	return [...groups.entries()];
}
// suggest an action, then a matching reaction
watch(() => [stepCharId.value, stillActions(stepCharId.value).length] as const, ([id]) => {
	if (!id || stillActions(id).some((a) => a.id == interAction.value)) return;
	interAction.value = suggestAction(id, [/^push$/i, /push/i, /punch/i, /slap/i, /hug/i, /^point at$/i, /taunt/i]) || stillActions(id)[0]?.id || "";
}, { immediate: true });
watch(() => [interAction.value, interTargetCharId.value, stillActions(interTargetCharId.value).length], () => {
	const target = interTargetCharId.value;
	if (!target) return;
	const doing = actionName(stepCharId.value, interAction.value).toLowerCase();
	const patterns =
		/hug/.test(doing) ? [/hug/i] :
		/kiss/.test(doing) ? [/kiss/i] :
		/slap/.test(doing) ? [/slapped/i, /get hit/i] :
		/push|shove/.test(doing) ? [/lose balance/i, /get hit/i, /collapse/i, /ko/i] :
		// "get hit - punch" for a punch, "get hit - backflip kick" for that kick...
		/point|taunt|laugh at|make fun/.test(doing) ? [/fearful/i, /sad/i, /shocked/i, /cry/i] :
		/punch|kick|hit|combo/.test(doing) ? [
			new RegExp(`get hit.*${doing.replace(/\s*\d+$/, "").replace(/[^a-z ]/g, "").trim()}`, "i"),
			new RegExp(`get hit.*${(doing.match(/punch|kick|combo/) ?? ["hit"])[0]}`, "i"),
			/get hit/i, /ko/i, /collapse/i,
		] :
		[];
	const doerCategory = charInfo[stepCharId.value]?.actions.find((a) => a.id == interAction.value)?.category ?? "";
	interReaction.value = patterns.length ? suggestAction(target, patterns, doerCategory) : "";
}, { immediate: true });

/** where a character stands after the steps so far */
function charNow(s:EditScene, ref:string): Character | undefined {
	return stateBeforeStep(s, s.steps.length).find((c) => c.id == ref);
}

function addActStep(s:EditScene, c:Character) {
	if (actAction.value == "__keep" && actExpression.value == "__keep") {
		stepError.value = "Choose an action or an expression for them.";
		announce(stepError.value, true);
		return;
	}
	needSteps(s);
	const part:ActPart = { charRef: c.id, stays: actAfter.value == "stays" };
	if (actAction.value != "__keep") part.action = actAction.value;
	if (actExpression.value != "__keep") part.expression = actExpression.value == "__auto" ? null : actExpression.value;
	const step:ActStep = { kind: "act", who: [part], frames: Math.max(1, Math.round(actSeconds.value * FPS)) };
	s.steps.push(step);
	announce(`Step ${s.steps.length} added: ${describeStep(s, step)}`);
}

function addInteraction(s:EditScene, a:Character) {
	const bRef = interTarget.value;
	const aNow = charNow(s, a.id), bNow = charNow(s, bRef);
	if (!aNow || !bNow) {
		stepError.value = "Add a second character to this scene first.";
		announce(stepError.value, true);
		return;
	}
	if (!interAction.value) {
		stepError.value = `Choose what ${charName(a.charId)} does.`;
		announce(stepError.value, true);
		return;
	}
	let target:{ x:number, y:number } | undefined;
	if (interEnd.value == "pos") {
		target = { x: positionX(interPos.value), y: bNow.y };
	} else if (interEnd.value == "prop") {
		const p = s.setup.props.find((p) => p.id == interProp.value);
		if (!p) {
			stepError.value = "Choose the prop they end up in. Place one in the scene's props first.";
			announce(stepError.value, true);
			return;
		}
		target = { x: Number(p.x), y: bNow.y };
	}
	needSteps(s);
	const added:Step[] = [];
	// walk over first if they're not next to each other
	const gap = 80;
	let ax = aNow.x;
	if (Math.abs(aNow.x - bNow.x) > gap * 1.5) {
		ax = aNow.x < bNow.x ? bNow.x - gap : bNow.x + gap;
		const frames = Math.max(12, Math.round(Math.abs(ax - aNow.x) / 120 * FPS));
		added.push({ kind: "move", charRef: a.id, mode: "walk", toX: ax, toY: aNow.y, frames });
	}
	const aFace = bNow.x < ax ? 1 : -1;
	const parts:ActPart[] = [
		{ charRef: a.id, action: interAction.value, face: aFace, stays: false },
		{
			charRef: bRef,
			...(interReaction.value ? { action: interReaction.value } : {}),
			face: aFace == 1 ? -1 : 1,
			...(target ? { moveTo: target } : {}),
			stays: interAfter.value == "stays",
		},
	];
	added.push({ kind: "act", who: parts, frames: Math.max(1, Math.round(interSeconds.value * FPS)) });
	s.steps.push(...added);
	const first = s.steps.length - added.length + 1;
	announce(added.length > 1 ?
		`Steps ${first} and ${first + 1} added: ${added.map((st) => describeStep(s, st)).join(" Then ")}` :
		`Step ${first} added: ${describeStep(s, added[0])}`);
}

function describeStep(s:EditScene, step:Step): string {
	switch (step.kind) {
		case "speak": {
			const who = refName(s, step.line.charRef);
			const c = s.setup.characters.find((c) => c.id == step.line.charRef);
			const src = step.line.source ?? "tts";
			const text = step.line.text.trim();
			// recorded and uploaded lines may have no words written down
			const said = text ? `says: ${text}` :
				src == "mic" ? "says a recorded line" : `says the audio file ${soundName(step.line.file)}`;
			const extras:string[] = [];
			if (src == "tts") extras.push(voiceName(step.line.voice));
			else if (src == "mic" && text) extras.push("recorded with the microphone");
			else if (src == "file" && text) extras.push(`audio file ${soundName(step.line.file)}`);
			const vol = Number(step.line.vol);
			if (vol && vol != 1) extras.push(`volume ${Math.round(vol * 100)}%`);
			if (step.expression !== undefined && c) extras.push(`${facialName(c.charId, step.expression)} face`);
			if (step.action && c) extras.push(actionName(c.charId, step.action).toLowerCase());
			return `${who} ${said}${extras.length ? ` (${extras.join(", ")})` : ""}. ${seconds(step.line.frames)}.`;
		}
		case "move": {
			const verb = step.mode == "walk" ? "walks" : step.mode == "run" ? "runs" : "moves";
			const c = s.setup.characters.find((c) => c.id == step.charRef);
			const how = step.mode == "walk" || step.mode == "run" || step.mode == "keep" || !c ? "" :
				` (${actionName(c.charId, step.mode).toLowerCase()})`;
			return `${refName(s, step.charRef)} ${verb} to ${positionName(step.toX)}${how}. ${seconds(step.frames)}.`;
		}
		case "act": {
			const bits = step.who.map((w) => {
				const c = s.setup.characters.find((c) => c.id == w.charRef);
				const name = refName(s, w.charRef);
				const what:string[] = [];
				if (w.action && c) what.push(actionName(c.charId, w.action).toLowerCase());
				if (w.expression !== undefined && c) what.push(`${facialName(c.charId, w.expression)} face`);
				let text = what.length ? `${name}: ${what.join(", ")}` : `${name} reacts`;
				if (w.moveTo) {
					const prop = s.setup.props.find((p) => Math.abs(Number(p.x) - w.moveTo!.x) < 0.5);
					text += prop ? `, knocked into the ${propName(prop.file).toLowerCase()}` : `, knocked to ${positionName(w.moveTo.x)}`;
				}
				if (w.stays && (w.action || w.expression !== undefined)) text += ", and stays that way";
				return text;
			});
			return `${bits.join(". At the same time, ")}. ${seconds(step.frames)}.`;
		}
		case "pause":
			return `Pause. ${seconds(step.frames)}.`;
	}
}

/** turns a flash scene into a step scene when a step needs it */
function needSteps(s:EditScene) {
	if (!s.plain) return;
	const n = makeStepped(s);
	announce(n > 0 ?
		"This scene now uses steps. Its movement was turned into a step at the start." :
		"This scene now uses steps.");
}

let previewAudio:HTMLAudioElement | null = null;
function play(url:string) {
	previewAudio?.pause();
	previewAudio = new Audio(url);
	previewAudio.play().catch(() => announce("Couldn't play the sound", true));
}

async function listenToVoice() {
	if (stepBusy.value) return;
	const problem = unusableVoiceError();
	if (problem) {
		stepError.value = problem;
		announce(problem, true);
		return;
	}
	const text = lineText.value.trim() || "Hello! This is how I sound.";
	stepBusy.value = true;
	stepError.value = "";
	announce("Making a voice sample");
	try {
		const spoken = await makeSpeech(voiceId.value, text);
		play(spoken.url);
	} catch (e) {
		stepError.value = (e as Error).message;
		announce(stepError.value, true);
	} finally {
		stepBusy.value = false;
	}
}

async function addStep() {
	const s = scene.value;
	const m = em.value;
	if (!s || !m || stepBusy.value) return;
	if (editingStep.value != null) {
		await saveStepEdit();
		return;
	}
	stepError.value = "";
	if (newStepKind.value == "pause") {
		needSteps(s);
		s.steps.push({ kind: "pause", frames: Math.max(1, Math.round(pauseSeconds.value * FPS)) });
		announce(`Pause of ${seconds(Math.round(pauseSeconds.value * FPS))} added as step ${s.steps.length}`);
		return;
	}
	const c = sceneChars.value.find((c) => c.id == stepChar.value);
	if (!c) {
		announce("Add a character to this scene first", true);
		return;
	}
	if (newStepKind.value == "act") {
		addActStep(s, c);
		return;
	}
	if (newStepKind.value == "interact") {
		addInteraction(s, c);
		return;
	}
	if (newStepKind.value == "move") {
		needSteps(s);
		const start = stateBeforeStep(s, s.steps.length).find((x) => x.id == c.id);
		const toX = positionX(moveTo.value);
		if (start && Math.abs(start.x - toX) < 1) {
			announce(`${charName(c.charId)} is already at ${positionName(toX)}`, true);
			return;
		}
		s.steps.push({
			kind: "move",
			charRef: c.id,
			mode: moveMode.value,
			toX,
			toY: start?.y ?? c.y,
			frames: Math.max(1, Math.round(moveSeconds.value * FPS)),
		});
		announce(`Step ${s.steps.length} added: ${describeStep(s, s.steps[s.steps.length - 1])}`);
		return;
	}
	// a spoken line
	const src = lineSource.value;
	const text = lineText.value.trim();
	const problem = src == "tts" && !text ? "Type what the character says first." :
		src == "mic" && !recorded ? "Record the line first, with the Start recording button." :
		src == "file" && !voiceClip.value ? "Choose or upload an audio file first." : "";
	if (problem) {
		stepError.value = problem;
		announce(problem, true);
		return;
	}
	if (src == "tts") {
		const voiceProblem = unusableVoiceError();
		if (voiceProblem) {
			stepError.value = voiceProblem;
			announce(voiceProblem, true);
			return;
		}
	}
	stepBusy.value = true;
	announce(src == "tts" ? "Making the voice recording" : src == "mic" ? "Saving the recording" : "Adding the line");
	try {
		let spoken:{ file:string, durationMs:number };
		if (src == "tts") {
			spoken = await makeSpeech(voiceId.value, text);
		} else if (src == "mic") {
			const file = new File([recorded!.blob], "recording.wav", { type: "audio/wav" });
			const saved = await uploadSound(file, text ? text.slice(0, 60) : `${charName(c.charId)} recording`, "voiceover");
			soundCatalog.value = [...soundCatalog.value, saved];
			spoken = { file: saved.file, durationMs: saved.durationMs || recordedMs.value };
		} else {
			const clip = catalogSound(voiceClip.value);
			spoken = { file: voiceClip.value, durationMs: clip?.durationMs ?? 0 };
		}
		if (!spoken.durationMs) {
			throw new Error("The length of that audio couldn't be worked out. Try uploading it again, or as an MP3 or WAV file.");
		}
		// plain lines can stay in a flash scene; per-line options need steps
		const hasOptions = lineExpression.value != "__keep" || lineAction.value != "__keep";
		if (hasOptions) {
			needSteps(s);
		}
		const step:Step = {
			kind: "speak",
			line: {
				id: m.ids.make("SOUND"),
				charRef: c.id,
				text,
				voice: src == "tts" ? voiceId.value : "",
				...(src == "tts" ? {} : { source: src }),
				file: spoken.file,
				frames: msToFrames(spoken.durationMs),
				vol: String(lineVolume.value),
				track: "0",
			},
		};
		if (lineExpression.value != "__keep") {
			step.expression = lineExpression.value == "__auto" ? null : lineExpression.value;
		}
		if (lineAction.value != "__keep") {
			step.action = lineAction.value;
		}
		s.steps.push(step);
		lineText.value = "";
		if (src == "mic" && recorded) {
			// the next line needs its own recording
			URL.revokeObjectURL(recorded.url);
			recorded = null;
			recordedMs.value = 0;
		}
		announce(`Step ${s.steps.length} added: ${describeStep(s, step)}`);
	} catch (e) {
		stepError.value = (e as Error).message;
		announce(stepError.value, true);
	} finally {
		stepBusy.value = false;
	}
}

function moveStep(i:number, dir:-1 | 1) {
	const s = scene.value;
	if (!s) return;
	const j = i + dir;
	if (j < 0 || j >= s.steps.length) {
		announce(dir < 0 ? "Already the first step" : "Already the last step");
		return;
	}
	[s.steps[i], s.steps[j]] = [s.steps[j], s.steps[i]];
	if (editingStep.value == i) editingStep.value = j;
	else if (editingStep.value == j) editingStep.value = i;
	announce(`Step moved to position ${j + 1}`);
}
function deleteStep(i:number) {
	const s = scene.value;
	if (!s) return;
	if (editingStep.value == i) resetStepForm();
	else if (editingStep.value != null && editingStep.value > i) editingStep.value--;
	s.steps.splice(i, 1);
	announce(`Step ${i + 1} deleted`);
}

/* ---------- changing a step ---------- */

function partCharId(ref:string): string {
	return sceneChars.value.find((c) => c.id == ref)?.charId ?? "";
}

/** closes the change form without saving */
function resetStepForm() {
	editingStep.value = null;
	actPartDrafts.value = [];
	stepError.value = "";
	// the form goes back to adding a step, so don't leave the changed line in it
	lineText.value = "";
	editVoice.value = "";
	// a recording or audio file made for the step being changed isn't needed
	// by the add form; it's uploaded when the change is saved
	if (recorded) {
		URL.revokeObjectURL(recorded.url);
		recorded = null;
	}
	recordedMs.value = 0;
	voiceClip.value = "";
}

/** fills the add-step form with an existing step's settings */
function editStep(i:number) {
	const s = scene.value;
	if (!s || stepBusy.value) return;
	const st = s.steps[i];
	if (!st) return;
	resetStepForm();
	editingStep.value = i;
	newStepKind.value = st.kind;
	if (st.kind == "speak") {
		stepChar.value = sceneChars.value.some((c) => c.id == st.line.charRef) ?
			st.line.charRef : sceneChars.value[0]?.id ?? "";
		lineSource.value = st.line.source ?? "tts";
		voiceClip.value = lineSource.value == "file" ? st.line.file : "";
		lineText.value = st.line.text;
		lineVolume.value = nearestVolume(st.line.vol);
		lineExpression.value = st.expression === undefined ? "__keep" : st.expression === null ? "__auto" : st.expression;
		lineAction.value = st.action ?? "__keep";
		if (st.line.voice && lineSource.value == "tts") {
			const owner = engines.value.find((e) => e.voices.some((v) => v.id == st.line.voice));
			if (owner) {
				engineId.value = owner.id;
				voiceId.value = st.line.voice;
			}
		}
		// if the old voice isn't installed any more the form keeps its current
		// choice; remembering it means an untouched voice isn't replaced on save
		editVoice.value = voiceId.value;
	} else if (st.kind == "move") {
		stepChar.value = sceneChars.value.some((c) => c.id == st.charRef) ?
			st.charRef : sceneChars.value[0]?.id ?? "";
		moveMode.value = st.mode;
		moveTo.value = nearestPosition(st.toX);
		moveSeconds.value = Math.round(st.frames / FPS * 10) / 10;
	} else if (st.kind == "pause") {
		pauseSeconds.value = Math.round(st.frames / FPS * 10) / 10;
	} else {
		actPartDrafts.value = st.who.map((part) => {
			// an interaction's target may have been knocked to a position or a prop
			const prop = part.moveTo ? s.setup.props.find((p) => Math.abs(Number(p.x) - part.moveTo!.x) < 0.5) : undefined;
			return {
				charRef: part.charRef,
				action: part.action ?? "__keep",
				expression: part.expression === undefined ? "__keep" : part.expression === null ? "__auto" : part.expression,
				stays: part.stays,
				end: part.moveTo ? (prop ? "prop" : "pos") : "stay",
				endPos: nearestPosition(part.moveTo?.x ?? 0),
				endProp: prop?.id ?? "",
			};
		});
		actSeconds.value = Math.round(st.frames / FPS * 10) / 10;
	}
	announce(`Changing step ${i + 1}: ${describeStep(s, st)} Change the settings below, then press Save changes.`);
	nextTick(() => {
		stepFormEl.value?.focus();
	});
}

/** leaves the change form and puts the form back to adding a step */
function cancelStepEdit() {
	if (editingStep.value == null) return;
	resetStepForm();
	lineText.value = "";
	announce("Stopped changing the step");
	nextTick(() => document.getElementById("step_form")?.focus());
}

/** puts a changed step back in the list, where the old one was */
function finishStepEdit(s:EditScene, old:Step, step:Step) {
	const at = s.steps.indexOf(old);
	if (at == -1) {
		resetStepForm();
		announce("That step isn't there any more", true);
		return;
	}
	s.steps.splice(at, 1, step);
	resetStepForm();
	announce(`Step ${at + 1} changed: ${describeStep(s, step)}`);
	nextTick(() => document.getElementById(`step_item_${at}`)?.focus());
}

/** saves a spoken line that was loaded with the Change button */
async function saveSpeakEdit(s:EditScene, old:SpeakStep) {
	const c = sceneChars.value.find((x) => x.id == stepChar.value);
	if (!c) {
		announce("Choose the character who says the line", true);
		return;
	}
	const src = lineSource.value;
	const text = lineText.value.trim();
	if (src == "tts" && !text) {
		stepError.value = "Type what the character says first.";
		announce(stepError.value, true);
		return;
	}
	if (src == "tts") {
		const problem = unusableVoiceError();
		if (problem) {
			stepError.value = problem;
			announce(problem, true);
			return;
		}
	}
	stepBusy.value = true;
	stepError.value = "";
	announce("Saving the changed line");
	try {
		let file = old.line.file;
		let frames = old.line.frames;
		const voiceChanged = voiceId.value != editVoice.value;
		// keep a voice that isn't installed any more when the line itself (and
		// the chosen voice) wasn't changed; otherwise use the chosen voice
		const lineVoice = src != "tts" ? "" :
			!voiceChanged && text == old.line.text && old.line.voice ? old.line.voice : voiceId.value;
		// only make a new recording when the words or the voice changed; a
		// change of volume, expression or action keeps the recording
		if (src == "tts" && ((old.line.source ?? "tts") != "tts" || text != old.line.text || voiceChanged)) {
			const spoken = await makeSpeech(voiceId.value, text);
			file = spoken.file;
			frames = msToFrames(spoken.durationMs);
		} else if (src == "mic" && recorded) {
			// a new recording replaces the old one
			const recording = new File([recorded.blob], "recording.wav", { type: "audio/wav" });
			const saved = await uploadSound(recording, text ? text.slice(0, 60) : `${charName(c.charId)} recording`, "voiceover");
			soundCatalog.value = [...soundCatalog.value, saved];
			const ms = saved.durationMs || recordedMs.value;
			if (!ms) throw new Error("The length of that recording couldn't be worked out. Record it again.");
			file = saved.file;
			frames = msToFrames(ms);
		} else if (src == "file" && voiceClip.value && voiceClip.value != old.line.file) {
			// a newly chosen audio file replaces the old one
			const clip = catalogSound(voiceClip.value);
			if (!clip?.durationMs) throw new Error("The length of that audio couldn't be worked out. Try uploading it again, or as an MP3 or WAV file.");
			file = voiceClip.value;
			frames = msToFrames(clip.durationMs);
		}
		const line = {
			id: old.line.id,
			charRef: c.id,
			text,
			voice: lineVoice,
			...(src == "tts" ? {} : { source: src }),
			file,
			frames,
			vol: String(lineVolume.value),
			track: old.line.track,
		};
		const step:SpeakStep = { kind: "speak", line };
		if (lineExpression.value != "__keep") step.expression = lineExpression.value == "__auto" ? null : lineExpression.value;
		if (lineAction.value != "__keep") step.action = lineAction.value;
		// per-line options need a scene made of steps
		if (lineExpression.value != "__keep" || lineAction.value != "__keep") needSteps(s);
		finishStepEdit(s, old, step);
	} catch (e) {
		stepError.value = (e as Error).message;
		announce(stepError.value, true);
	} finally {
		stepBusy.value = false;
	}
}

/** saves the step that's being changed */
async function saveStepEdit() {
	const s = scene.value;
	const m = em.value;
	const i = editingStep.value;
	if (!s || !m || i == null) return;
	const old = s.steps[i];
	if (!old) {
		resetStepForm();
		announce("That step isn't there any more", true);
		return;
	}
	stepError.value = "";
	if (old.kind == "speak") {
		await saveSpeakEdit(s, old);
		return;
	}
	if (old.kind == "move") {
		const c = sceneChars.value.find((x) => x.id == stepChar.value);
		if (!c) {
			announce("Choose the character who moves", true);
			return;
		}
		needSteps(s);
		const start = stateBeforeStep(s, s.steps.indexOf(old)).find((x) => x.id == c.id);
		const step:MoveStep = {
			kind: "move",
			charRef: c.id,
			mode: moveMode.value,
			toX: positionX(moveTo.value),
			toY: start?.y ?? c.y,
			frames: Math.max(1, Math.round(moveSeconds.value * FPS)),
		};
		finishStepEdit(s, old, step);
		return;
	}
	if (old.kind == "pause") {
		const step:PauseStep = { kind: "pause", frames: Math.max(1, Math.round(pauseSeconds.value * FPS)) };
		finishStepEdit(s, old, step);
		return;
	}
	// an action, or two characters interacting
	if (!actPartDrafts.value.length) {
		announce("That step has no characters to change", true);
		return;
	}
	const before = stateBeforeStep(s, s.steps.indexOf(old));
	for (const draft of actPartDrafts.value) {
		if (draft.end == "prop" && !s.setup.props.some((p) => p.id == draft.endProp)) {
			announce("Choose the prop they end up in.", true);
			return;
		}
	}
	const step:ActStep = {
		kind: "act",
		who: actPartDrafts.value.map((draft, pi) => {
			const oldPart = old.who[pi];
			const part:ActPart = { charRef: draft.charRef, stays: draft.stays };
			if (draft.action != "__keep") part.action = draft.action;
			if (draft.expression != "__keep") part.expression = draft.expression == "__auto" ? null : draft.expression;
			// the way they face is kept as it was
			if (oldPart?.face) part.face = oldPart.face;
			if (draft.end == "pos" || draft.end == "prop") {
				let x = positionX(draft.endPos);
				if (draft.end == "prop") {
					const prop = s.setup.props.find((p) => p.id == draft.endProp);
					if (prop) x = Number(prop.x);
				}
				const start = before.find((c) => c.id == draft.charRef);
				part.moveTo = { x, y: oldPart?.moveTo?.y ?? start?.y ?? 0 };
			}
			return part;
		}),
		frames: Math.max(1, Math.round(actSeconds.value * FPS)),
	};
	finishStepEdit(s, old, step);
}

/** the form's save button: change the step being changed, or add a new one */
async function submitStep() {
	if (stepBusy.value) return;
	if (editingStep.value != null) await saveStepEdit();
	else await addStep();
}

// a different scene has its own steps
watch(selectedScene, () => resetStepForm());

function playStep(step:Step) {
	if (step.kind == "speak") {
		play(soundUrl(step.line.file));
		// play it at roughly the volume it will have (browsers can't go above 100%)
		if (previewAudio) previewAudio.volume = Math.min(1, Number(step.line.vol) || 1);
	}
}

/** the nearest volume choice to a stored value */
function nearestVolume(v:string | number): number {
	const n = Number(v) || 1;
	return VOLUMES.reduce((best, x) => Math.abs(x - n) < Math.abs(best - n) ? x : best, 1);
}
function setLineVolume(step:Step, value:string) {
	if (step.kind != "speak") return;
	step.line.vol = String(Number(value));
	announce(`Volume ${Math.round(Number(value) * 100)}%`);
}

/* ---------- props ---------- */

const PROP_HEIGHTS = [
	{ id: "high", name: "Higher up", y: 140 },
	{ id: "middle", name: "Middle", y: DEFAULT_CHAR_Y },
	{ id: "low", name: "Lower down", y: 280 },
];
const PROP_SIZES = [0.5, 0.75, 1, 1.5, 2];
const propSearch = ref("");
const newPropFile = ref("");
const propUploadName = ref("");
const propUploadKind = ref<"placeable" | "holdable" | "wearable">("placeable");
const propUploadBusy = ref(false);
const propUploadInput = ref<HTMLInputElement | null>(null);

function catalogProp(file:string): ThemeProp | undefined {
	return catalog.value?.props.find((p) => p.file == file);
}
function propName(file:string): string {
	const found = catalogProp(file);
	if (found) return found.name;
	const id = file.split(".").slice(1, -1).join(" ").replace(/^cc_/, "").replace(/_/g, " ");
	return id ? id.charAt(0).toUpperCase() + id.slice(1) : "Prop";
}
const placeableProps = computed(() => {
	const words = propSearch.value.toLowerCase().split(/\s+/).filter(Boolean);
	return (catalog.value?.props ?? [])
		.filter((p) => p.placeable && words.every((w) => p.name.toLowerCase().includes(w)));
});
const holdableProps = computed(() => (catalog.value?.props ?? []).filter((p) => p.holdable));
const wearableProps = computed(() => (catalog.value?.props ?? []).filter((p) => p.wearable));
let propSearchTimer:number | undefined;
let quietPropSearch = false;
watch(propSearch, () => {
	if (!placeableProps.value.some((p) => p.file == newPropFile.value)) {
		newPropFile.value = placeableProps.value[0]?.file ?? "";
	}
	window.clearTimeout(propSearchTimer);
	if (quietPropSearch) {
		quietPropSearch = false;
		return;
	}
	propSearchTimer = window.setTimeout(() => {
		const n = placeableProps.value.length;
		announce(n == 0 ? "No props match" : `${n} ${n == 1 ? "prop" : "props"}`);
	}, 600);
});

function propHeight(y:number): string {
	return PROP_HEIGHTS.reduce((best, h) => Math.abs(h.y - y) < Math.abs(best.y - y) ? h : best).id;
}

function addProp() {
	const s = scene.value;
	const m = em.value;
	if (!s || !m || !newPropFile.value) {
		announce("Choose a prop first", true);
		return;
	}
	const p:PlacedProp = {
		id: m.ids.make("PROP"),
		index: 1,
		file: newPropFile.value,
		x: String(positionX("center")),
		y: String(DEFAULT_CHAR_Y),
		xscale: "1",
		yscale: "1",
		face: "1",
		rotation: "0",
		layer: "front",
	};
	s.setup.props.push(p);
	announce(`${propName(p.file)} added at center, in front of the characters`);
}
function removeProp(p:PlacedProp) {
	const s = scene.value;
	if (!s) return;
	s.setup.props = s.setup.props.filter((x) => x !== p);
	announce(`${propName(p.file)} removed`);
	nextTick(() => document.getElementById("props_heading")?.focus());
}
function setPropSize(p:PlacedProp, v:string) {
	p.xscale = v;
	p.yscale = v;
}

function setHeld(c:Character, file:string) {
	c.held = file ? { id: null, file } : null;
	announce(file ? `${charName(c.charId)} is holding ${propName(file)}` : `${charName(c.charId)} isn't holding anything`);
}
function setWorn(c:Character, file:string) {
	c.worn = file ? { id: null, file } : null;
	announce(file ? `${charName(c.charId)} is wearing ${propName(file)}` : `${charName(c.charId)} isn't wearing anything on their head`);
}

async function uploadPropFile() {
	const file = propUploadInput.value?.files?.[0];
	if (!file || !catalog.value) {
		announce("Choose a picture file first", true);
		return;
	}
	propUploadBusy.value = true;
	announce(`Uploading ${file.name}`);
	try {
		const name = propUploadName.value.trim() || file.name.replace(/\.\w+$/, "");
		const p = await uploadProp(file, name, propUploadKind.value);
		catalog.value.props = [...catalog.value.props, p].sort((a, b) => a.name.localeCompare(b.name));
		propUploadName.value = "";
		if (propUploadInput.value) propUploadInput.value.value = "";
		announce(propUploadKind.value == "placeable" ?
			`${p.name} uploaded. It's in the prop list.` :
			`${p.name} uploaded. Characters can now ${propUploadKind.value == "holdable" ? "hold" : "wear"} it.`);
		if (propUploadKind.value == "placeable") {
			// clearing the search shouldn't talk over the upload message
			quietPropSearch = propSearch.value != "";
			propSearch.value = "";
			await nextTick();
			newPropFile.value = p.file;
		}
	} catch (e) {
		announce((e as Error).message, true);
	} finally {
		propUploadBusy.value = false;
	}
}

/* ---------- music and sound effects ---------- */

const soundCatalog = ref<CatalogSound[]>([]);
const soundKind = ref<"music" | "effect" | "mine">("music");
const soundSearch = ref("");
const soundFile = ref("");
const soundScene = ref(0);
const soundOffset = ref(0);
const soundLengthMode = ref<"whole" | "untilEnd" | "seconds">("whole");
const soundUntilScene = ref(0);
const soundSeconds = ref(5);
const soundVolume = ref(1);
const soundFadeIn = ref(0);
const soundFadeOut = ref(0);
/** id of the sound being changed, or null when adding a new one */
const editingSoundId = ref<string | null>(null);
const uploadName = ref("");
const uploadKind = ref<"bgmusic" | "soundeffect" | "voiceover">("bgmusic");
const uploadBusy = ref(false);
const uploadInput = ref<HTMLInputElement | null>(null);
const VOLUMES = [0.1, 0.25, 0.5, 0.75, 1, 2, 4, 8];

async function loadSoundCatalog() {
	if (!catalog.value) return;
	try {
		soundCatalog.value = await getSounds(catalog.value.id);
	} catch (e) {
		announce("Couldn't load the list of music and sound effects", true);
	}
}

function catalogSound(file:string): CatalogSound | undefined {
	return soundCatalog.value.find((s) => s.file == file);
}
function soundName(file:string): string {
	const found = catalogSound(file);
	if (found) return found.name;
	const id = file.split(".").slice(1, -1).join(" ").replace(/_/g, " ");
	return id || "Sound";
}
function lengthText(ms:number): string {
	return seconds(Math.round(ms / 1000 * FPS));
}

/** sounds offered in the picker: by kind and search words (name or tags) */
const pickerSounds = computed(() => {
	const words = soundSearch.value.toLowerCase().split(/\s+/).filter(Boolean);
	return soundCatalog.value.filter((s) => {
		if (soundKind.value == "mine") {
			if (s.source != "Your sounds") return false;
		} else if (s.source == "Your sounds" || s.kind != soundKind.value) {
			return false;
		}
		const hay = (s.name + " " + s.tags.join(" ")).toLowerCase();
		return words.every((w) => hay.includes(w));
	}).sort((a, b) => a.name.localeCompare(b.name));
});
const pickerGroups = computed(() => {
	const groups = new Map<string, CatalogSound[]>();
	for (const s of pickerSounds.value) {
		if (!groups.has(s.source)) groups.set(s.source, []);
		groups.get(s.source)!.push(s);
	}
	return [...groups.entries()];
});
// keep the chosen sound valid as the list is filtered, and say how many match
let searchTimer:number | undefined;
/** set when the list changes because of something the editor did (an upload, "change") */
let quietPicker = false;
watch([soundKind, soundSearch], () => {
	if (!pickerSounds.value.some((s) => s.file == soundFile.value)) {
		soundFile.value = pickerSounds.value[0]?.file ?? "";
	}
	window.clearTimeout(searchTimer);
	if (quietPicker) {
		quietPicker = false;
		return;
	}
	searchTimer = window.setTimeout(() => {
		const n = pickerSounds.value.length;
		announce(n == 0 ? "No sounds match" : `${n} ${n == 1 ? "sound" : "sounds"}`);
	}, 600);
});
watch(soundCatalog, () => {
	if (!soundFile.value) soundFile.value = pickerSounds.value[0]?.file ?? "";
});

/**
 * plays a sound so it can be heard before choosing it
 * @param vol volume it will have in the video (previews can't go above 100%)
 */
function listenToSound(file:string, vol = 1) {
	if (!file) {
		announce("Choose a sound first", true);
		return;
	}
	const s = catalogSound(file);
	if (s && !s.canPreview) {
		announce("This sound can't be previewed here, but it will play in the video", true);
		return;
	}
	play(previewUrl(file));
	if (previewAudio) previewAudio.volume = Math.max(0, Math.min(1, vol));
	announce(`Playing ${soundName(file)}${vol > 1 ? ", at full volume, the video will play it louder" : ""}`);
}
function stopListening() {
	previewAudio?.pause();
	announce("Stopped");
}

/** describes a sound for the list and for "describe video" */
function describeSound(s:EditSound): string {
	const m = em.value!;
	const times = sceneTimes(m.scenes);
	const kind = catalogSound(s.file)?.kind;
	const label = kind == "effect" ? "Sound effect" : kind == "voiceover" ? "Voice-over" : "Music";
	const startIndex = times.findIndex((t) => t.guid == s.startScene);
	if (startIndex == -1) {
		return `${label}: ${soundName(s.file)}. Its scene was deleted, so it won't play.`;
	}
	const parts = [`${label}: ${soundName(s.file)}.`];
	parts.push(s.offset > 0 ?
		`Starts ${seconds(s.offset)} into scene ${startIndex + 1}` :
		`Starts at the beginning of scene ${startIndex + 1}`);
	if (s.length.kind == "untilSceneEnd") {
		const endScene = s.length.scene;
		const endIndex = times.findIndex((t) => t.guid == endScene);
		parts.push(`and plays until the end of scene ${endIndex + 1}.`);
	} else {
		parts.push(`and plays for ${seconds(s.length.frames)}.`);
	}
	parts.push(`Volume ${Math.round(s.vol * 100)}%.`);
	if (s.fadeIn > 0 || s.fadeOut > 0) {
		const f:string[] = [];
		if (s.fadeIn > 0) f.push(`fades in over ${seconds(s.fadeIn)}`);
		if (s.fadeOut > 0) f.push(`fades out over ${seconds(s.fadeOut)}`);
		parts.push(f.join(" and ").replace(/^./, (c) => c.toUpperCase()) + ".");
	}
	const f = soundFrames(s, times);
	const total = times.length ? times[times.length - 1].end : 0;
	if (f && f.stop > total + 1) {
		parts.push("The video ends before it finishes.");
	}
	return parts.join(" ");
}

function resetSoundForm() {
	editingSoundId.value = null;
	soundOffset.value = 0;
	soundLengthMode.value = "whole";
	soundVolume.value = 1;
	soundFadeIn.value = 0;
	soundFadeOut.value = 0;
	soundScene.value = selectedScene.value;
	soundUntilScene.value = selectedScene.value;
}

/** fills the form with a sound's settings so they can be changed */
function editSound(s:EditSound) {
	const m = em.value!;
	const sceneIndex = m.scenes.findIndex((x) => x.setup.guid == s.startScene);
	editingSoundId.value = s.id;
	const cat = catalogSound(s.file);
	quietPicker = true;
	window.setTimeout(() => { quietPicker = false; }, 0);
	soundKind.value = cat?.source == "Your sounds" ? "mine" : cat?.kind == "effect" ? "effect" : "music";
	soundSearch.value = "";
	nextTick(() => { soundFile.value = s.file; });
	soundScene.value = Math.max(0, sceneIndex);
	soundOffset.value = Math.round(s.offset / FPS * 10) / 10;
	if (s.length.kind == "untilSceneEnd") {
		const endScene = s.length.scene;
		soundLengthMode.value = "untilEnd";
		soundUntilScene.value = Math.max(0, m.scenes.findIndex((x) => x.setup.guid == endScene));
	} else {
		const whole = cat ? msToFrames(cat.durationMs) : -1;
		soundLengthMode.value = Math.abs(s.length.frames - whole) <= 1 ? "whole" : "seconds";
		soundSeconds.value = Math.round(s.length.frames / FPS * 10) / 10;
	}
	soundVolume.value = VOLUMES.reduce((best, v) => Math.abs(v - s.vol) < Math.abs(best - s.vol) ? v : best, 1);
	soundFadeIn.value = Math.round(s.fadeIn / FPS * 10) / 10;
	soundFadeOut.value = Math.round(s.fadeOut / FPS * 10) / 10;
	announce(`Editing ${soundName(s.file)}. Change the settings below, then press Save changes.`);
	nextTick(() => document.getElementById("sound_kind")?.focus());
}

function saveSound() {
	const m = em.value;
	if (!m) return;
	const cat = catalogSound(soundFile.value);
	if (!soundFile.value || !cat) {
		announce("Choose a sound first", true);
		return;
	}
	const startScene = m.scenes[soundScene.value];
	if (!startScene) return;
	let length:EditSound["length"];
	if (soundLengthMode.value == "untilEnd") {
		if (soundUntilScene.value < soundScene.value) {
			announce("The sound has to end in the same scene or a later one", true);
			return;
		}
		length = { kind: "untilSceneEnd", scene: m.scenes[soundUntilScene.value].setup.guid };
	} else if (soundLengthMode.value == "seconds") {
		length = { kind: "frames", frames: Math.max(1, Math.round(soundSeconds.value * FPS)) };
	} else {
		length = { kind: "frames", frames: msToFrames(cat.durationMs) };
	}
	const data:Omit<EditSound, "id"> = {
		file: soundFile.value,
		startScene: startScene.setup.guid,
		offset: Math.max(0, Math.round(soundOffset.value * FPS)),
		length,
		vol: soundVolume.value,
		fadeIn: Math.max(0, Math.round(soundFadeIn.value * FPS)),
		fadeOut: Math.max(0, Math.round(soundFadeOut.value * FPS)),
		fadeInVol: "0",
		fadeOutVol: "0",
	};
	if (editingSoundId.value) {
		const s = m.sounds.find((x) => x.id == editingSoundId.value);
		if (s) Object.assign(s, data);
		announce(`Changes saved: ${s ? describeSound(s) : ""}`);
	} else {
		const s:EditSound = { id: m.ids.make("SOUND"), ...data };
		m.sounds.push(s);
		announce(`Added. ${describeSound(s)}`);
	}
	resetSoundForm();
}

function deleteSound(s:EditSound) {
	const m = em.value;
	if (!m) return;
	m.sounds = m.sounds.filter((x) => x !== s);
	if (editingSoundId.value == s.id) resetSoundForm();
	announce(`${soundName(s.file)} removed`);
	nextTick(() => document.getElementById("sec_sounds")?.focus());
}

async function uploadSoundFile() {
	const file = uploadInput.value?.files?.[0];
	if (!file) {
		announce("Choose a sound file first", true);
		return;
	}
	uploadBusy.value = true;
	announce(`Uploading ${file.name}`);
	try {
		const name = uploadName.value.trim() || file.name.replace(/\.\w+$/, "");
		const s = await uploadSound(file, name, uploadKind.value);
		soundCatalog.value = [...soundCatalog.value, s];
		uploadName.value = "";
		if (uploadInput.value) uploadInput.value.value = "";
		quietPicker = true;
		window.setTimeout(() => { quietPicker = false; }, 0);
		soundKind.value = "mine";
		soundSearch.value = "";
		await nextTick();
		soundFile.value = s.file;
		announce(`${s.name} uploaded, ${lengthText(s.durationMs)}. It's chosen in the sound list above.`);
	} catch (e) {
		announce((e as Error).message, true);
	} finally {
		uploadBusy.value = false;
	}
}

/* ---------- describing ---------- */

function describeScene(s:EditScene, i:number): string {
	const out:string[] = [];
	out.push(`Scene ${i + 1}. ${backgroundName(s)}. Lasts ${seconds(editSceneFrames(s))}.`);
	if (s.setup.characters.length == 0) {
		out.push("No characters.");
	}
	for (const c of s.setup.characters) {
		const bits = [
			`${charName(c.charId)} starts at ${positionName(c.x)}`,
			`facing ${c.face == 1 ? "left" : "right"}`,
			actionName(c.charId, c.action).toLowerCase(),
		];
		if (c.expression) bits.push(`${facialName(c.charId, c.expression)} face`);
		if (c.held) bits.push(`holding ${propName(c.held.file)}`);
		if (c.worn) bits.push(`wearing ${propName(c.worn.file)}`);
		if (c.motion) {
			bits.push(`and ${c.motion.mode == "run" ? "runs" : c.motion.mode == "walk" ? "walks" : "moves"} to ${positionName(c.motion.toX)}`);
		}
		out.push(bits.join(", ") + ".");
	}
	for (const p of s.setup.props) {
		out.push(`Prop: ${propName(p.file)} at ${positionName(Number(p.x))}, ${p.layer == "back" ? "behind" : "in front of"} the characters.`);
	}
	if (s.steps.length > 0) {
		out.push("Then:");
		s.steps.forEach((st, n) => out.push(`${n + 1}. ${describeStep(s, st)}`));
	}
	const kept = s.setup.extraXml.length;
	if (kept > 0) {
		out.push(`Also has ${kept} ${kept == 1 ? "thing" : "things"} from the Flash editor that can't be edited here yet, kept as they are.`);
	}
	return out.join("\n");
}

function describeCurrent() {
	if (!scene.value) return;
	description.value = describeScene(scene.value, selectedScene.value);
	announce(description.value.replace(/\n/g, " "));
}

function describeVideo() {
	const m = em.value;
	if (!m) return;
	const total = m.scenes.reduce((sum, s) => sum + editSceneFrames(s), 0);
	const text = `${m.movie.title || "Untitled video"}. ${m.scenes.length} ${m.scenes.length == 1 ? "scene" : "scenes"}, ${seconds(total)} long.\n` +
		m.scenes.map((s, i) => describeScene(s, i)).join("\n\n") +
		(m.sounds.length ? "\n\nMusic and sound effects:\n" + m.sounds.map((s) => describeSound(s)).join("\n") : "");
	description.value = text;
	announce(text.replace(/\n/g, " "));
}

/* ---------- saving ---------- */

function thumbnail(): string {
	const canvas = document.createElement("canvas");
	canvas.width = 640;
	canvas.height = 360;
	const ctx = canvas.getContext("2d")!;
	ctx.fillStyle = "#2b2840";
	ctx.fillRect(0, 0, 640, 360);
	ctx.fillStyle = "#ffffff";
	ctx.font = "bold 36px Arial";
	ctx.textAlign = "center";
	ctx.fillText((em.value?.movie.title || "Untitled video").slice(0, 32), 320, 170);
	ctx.font = "22px Arial";
	ctx.fillStyle = "#c9c6d8";
	ctx.fillText(backgroundName(em.value!.scenes[0]), 320, 215);
	return canvas.toDataURL("image/png").split(",")[1];
}

async function save(): Promise<boolean> {
	const m = em.value;
	if (!m || saving.value) return false;
	if (!m.movie.title.trim()) {
		announce("Give the video a title first", true);
		document.getElementById("video_title")?.focus();
		return false;
	}
	saving.value = true;
	announce("Saving");
	try {
		const xml = buildXml(m);
		const id = await saveMovieXml(xml, thumbnail(), movieId.value);
		// the id is kept here rather than in the address, so saving never moves focus
		movieId.value = id;
		dirty.value = false;
		announce("Saved");
		return true;
	} catch (e) {
		announce(`Not saved: ${(e as Error).message}`, true);
		return false;
	} finally {
		saving.value = false;
		// saving can fill in ids; that's not a change the user made
		await nextTick();
		dirty.value = false;
	}
}

async function saveAndPreview() {
	if (dirty.value || !movieId.value) {
		const ok = await save();
		if (!ok) return;
	}
	announce("Opening the video player. The player is Flash, so it plays sound but can't be read.");
	openPlayerWindow(movieId.value!);
}

/** saves if needed, then makes an mp4 of the video */
async function exportVideo() {
	if (dirty.value || !movieId.value) {
		const ok = await save();
		if (!ok) return;
	}
	showExport.value = true;
}

function exitEditor() {
	if (dirty.value && !confirm("Leave the accessible editor? Changes you haven't saved will be lost.")) return;
	router.push("/movies");
}

function keydown(e:KeyboardEvent) {
	if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() == "s") {
		e.preventDefault();
		save();
	}
}

watch(em, () => {
	if (!loading.value) dirty.value = true;
}, { deep: true });

onMounted(async () => {
	document.addEventListener("keydown", keydown);
	try {
		engines.value = await getEngines();
		scheduleEngineRefresh();
	} catch (e) {
		announce("Couldn't load the list of voices", true);
	}
	const id = route.params.movieId as string | undefined;
	if (id) {
		await loadExisting(id);
	} else if (route.query.themeId) {
		await startNew(String(route.query.themeId));
	} else {
		loading.value = false;
		showThemeSelector.value = true;
	}
});
onUnmounted(() => {
	document.removeEventListener("keydown", keydown);
	previewAudio?.pause();
	window.clearTimeout(engineRefreshTimer);
});
</script>

<template>
	<div class="a11y_editor">
		<ThemeSelector
			v-if="showThemeSelector"
			heading-for="Create a video in the accessible editor"
			@theme-clicked="(t) => startNew(t.id)"/>

		<div class="editor_top" role="toolbar" aria-label="Video">
			<h1 tabindex="-1">{{ em ? `Accessible video editor: ${em.movie.title || "Untitled video"}` : "Accessible video editor" }}</h1>
			<template v-if="em">
				<Button primary :disabled="saving" @click="save">Save</Button>
				<Button @click="saveAndPreview">Save and preview</Button>
				<Button @click="describeVideo">Describe video</Button>
				<Button @click="exportVideo">Export as MP4</Button>
			</template>
			<Button @click="exitEditor">Exit editor</Button>
			<span class="note" v-if="em">{{ dirty ? "Not saved yet" : "All changes saved" }}. Ctrl+S saves.</span>
		</div>

		<ExportDialog
			v-if="showExport && movieId"
			:movie-id="movieId"
			:title="em?.movie.title || 'Untitled video'"
			@close="showExport = false"/>

		<p v-if="loading" role="status">Loading…</p>
		<p v-if="loadError" class="error" role="alert">{{ loadError }}</p>

		<template v-if="em && !loading">
			<p v-if="description" class="description" aria-live="off">{{ description }}</p>

			<section aria-labelledby="sec_video">
				<h2 id="sec_video">Video</h2>
				<div class="field">
					<label for="video_title">Title</label>
					<input id="video_title" type="text" v-model="em.movie.title" maxlength="100"/>
				</div>
				<p class="note">Theme: {{ catalog?.name }}. Videos made here open in the original Flash editor too.</p>
			</section>

			<section aria-labelledby="sec_scenes">
				<h2 id="sec_scenes">Scenes</h2>
				<ol class="list" aria-label="Scenes">
					<li v-for="(s, i) in em.scenes" :key="s.setup.id">
						<button
							type="button"
							class="item"
							:aria-current="i == selectedScene ? 'true' : 'false'"
							@click="selectScene(i)">{{ sceneSummary(s, i) }}</button>
					</li>
				</ol>
				<div class="small_btns">
					<Button @click="addSceneAfter">Add scene that continues this one</Button>
					<Button @click="addEmptyScene">Add empty scene</Button>
					<Button @click="moveScene(-1)">Move scene earlier</Button>
					<Button @click="moveScene(1)">Move scene later</Button>
					<Button @click="deleteScene">Delete scene</Button>
				</div>
			</section>

			<section v-if="scene" aria-labelledby="sec_scene">
				<h2 id="sec_scene">Scene {{ selectedScene + 1 }}</h2>
				<div class="small_btns"><Button @click="describeCurrent">Describe this scene</Button></div>

				<h3>Background</h3>
				<div class="field">
					<label for="scene_bg">Background</label>
					<select id="scene_bg" v-model="backgroundChoice">
						<option v-if="backgroundChoice == 'current'" value="current">{{ backgroundName(scene) }} (current)</option>
						<optgroup v-if="rooms.length" label="Ready-made rooms (with furniture)">
							<option v-for="b in rooms" :key="b.id" :value="`room:${b.id}`">{{ b.name }}</option>
						</optgroup>
						<optgroup v-if="plainBgs.length" label="Backgrounds">
							<option v-for="b in plainBgs" :key="b.id" :value="`background:${b.id}`">{{ b.name }}</option>
						</optgroup>
					</select>
				</div>
				<div class="field">
					<label for="scene_len">Minimum scene length in seconds</label>
					<input id="scene_len" type="number" min="0.5" step="0.5" v-model.number="sceneSeconds" aria-describedby="scene_len_note"/>
					<span id="scene_len_note" class="note">The scene lasts at least this long, and longer if what happens in it needs more time. Right now it lasts {{ seconds(editSceneFrames(scene)) }}.</span>
				</div>

				<h3>Characters at the start of the scene</h3>
				<p v-if="!catalog?.supportsCharacters" class="note">
					This theme's characters aren't supported by the accessible editor yet. You can still use its backgrounds.
				</p>
				<p v-if="scene.setup.characters.length == 0" class="note">No characters yet.</p>
				<fieldset v-for="c in scene.setup.characters" :key="c.id">
					<legend>{{ charName(c.charId) }}</legend>
					<template v-if="charInfo[c.charId]">
						<div class="field">
							<label :for="`act_${c.id}`">Action</label>
							<select :id="`act_${c.id}`" v-model="c.action">
								<option v-if="!charInfo[c.charId].actions.some((a) => a.id == c.action && !a.isMotion)" :value="c.action">{{ actionName(c.charId, c.action) }}</option>
								<optgroup v-for="[group, list] in actionGroups(c.charId)" :key="group" :label="group">
									<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
								</optgroup>
							</select>
						</div>
						<div class="field">
							<label :for="`exp_${c.id}`">Expression</label>
							<select :id="`exp_${c.id}`" v-model="c.expression">
								<option :value="null">Automatic</option>
								<option v-for="f in sortedFacials(c.charId)" :key="f.id" :value="f.id">{{ f.name }}</option>
							</select>
						</div>
					</template>
					<p v-else class="note">This character's actions couldn't be loaded, so only position and facing can be changed.</p>
					<div class="field">
						<label :for="`face_${c.id}`">Facing</label>
						<select :id="`face_${c.id}`" v-model.number="c.face">
							<option :value="1">Left</option>
							<option :value="-1">Right</option>
						</select>
					</div>
					<div class="field">
						<label :for="`pos_${c.id}`">Position</label>
						<select :id="`pos_${c.id}`" :value="nearestPosition(c.x)" @change="setPosition(c, ($event.target as HTMLSelectElement).value as PositionId)">
							<option v-for="p in POSITIONS" :key="p.id" :value="p.id">{{ p.name }}</option>
						</select>
					</div>
					<div class="field">
						<label :for="`held_${c.id}`">Holding</label>
						<select :id="`held_${c.id}`" :value="c.held?.file ?? ''" @change="setHeld(c, ($event.target as HTMLSelectElement).value)">
							<option value="">Nothing</option>
							<option v-if="c.held && !holdableProps.some((p) => p.file == c.held!.file)" :value="c.held.file">{{ propName(c.held.file) }}</option>
							<option v-for="p in holdableProps" :key="p.file" :value="p.file">{{ p.name }}{{ p.source == 'Your props' ? ' (yours)' : '' }}</option>
						</select>
					</div>
					<div class="field">
						<label :for="`worn_${c.id}`">Wearing on head</label>
						<select :id="`worn_${c.id}`" :value="c.worn?.file ?? ''" @change="setWorn(c, ($event.target as HTMLSelectElement).value)">
							<option value="">Nothing</option>
							<option v-if="c.worn && !wearableProps.some((p) => p.file == c.worn!.file)" :value="c.worn.file">{{ propName(c.worn.file) }}</option>
							<option v-for="p in wearableProps" :key="p.file" :value="p.file">{{ p.name }}{{ p.source == 'Your props' ? ' (yours)' : '' }}</option>
						</select>
					</div>
					<p v-if="c.motion" class="note">
						Moves during this whole scene: {{ c.motion.mode == 'run' ? 'runs' : c.motion.mode == 'walk' ? 'walks' : 'moves' }} to {{ positionName(c.motion.toX) }} (set in the Flash editor).
						<Button @click="stopWholeSceneMove(c)">Stop this movement</Button>
					</p>
					<div class="small_btns"><Button @click="removeCharacter(c)">Remove {{ charName(c.charId) }} from this scene</Button></div>
				</fieldset>
				<p v-if="scene.setup.extraXml.length" class="note">
					This scene also has {{ scene.setup.extraXml.length }} {{ scene.setup.extraXml.length == 1 ? "thing" : "things" }} made in the Flash editor (like props or speech bubbles) that can't be edited here yet. They're kept as they are.
				</p>
				<div class="field" v-if="catalog?.supportsCharacters">
					<label for="add_char">Add a character</label>
					<select id="add_char" v-model="newCharId">
						<option value="" disabled>Choose a character</option>
						<optgroup v-for="[group, list] in characterGroups" :key="group" :label="group">
							<option v-for="ch in list" :key="ch.id" :value="ch.id">{{ ch.name }}</option>
						</optgroup>
					</select>
					<Button @click="addCharacter">Add to scene</Button>
				</div>

				<h3 id="props_heading" tabindex="-1">Props</h3>
				<p class="note">Props stay where you put them for the whole scene. The ready-made room's own furniture is part of the background.</p>
				<p v-if="scene.setup.props.length == 0" class="note">No props placed yet.</p>
				<fieldset v-for="p in scene.setup.props" :key="p.id">
					<legend>{{ propName(p.file) }}</legend>
					<div class="field">
						<label :for="`ppos_${p.id}`">Position</label>
						<select :id="`ppos_${p.id}`" :value="nearestPosition(Number(p.x))" @change="p.x = String(positionX(($event.target as HTMLSelectElement).value as PositionId))">
							<option v-for="pos in POSITIONS" :key="pos.id" :value="pos.id">{{ pos.name }}</option>
						</select>
					</div>
					<div class="field">
						<label :for="`ph_${p.id}`">Height</label>
						<select :id="`ph_${p.id}`" :value="propHeight(Number(p.y))" @change="p.y = String(PROP_HEIGHTS.find((h) => h.id == ($event.target as HTMLSelectElement).value)!.y)">
							<option v-for="h in PROP_HEIGHTS" :key="h.id" :value="h.id">{{ h.name }}</option>
						</select>
					</div>
					<div class="field">
						<label :for="`psize_${p.id}`">Size</label>
						<select :id="`psize_${p.id}`" :value="PROP_SIZES.reduce((b, v) => Math.abs(v - Number(p.xscale)) < Math.abs(b - Number(p.xscale)) ? v : b, 1)" @change="setPropSize(p, ($event.target as HTMLSelectElement).value)">
							<option v-for="v in PROP_SIZES" :key="v" :value="v">{{ Math.round(v * 100) }}%</option>
						</select>
					</div>
					<div class="field">
						<label :for="`pface_${p.id}`">Facing</label>
						<select :id="`pface_${p.id}`" v-model="p.face">
							<option value="1">Normal</option>
							<option value="-1">Flipped</option>
						</select>
					</div>
					<div class="field">
						<label :for="`player_${p.id}`">Layer</label>
						<select :id="`player_${p.id}`" v-model="p.layer">
							<option value="front">In front of the characters</option>
							<option value="back">Behind the characters</option>
						</select>
					</div>
					<div class="small_btns"><Button @click="removeProp(p)">Remove {{ propName(p.file) }}</Button></div>
				</fieldset>
				<div class="field">
					<label for="prop_search">Search props</label>
					<input id="prop_search" type="search" v-model="propSearch"/>
				</div>
				<div class="field">
					<label for="add_prop">Add a prop</label>
					<select id="add_prop" v-model="newPropFile">
						<option value="" disabled>Choose a prop</option>
						<option v-for="p in placeableProps" :key="p.file" :value="p.file">{{ p.name }}{{ p.source == 'Your props' ? ' (yours)' : '' }}</option>
					</select>
					<Button @click="addProp">Add to scene</Button>
				</div>
				<fieldset>
					<legend>Upload your own prop</legend>
					<div class="field">
						<label for="prop_upload_file">Picture file</label>
						<input id="prop_upload_file" ref="propUploadInput" type="file" accept=".png,.jpg,.jpeg,.gif,.webp,.swf,.tif,.tiff"/>
					</div>
					<div class="field">
						<label for="prop_upload_name">Name</label>
						<input id="prop_upload_name" type="text" v-model="propUploadName"/>
					</div>
					<div class="field">
						<label for="prop_upload_kind">Use it as</label>
						<select id="prop_upload_kind" v-model="propUploadKind">
							<option value="placeable">A prop placed in the scene</option>
							<option value="holdable">Something characters hold</option>
							<option value="wearable">Something characters wear on their head</option>
						</select>
					</div>
					<Button primary :disabled="propUploadBusy" @click="uploadPropFile">{{ propUploadBusy ? "Uploading…" : "Upload" }}</Button>
				</fieldset>

				<h3>What happens, in order</h3>
				<p v-if="scene.steps.length == 0" class="note">Nothing happens yet. Add a line, a movement or a pause below.</p>
				<ol v-else class="list" aria-label="Steps">
					<li v-for="(st, i) in scene.steps" :key="i" :id="`step_item_${i}`" tabindex="-1">
						{{ describeStep(scene, st) }}
						<span class="small_btns">
							<Button v-if="st.kind == 'speak'" @click="playStep(st)" :aria-label="`Play step ${i + 1}`">Play</Button>
							<template v-if="st.kind == 'speak'">
								<label class="sr-only" :for="`step_vol_${i}`">Volume of step {{ i + 1 }}</label>
								<select :id="`step_vol_${i}`" :value="nearestVolume(st.line.vol)" @change="setLineVolume(st, ($event.target as HTMLSelectElement).value)" :title="`Volume of step ${i + 1}`">
									<option v-for="v in VOLUMES" :key="v" :value="v">{{ Math.round(v * 100) }}%</option>
								</select>
							</template>
							<Button @click="editStep(i)" :aria-label="`Change step ${i + 1}`">Change</Button>
							<Button @click="moveStep(i, -1)" :aria-label="`Move step ${i + 1} earlier`">Earlier</Button>
							<Button @click="moveStep(i, 1)" :aria-label="`Move step ${i + 1} later`">Later</Button>
							<Button @click="deleteStep(i)" :aria-label="`Delete step ${i + 1}`">Delete</Button>
						</span>
					</li>
				</ol>

				<fieldset id="step_form" ref="stepFormEl" tabindex="-1">
					<legend>{{ editingStep != null ? `Change step ${editingStep + 1}` : "Add a step" }}</legend>
					<p v-if="editingStep != null" class="note">Change the settings for this step, then press Save changes. The kind of step and the way a line was made can't be changed here: delete the step and add a new one for that.</p>
					<div class="field">
						<label for="step_kind">Kind of step</label>
						<select id="step_kind" v-model="newStepKind" :disabled="editingStep != null">
							<option value="speak">A character says a line</option>
							<option value="act">A character does an action, without talking</option>
							<option value="interact">Two characters interact, for example a push or a hug</option>
							<option value="move">A character moves</option>
							<option value="pause">A pause</option>
						</select>
					</div>
					<div class="field" v-if="newStepKind != 'pause' && !editingActParts">
						<label for="step_char">{{ newStepKind == 'interact' ? "Who does it" : "Character" }}</label>
						<select id="step_char" v-model="stepChar">
							<option v-if="sceneChars.length == 0" value="" disabled>Add a character to the scene first</option>
							<option v-for="c in sceneChars" :key="c.id" :value="c.id">{{ charName(c.charId) }}</option>
						</select>
					</div>

					<template v-if="newStepKind == 'speak'">
						<div class="field">
							<label for="line_source">How they say it</label>
							<select id="line_source" v-model="lineSource" :disabled="editingStep != null">
								<option value="tts">A text-to-speech voice</option>
								<option value="mic">Record it with my microphone</option>
								<option value="file">An audio file, for example from another text-to-speech site</option>
							</select>
						</div>
						<div class="field">
							<label for="line_text">{{ lineSource == 'tts' ? "What they say, up to 180 characters" : "What they say (optional, used when describing the video)" }}</label>
							<textarea id="line_text" v-model="lineText" maxlength="180"></textarea>
							<span id="line_count" class="note" aria-hidden="true">{{ 180 - lineText.length }} characters left.</span>
						</div>
						<div class="field" v-if="lineSource == 'mic'">
							<Button id="rec_btn" :aria-disabled="recState == 'processing' || stepBusy ? 'true' : undefined" @click="toggleRecording">{{ recLabel }}</Button>
							<Button v-if="recordedMs && recState == 'idle'" @click="listenToRecording">Listen to the recording</Button>
							<p class="note">{{ recordedMs && recState == 'idle' ?
								`Recorded: ${lengthText(recordedMs)}. Silence at the start and end was cut off.` :
								"After you press Start recording, wait for the beep, then speak. Press the same button again to stop. Headphones keep your screen reader out of the recording." }}</p>
						</div>
						<template v-if="lineSource == 'file'">
							<div class="field">
								<label for="line_clip">Audio file</label>
								<select id="line_clip" v-model="voiceClip">
									<option value="" disabled>{{ myClips.length ? "Choose one" : "Upload one below first" }}</option>
									<option v-for="c in myClips" :key="c.file" :value="c.file">{{ c.name }}, {{ lengthText(c.durationMs) }}</option>
								</select>
								<Button :disabled="!voiceClip" @click="listenToSound(voiceClip, 1)">Listen</Button>
							</div>
							<div class="field">
								<label for="clip_file">Upload an audio file (MP3, WAV, OGG, M4A, FLAC or WMA)</label>
								<input id="clip_file" ref="voiceUploadInput" type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.wma"/>
								<Button :aria-disabled="voiceUploadBusy ? 'true' : undefined" @click="uploadVoiceClip">{{ voiceUploadBusy ? "Uploading…" : "Upload audio file" }}</Button>
							</div>
						</template>
						<div class="field" v-if="lineSource == 'tts'">
							<label for="line_engine">Voice engine</label>
							<select id="line_engine" v-model="engineId">
								<option v-for="e in engines" :key="e.id" :value="e.id">{{ e.name }} ({{ e.needsFirmware ? "needs its firmware file" : `${e.voices.length} voices` }}){{ e.working ? "" : ", doesn't work yet" }}</option>
							</select>
						</div>
						<div class="field" v-if="lineSource == 'tts' && engine?.needsFirmware">
							<p class="note">
								The {{ engine.name }} voices come from the speech chip's own firmware, which belongs to RC Systems and can't be included.
								If you have the firmware file (it ends in .srec or .srec.gz), add it here.
								If you already use the RC8650 add-on for NVDA, its firmware is found on its own.
							</p>
							<p v-if="engine.firmwareError" class="note">The firmware that was found couldn't be used: {{ engine.firmwareError }}</p>
							<label for="rc8650_firmware">RC8650 or RC8660 firmware file</label>
							<input id="rc8650_firmware" ref="firmwareInput" type="file" accept=".srec,.gz"/>
							<Button :aria-disabled="firmwareBusy ? 'true' : undefined" @click="addFirmware">{{ firmwareBusy ? "Adding firmware…" : "Add firmware" }}</Button>
						</div>
						<div class="field" v-if="lineSource == 'tts' && !engine?.needsFirmware">
							<label for="line_voice">Voice</label>
							<select id="line_voice" v-model="voiceId">
								<optgroup v-for="[lang, list] in voiceGroups" :key="lang" :label="lang">
									<option v-for="v in list" :key="v.id" :value="v.id">{{ v.name }}{{ v.gender ? `, ${v.gender}` : "" }}{{ v.country ? `, ${v.country}` : "" }}{{ v.working === false ? ", doesn't work" : "" }}</option>
								</optgroup>
							</select>
							<Button :aria-disabled="stepBusy ? 'true' : undefined" @click="listenToVoice">Listen to this voice</Button>
						</div>
						<div class="field">
							<label for="line_vol">Volume</label>
							<select id="line_vol" v-model.number="lineVolume">
								<option v-for="v in VOLUMES" :key="v" :value="v">{{ Math.round(v * 100) }}%</option>
							</select>
						</div>
						<div class="field" v-if="stepCharInfo()">
							<label for="line_exp">Expression while saying it</label>
							<select id="line_exp" v-model="lineExpression">
								<option value="__keep">No change</option>
								<option value="__auto">Automatic</option>
								<option v-for="f in [...stepCharInfo()!.facials].sort((a, b) => a.name.localeCompare(b.name))" :key="f.id" :value="f.id">{{ f.name }}</option>
							</select>
						</div>
						<div class="field" v-if="stepCharInfo()">
							<label for="line_act">Action while saying it</label>
							<select id="line_act" v-model="lineAction">
								<option value="__keep">No change</option>
								<optgroup v-for="[group, list] in actionGroups(stepCharId)" :key="group" :label="group">
									<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
								</optgroup>
							</select>
						</div>
					</template>

					<template v-if="newStepKind == 'move'">
						<div class="field">
							<label for="move_mode">How</label>
							<select id="move_mode" v-model="moveMode">
								<option value="walk">Walk</option>
								<option value="run">Run</option>
								<option value="keep">Slide, keeping their current action</option>
								<optgroup v-for="[group, list] in motionGroups(stepCharId)" :key="group" :label="`Other ways to move: ${group}`">
									<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
								</optgroup>
							</select>
						</div>
						<div class="field">
							<label for="move_to">To</label>
							<select id="move_to" v-model="moveTo">
								<option v-for="p in POSITIONS" :key="p.id" :value="p.id">{{ p.name }}</option>
							</select>
						</div>
						<div class="field">
							<label for="move_secs">Seconds it takes</label>
							<input id="move_secs" type="number" min="0.5" step="0.5" v-model.number="moveSeconds"/>
						</div>
					</template>

					<template v-if="newStepKind == 'act' && stepCharId && !editingActParts">
						<div class="field">
							<label for="act_action">Action</label>
							<select id="act_action" v-model="actAction">
								<option value="__keep">No change</option>
								<optgroup v-for="[group, list] in actionGroups(stepCharId)" :key="group" :label="group">
									<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
								</optgroup>
							</select>
						</div>
						<div class="field">
							<label for="act_exp">Expression</label>
							<select id="act_exp" v-model="actExpression">
								<option value="__keep">No change</option>
								<option value="__auto">Automatic</option>
								<option v-for="f in sortedFacials(stepCharId)" :key="f.id" :value="f.id">{{ f.name }}</option>
							</select>
						</div>
						<div class="field">
							<label for="act_secs">Seconds it lasts</label>
							<input id="act_secs" type="number" min="0.5" step="0.5" v-model.number="actSeconds"/>
						</div>
						<div class="field">
							<label for="act_after">Afterwards</label>
							<select id="act_after" v-model="actAfter">
								<option value="back">Go back to what they were doing</option>
								<option value="stays">Keep doing it</option>
							</select>
						</div>
					</template>

					<template v-if="editingActParts">
						<p class="note">Change what each character does in this step. Where they start and the way they're facing stay as they are.</p>
						<fieldset v-for="(part, pi) in editingActParts" :key="pi">
							<legend>{{ refName(scene, part.charRef) }}</legend>
							<div class="field">
								<label :for="`part_action_${pi}`">Action</label>
								<select :id="`part_action_${pi}`" v-model="part.action">
									<option value="__keep">No change</option>
									<optgroup v-for="[group, list] in actionGroups(partCharId(part.charRef))" :key="group" :label="group">
										<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
									</optgroup>
								</select>
							</div>
							<div class="field">
								<label :for="`part_exp_${pi}`">Expression</label>
								<select :id="`part_exp_${pi}`" v-model="part.expression">
									<option value="__keep">No change</option>
									<option value="__auto">Automatic</option>
									<option v-for="f in sortedFacials(partCharId(part.charRef))" :key="f.id" :value="f.id">{{ f.name }}</option>
								</select>
							</div>
							<div class="field">
								<label :for="`part_stays_${pi}`">Afterwards</label>
								<select :id="`part_stays_${pi}`" v-model="part.stays">
									<option :value="false">Go back to what they were doing</option>
									<option :value="true">Keep doing it</option>
								</select>
							</div>
							<div class="field" v-if="editingActParts.length > 1 && pi == 1">
								<label :for="`part_end_${pi}`">Where they end up</label>
								<select :id="`part_end_${pi}`" v-model="part.end">
									<option value="stay">Where they are</option>
									<option value="pos">Knocked to a position</option>
									<option value="prop" :disabled="scene.setup.props.length == 0">Knocked into a prop{{ scene.setup.props.length == 0 ? " (place a prop first)" : "" }}</option>
								</select>
							</div>
							<div class="field" v-if="editingActParts.length > 1 && pi == 1 && part.end == 'pos'">
								<label :for="`part_endpos_${pi}`">Position</label>
								<select :id="`part_endpos_${pi}`" v-model="part.endPos">
									<option v-for="p in POSITIONS" :key="p.id" :value="p.id">{{ p.name }}</option>
								</select>
							</div>
							<div class="field" v-if="editingActParts.length > 1 && pi == 1 && part.end == 'prop'">
								<label :for="`part_endprop_${pi}`">Prop</label>
								<select :id="`part_endprop_${pi}`" v-model="part.endProp">
									<option value="" disabled>Choose one</option>
									<option v-for="pr in scene.setup.props" :key="pr.id" :value="pr.id">{{ propName(pr.file) }}, at {{ positionName(Number(pr.x)) }}</option>
								</select>
							</div>
						</fieldset>
						<div class="field">
							<label for="edit_act_secs">Seconds it lasts</label>
							<input id="edit_act_secs" type="number" min="0.5" step="0.5" v-model.number="actSeconds"/>
						</div>
					</template>

					<template v-if="newStepKind == 'interact' && editingStep == null">
						<p v-if="otherSceneChars.length == 0" class="note">Add a second character to this scene first.</p>
						<template v-else>
							<div class="field" v-if="stepCharId">
								<label for="inter_action">What they do</label>
								<select id="inter_action" v-model="interAction">
									<optgroup v-for="[group, list] in actionGroups(stepCharId)" :key="group" :label="group">
										<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
									</optgroup>
								</select>
							</div>
							<div class="field">
								<label for="inter_target">To whom</label>
								<select id="inter_target" v-model="interTarget">
									<option v-for="c in otherSceneChars" :key="c.id" :value="c.id">{{ charName(c.charId) }}, at {{ positionName(charNow(scene, c.id)?.x ?? c.x) }}</option>
								</select>
							</div>
							<div class="field" v-if="interTargetCharId">
								<label for="inter_reaction">How they react</label>
								<select id="inter_reaction" v-model="interReaction">
									<option value="">No reaction</option>
									<optgroup v-for="[group, list] in actionGroups(interTargetCharId)" :key="group" :label="group">
										<option v-for="a in list" :key="a.id" :value="a.id">{{ a.name }}</option>
									</optgroup>
								</select>
							</div>
							<div class="field">
								<label for="inter_end">Where they end up</label>
								<select id="inter_end" v-model="interEnd">
									<option value="stay">Where they are</option>
									<option value="pos">Knocked to a position</option>
									<option value="prop" :disabled="scene.setup.props.length == 0">Knocked into a prop{{ scene.setup.props.length == 0 ? " (place a prop first)" : "" }}</option>
								</select>
							</div>
							<div class="field" v-if="interEnd == 'pos'">
								<label for="inter_pos">Position</label>
								<select id="inter_pos" v-model="interPos">
									<option v-for="p in POSITIONS" :key="p.id" :value="p.id">{{ p.name }}</option>
								</select>
							</div>
							<div class="field" v-if="interEnd == 'prop'">
								<label for="inter_prop">Prop</label>
								<select id="inter_prop" v-model="interProp">
									<option value="" disabled>Choose one</option>
									<option v-for="pr in scene.setup.props" :key="pr.id" :value="pr.id">{{ propName(pr.file) }}, at {{ positionName(Number(pr.x)) }}</option>
								</select>
							</div>
							<div class="field">
								<label for="inter_after">Afterwards, the one it's done to</label>
								<select id="inter_after" v-model="interAfter">
									<option value="stays">Stays in their reaction, for example lying down</option>
									<option value="back">Goes back to what they were doing</option>
								</select>
							</div>
							<div class="field">
								<label for="inter_secs">Seconds it lasts</label>
								<input id="inter_secs" type="number" min="0.5" step="0.5" v-model.number="interSeconds"/>
							</div>
							<p v-if="noContactActions" class="note">
								This character has no push, hug or fighting actions. In Comedy World these were never finished:
								the original theme has them switched off too. You can still have one character point at, taunt
								or laugh at the other, and the other react, for example looking fearful, or being knocked over
								into a prop with Lie down.
							</p>
							<p class="note">If they aren't next to each other, a walk over is added first. Both turn to face each other.
								The steps it adds can be changed or deleted like any other.</p>
						</template>
					</template>

					<div class="field" v-if="newStepKind == 'pause'">
						<label for="pause_secs">Seconds</label>
						<input id="pause_secs" type="number" min="0.5" step="0.5" v-model.number="pauseSeconds"/>
					</div>

					<p v-if="stepError" class="error" role="alert">{{ stepError }}</p>
					<Button primary :aria-disabled="stepBusy ? 'true' : undefined" @click="submitStep">
						{{ editingStep != null ?
							(stepBusy ? "Saving…" : "Save changes") :
							newStepKind == 'speak' ? (stepBusy ? (lineSource == 'tts' ? "Making the recording…" : "Adding the line…") : "Add line") : newStepKind == 'move' ? "Add movement" : newStepKind == 'act' ? "Add action" : newStepKind == 'interact' ? "Add interaction" : "Add pause" }}
					</Button>
					<Button v-if="editingStep != null" @click="cancelStepEdit">Cancel changing</Button>
				</fieldset>
			</section>

			<section aria-labelledby="sec_sounds">
				<h2 id="sec_sounds" tabindex="-1">Music and sound effects</h2>
				<p class="note">These play over the whole video, starting in the scene you choose.
					Tip: if music drowns out the talking, set the music to 25% or 50%, or turn a line up from its volume box in the scene's steps.</p>
				<p v-if="em.sounds.length == 0" class="note">No music or sound effects yet.</p>
				<ol v-else class="list" aria-label="Music and sound effects">
					<li v-for="(s, i) in em.sounds" :key="s.id">
						{{ describeSound(s) }}
						<span class="small_btns">
							<Button @click="listenToSound(s.file, s.vol)" :aria-label="`Listen to ${soundName(s.file)}`">Listen</Button>
							<Button @click="stopListening" :aria-label="`Stop ${soundName(s.file)}`">Stop</Button>
							<Button @click="editSound(s)" :aria-label="`Change ${soundName(s.file)}`">Change</Button>
							<Button @click="deleteSound(s)" :aria-label="`Remove ${soundName(s.file)}`">Remove</Button>
						</span>
					</li>
				</ol>

				<fieldset>
					<legend>{{ editingSoundId ? `Change ${soundName(soundFile)}` : "Add music or a sound effect" }}</legend>
					<div class="field">
						<label for="sound_kind">Kind</label>
						<select id="sound_kind" v-model="soundKind">
							<option value="music">Music</option>
							<option value="effect">Sound effects</option>
							<option value="mine">Your uploaded sounds</option>
						</select>
					</div>
					<div class="field">
						<label for="sound_search">Search</label>
						<input id="sound_search" type="search" v-model="soundSearch" aria-describedby="sound_search_note"/>
						<span id="sound_search_note" class="note">Searches names and tags, like "laugh" or "rain". {{ pickerSounds.length }} {{ pickerSounds.length == 1 ? "sound" : "sounds" }} match.</span>
					</div>
					<div class="field">
						<label for="sound_file">Sound</label>
						<select id="sound_file" v-model="soundFile">
							<option v-if="pickerSounds.length == 0" value="" disabled>
								{{ soundKind == 'mine' ? "You haven't uploaded any sounds yet" : "No sounds match" }}
							</option>
							<optgroup v-for="[group, list] in pickerGroups" :key="group" :label="group">
								<option v-for="s in list" :key="s.file" :value="s.file">{{ s.name }}, {{ lengthText(s.durationMs) }}{{ s.canPreview ? "" : ", no preview" }}</option>
							</optgroup>
						</select>
						<Button @click="listenToSound(soundFile, soundVolume)">Listen</Button>
						<Button @click="stopListening">Stop</Button>
					</div>
					<div class="field">
						<label for="sound_scene">Starts in</label>
						<select id="sound_scene" v-model.number="soundScene">
							<option v-for="(s, i) in em.scenes" :key="s.setup.guid" :value="i">Scene {{ i + 1 }}</option>
						</select>
						<label for="sound_offset">seconds into that scene</label>
						<input id="sound_offset" type="number" min="0" step="0.5" v-model.number="soundOffset"/>
					</div>
					<div class="field">
						<label for="sound_length">Plays</label>
						<select id="sound_length" v-model="soundLengthMode">
							<option value="whole">The whole sound{{ catalogSound(soundFile) ? ` (${lengthText(catalogSound(soundFile)!.durationMs)})` : "" }}</option>
							<option value="untilEnd">Until the end of a scene</option>
							<option value="seconds">For a number of seconds</option>
						</select>
					</div>
					<div class="field" v-if="soundLengthMode == 'untilEnd'">
						<label for="sound_until">Until the end of</label>
						<select id="sound_until" v-model.number="soundUntilScene">
							<option v-for="(s, i) in em.scenes" :key="s.setup.guid" :value="i">Scene {{ i + 1 }}</option>
						</select>
					</div>
					<div class="field" v-if="soundLengthMode == 'seconds'">
						<label for="sound_secs">Seconds</label>
						<input id="sound_secs" type="number" min="0.5" step="0.5" v-model.number="soundSeconds"/>
					</div>
					<div class="field">
						<label for="sound_vol">Volume</label>
						<select id="sound_vol" v-model.number="soundVolume">
							<option v-for="v in VOLUMES" :key="v" :value="v">{{ Math.round(v * 100) }}%</option>
						</select>
					</div>
					<div class="field">
						<label for="sound_fadein">Fade in, seconds</label>
						<input id="sound_fadein" type="number" min="0" step="0.5" v-model.number="soundFadeIn" aria-describedby="fade_note"/>
						<label for="sound_fadeout">Fade out, seconds</label>
						<input id="sound_fadeout" type="number" min="0" step="0.5" v-model.number="soundFadeOut" aria-describedby="fade_note"/>
						<span id="fade_note" class="note">0 means no fade. The Flash editor's default fade is 2 seconds.</span>
					</div>
					<Button primary @click="saveSound">{{ editingSoundId ? "Save changes" : "Add to video" }}</Button>
					<Button v-if="editingSoundId" @click="resetSoundForm(); announce('Stopped changing the sound')">Cancel changing</Button>
				</fieldset>

				<fieldset>
					<legend>Upload your own sound</legend>
					<div class="field">
						<label for="upload_file">Sound file</label>
						<input id="upload_file" ref="uploadInput" type="file" accept=".mp3,.wav,.ogg,.m4a,.flac,.wma,audio/*"/>
					</div>
					<div class="field">
						<label for="upload_name">Name</label>
						<input id="upload_name" type="text" v-model="uploadName" aria-describedby="upload_name_note"/>
						<span id="upload_name_note" class="note">Leave empty to use the file's name.</span>
					</div>
					<div class="field">
						<label for="upload_kind">Use it as</label>
						<select id="upload_kind" v-model="uploadKind">
							<option value="bgmusic">Music</option>
							<option value="soundeffect">Sound effect</option>
							<option value="voiceover">Voice-over</option>
						</select>
					</div>
					<Button primary :disabled="uploadBusy" @click="uploadSoundFile">{{ uploadBusy ? "Uploading…" : "Upload" }}</Button>
					<p class="note">Uploaded sounds go into Your Library, the same as in the Flash editor. MP3, WAV, OGG, M4A, FLAC and WMA work.</p>
				</fieldset>
			</section>
		</template>
	</div>
</template>
