<style lang="css" scoped>
.a11y_cc {
	background: #f4f3f8;
	color: #222;
	overflow-y: auto;
	padding: 0 24px 60px;
	width: 100%;
	height: 100%;
}
html.dark .a11y_cc {
	background: hsl(250 9% 14%);
	color: #e8e8e8;
}
.cc_top {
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
.cc_top h1 {
	font-size: 20px;
	margin: 0 12px 0 0;
}
section {
	margin-top: 18px;
}
h2 {
	font-size: 17px;
	margin: 0 0 8px;
}
.field {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin: 6px 0;
}
.field label {
	min-width: 220px;
}
.swatch {
	border: 1px solid #888;
	display: inline-block;
	width: 22px;
	height: 22px;
}
.note {
	color: #555;
	font-size: 13px;
}
html.dark .note {
	color: #bbb;
}
.description {
	background: #fff;
	border: 1px solid #c9c6d8;
	padding: 8px 12px;
	white-space: pre-line;
}
html.dark .description {
	background: hsl(250 9% 18%);
}
.char_list {
	list-style: none;
	margin: 0;
	padding: 0;
}
.char_list li {
	margin: 0;
	padding: 0;
}
.a11y_cc :deep(.btn[aria-disabled="true"]) {
	opacity: 0.6;
	cursor: default;
}
</style>

<script setup lang="ts">
/*
accessible character creator
 the original creator is flash and only shows pictures. this one builds the
 same kind of character from the same theme files (see the cc routes in
 src/main/server/routes/accessible.ts): pick a style and body type, then
 each part and colour from lists, and give it a name
*/
import { announce, focusMainHeading } from "../utils/a11y";
import { apiServer } from "../utils/AppInit";
import Button from "../components/controls/Button.vue";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

interface CCPart {
	type: string,
	kind: string,
	label: string,
	required: boolean,
	current: string,
	options: string[],
	/** what the styles look like, by id (where described) */
	names: Record<string, string>,
}
interface CCColor {
	slot: string,
	label: string,
	value: string,
}
interface CCBody {
	id: string,
	name: string,
	colors: CCColor[],
	parts: CCPart[],
}
interface UserCharacter {
	id: string,
	title: string,
	theme: string,
	themeName: string,
}
interface EditableCharacter extends UserCharacter {
	body: string,
	colors: Record<string, string>,
	parts: Record<string, string>,
}

const route = useRoute();
const router = useRouter();

/** named colours, so they can be chosen by name */
const SKIN = [
	["Very light", "#FFE7D1"], ["Light", "#FFCE95"], ["Light beige", "#F1C27D"], ["Medium", "#E0AC69"],
	["Tan", "#C68642"], ["Brown", "#A0663F"], ["Dark brown", "#8D5524"], ["Very dark brown", "#5C3A21"],
	["Pale pink", "#FFD9D9"], ["Grey", "#B0B0B0"], ["Green, fantasy", "#8BC34A"], ["Blue, fantasy", "#6FA8DC"],
] as const;
const COLORS = [
	["Black", "#000000"], ["Dark grey", "#444444"], ["Grey", "#888888"], ["Light grey", "#CCCCCC"], ["White", "#FFFFFF"],
	["Dark red", "#7A1010"], ["Red", "#CC2222"], ["Pink", "#FF88BB"], ["Hot pink", "#FF1493"], ["Orange", "#FF8800"],
	["Yellow", "#FFDD00"], ["Gold", "#D4A017"], ["Blonde", "#E8C872"], ["Ginger", "#C1551C"], ["Auburn", "#8B3A1A"],
	["Beige", "#D9C3A0"], ["Light brown", "#B07A45"], ["Brown", "#7B4A1E"], ["Dark brown", "#3E2614"], ["Olive", "#6B6B1E"],
	["Lime green", "#7CCF3A"], ["Green", "#2E8B3A"], ["Dark green", "#1F4D25"], ["Teal", "#1E8C8C"], ["Light blue", "#8EC9FF"],
	["Sky blue", "#4FA3E0"], ["Blue", "#2255CC"], ["Navy blue", "#1A2A5A"], ["Purple", "#7A3DB8"], ["Lavender", "#B9A2E0"],
] as const;
const ALL_NAMED = [...SKIN, ...COLORS];
const isSkinSlot = (slot:string) => slot == "ccSkinColor" || slot == "ccEyeLib";
function paletteFor(slot:string) {
	return isSkinSlot(slot) ? [...SKIN, ...COLORS] : COLORS;
}
/** the nearest named colour, eg. for the starting colours */
function colorName(hex:string): string {
	const rgb = (h:string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
	const [r, g, b] = rgb(hex);
	let best = "", dist = Infinity;
	for (const [name, value] of ALL_NAMED) {
		const [r2, g2, b2] = rgb(value);
		const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
		if (d < dist) {
			dist = d;
			best = name;
		}
	}
	return dist < 30 ? best : `close to ${best.toLowerCase()}`;
}

const themes = ref<{ id:string, name:string }[]>([]);
const themeId = ref(String(route.params.ccThemeId || "family"));
const themeName = ref("");
const bodies = ref<CCBody[]>([]);
const bodyId = ref("");
const title = ref("");
const colors = ref<Record<string, string>>({});
const parts = ref<Record<string, string>>({});
const loading = ref(true);
const loadError = ref("");
const saving = ref(false);
const saved = ref<{ id:string, title:string, updated?:boolean } | null>(null);
const description = ref("");
/** the character being edited, or null when making a new one */
const editingId = ref<string | null>(null);
const mine = ref<UserCharacter[]>([]);
const mineLoading = ref(true);
const mineError = ref("");

const body = computed(() => bodies.value.find((b) => b.id == bodyId.value));

/** colours that belong to a part that can be left off */
const COLOR_PART:Record<string, string> = {
	ccBeard: "beard",
	ccMustache: "mustache",
	ccGlassesFrame: "glasses",
	ccGlassesLens: "glasses",
	ccDecMajor: "facedecoration",
	ccDecMinor: "facedecoration",
	ccBackMajor: "GoBehindBody",
	ccBackMinor: "GoBehindBody",
};
/** the colours that matter for the parts the character has */
const shownColors = computed(() => (body.value?.colors ?? []).filter((c) => {
	const part = COLOR_PART[c.slot];
	return !part || !body.value!.parts.some((p) => p.type == part) || !!parts.value[part];
}));
/** parts worth choosing (some have only one style) */
const shownParts = computed(() => (body.value?.parts ?? []).filter((p) => p.options.length > 1 || !p.required));

async function loadTheme() {
	loading.value = true;
	loadError.value = "";
	try {
		const res = await fetch(`${apiServer}/api/accessible/cc?theme=${encodeURIComponent(themeId.value)}`);
		const json = await res.json();
		if (!res.ok) throw new Error(json.msg || "This character style couldn't be loaded.");
		themeName.value = json.name;
		bodies.value = json.bodies;
		bodyId.value = json.bodies[0]?.id ?? "";
		resetLook();
	} catch (e) {
		loadError.value = (e as Error).message;
		announce(loadError.value, true);
	} finally {
		loading.value = false;
	}
}

/**
 * back to the body type's starting look. when changing body type, choices the
 * new body still offers are kept, so switching back and forth doesn't throw
 * away a whole character
 */
function resetLook(keepChoices = false) {
	const b = body.value;
	if (!b) return;
	const nextColors:Record<string, string> = {};
	const nextParts:Record<string, string> = {};
	for (const c of b.colors) {
		const current = colors.value[c.slot];
		nextColors[c.slot] = keepChoices && current ? current : c.value;
	}
	for (const p of b.parts) {
		const current = parts.value[p.type];
		const keep = keepChoices && (p.options.includes(current) || (!p.required && current == ""));
		nextParts[p.type] = keep ? current : p.current;
	}
	colors.value = nextColors;
	parts.value = nextParts;
	saved.value = null;
}

let quietBody = false;
watch(bodyId, (_id, old) => {
	if (!old || quietBody) return;
	resetLook(true);
	const name = body.value?.name;
	announce(editingId.value
		? `Body type ${name}. Some choices reset. Saving rebuilds this body's parts and extras.`
		: `Body type ${name}. Some choices reset.`);
});
/** set while a saved character's own style is being loaded */
let quietTheme = false;
	watch(themeId, async (id) => {
	if (quietTheme) {
		quietTheme = false;
		return;
	}
	// the style supplies its own first body type; it isn't a separate change
	quietBody = true;
	try {
		router.replace(`/characters/accessible/${id}`);
		await loadTheme();
		await nextTick();
	} finally {
		quietBody = false;
	}
	if (!loadError.value) announce(`${themeName.value} style loaded. Parts and colours went back to that style's starting look.`);
});

async function loadMine() {
	mineLoading.value = true;
	mineError.value = "";
	try {
		const res = await fetch(`${apiServer}/api/accessible/cc/mine`);
		const json = await res.json();
		if (!res.ok) throw new Error(json.msg || "Your characters couldn't be loaded.");
		mine.value = json.characters ?? [];
	} catch (e) {
		mineError.value = (e as Error).message;
	} finally {
		mineLoading.value = false;
	}
}

/** loads a saved character back into the form, so it can be changed and saved again */
async function editCharacter(c:UserCharacter) {
	// if this load fails, don't let Save changes overwrite the character that
	// was being edited a moment ago
	editingId.value = null;
	saved.value = null;
	announce(`Opening ${c.title}`);
	try {
		const res = await fetch(`${apiServer}/api/accessible/cc/char?id=${encodeURIComponent(c.id)}`);
		const json = await res.json() as EditableCharacter & { msg?:string };
		if (!res.ok) throw new Error(json.msg || "That character couldn't be opened.");
		if (themeId.value != json.theme) {
			quietTheme = true;
			themeId.value = json.theme;
			router.replace(`/characters/accessible/${json.theme}`);
			// let the style watcher skip the reload we're about to do ourselves
			await nextTick();
			quietTheme = false;
		}
		quietBody = true;
		await loadTheme();
		await nextTick();
		if (loadError.value) throw new Error(loadError.value);
		bodyId.value = json.body;
		await nextTick();
		quietBody = false;
		const b = body.value;
		if (!b) throw new Error("That character's body type wasn't found.");
		resetLook();
		// take only the colours and parts this style still offers
		for (const color of b.colors) {
			const value = json.colors?.[color.slot];
			if (value) colors.value[color.slot] = value;
		}
		for (const part of b.parts) {
			const value = json.parts?.[part.type];
			if (value && part.options.includes(value)) parts.value[part.type] = value;
		}
		title.value = json.title;
		editingId.value = json.id;
		description.value = "";
		saved.value = null;
		announce(`Editing ${json.title}, ${json.themeName} style. Change anything, then choose Save changes.`, true);
		document.getElementById("cc_name")?.focus();
	} catch (e) {
		quietBody = false;
		quietTheme = false;
		announce((e as Error).message, true);
	}
}

/** stops editing and goes back to making a separate character */
function stopEditing() {
	editingId.value = null;
	saved.value = null;
	description.value = "";
	title.value = "";
	resetLook();
	announce("Editing stopped. You're making a new character now.", true);
	document.getElementById("cc_name")?.focus();
}

function styleNumber(p:CCPart, id:string): number {
	return p.options.indexOf(id) + 1;
}
/** a style in words, or its number if it hasn't been described */
function styleText(p:CCPart, id:string): string {
	return p.names?.[id] || `Style ${styleNumber(p, id)} of ${p.options.length}`;
}
function partText(p:CCPart): string {
	const id = parts.value[p.type];
	if (!id) return "none";
	return styleText(p, id).toLowerCase();
}

function surprisePart(p:CCPart) {
	const choices = p.options.filter((id) => id != parts.value[p.type]);
	if (choices.length == 0) return;
	parts.value[p.type] = choices[Math.floor(Math.random() * choices.length)];
	announce(`${p.label}: ${partText(p)}`);
}

function surpriseAll() {
	const b = body.value;
	if (!b) return;
	for (const p of b.parts) {
		// optional parts (glasses, beards...) show up now and then
		if (!p.required && Math.random() < 0.7) {
			parts.value[p.type] = "";
			continue;
		}
		parts.value[p.type] = p.options[Math.floor(Math.random() * p.options.length)];
	}
	for (const c of b.colors) {
		if (c.slot == "ccGlassesLens" || c.slot == "ccEyeLib") continue;
		const list = c.slot == "ccSkinColor" ? SKIN.slice(0, 8) : COLORS;
		colors.value[c.slot] = list[Math.floor(Math.random() * list.length)][1];
	}
	announce("Everything was picked at random. Use Describe character to hear the result.");
}

function describe() {
	const b = body.value;
	if (!b) return;
	const lines:string[] = [];
	lines.push(`${title.value.trim() || "Unnamed character"}, ${themeName.value} style, body type ${b.name}.`);
	const colorText = shownColors.value
		.filter((c) => !["ccGlassesLens", "ccEyeLib"].includes(c.slot))
		.map((c) => `${c.label.toLowerCase()} ${colorName(colors.value[c.slot]).toLowerCase()}`);
	lines.push(`Colours: ${colorText.join(", ")}.`);
	lines.push(`Parts: ${shownParts.value.map((p) => `${p.label.replace(/ \(.*\)$/, "").toLowerCase()} ${partText(p)}`).join(", ")}.`);
	description.value = lines.join("\n");
	announce(description.value);
}

async function save() {
	if (saving.value) return;
	if (!title.value.trim()) {
		announce("Give the character a name first", true);
		document.getElementById("cc_name")?.focus();
		return;
	}
	saving.value = true;
	announce("Saving the character");
	try {
		const body = new FormData();
		body.append("data", JSON.stringify({
			...(editingId.value ? { id: editingId.value } : {}),
			theme: themeId.value,
			body: bodyId.value,
			title: title.value.trim(),
			colors: colors.value,
			parts: parts.value,
		}));
		const res = await fetch(`${apiServer}/api/accessible/cc/save`, { method: "POST", body });
		const json = await res.json();
		if (!res.ok) throw new Error(json.msg || "The character couldn't be saved.");
		saved.value = json;
		if (json.updated) {
			announce(`Changes to ${json.title} saved.`, true);
		} else {
			announce(`${json.title} saved. They're now in your characters, in the Add character list of ${themeName.value} videos.`, true);
		}
		await loadMine();
	} catch (e) {
		announce((e as Error).message, true);
	} finally {
		saving.value = false;
	}
}

function exit() {
	router.push("/characters");
}

onMounted(async () => {
	try {
		const res = await fetch(`${apiServer}/api/accessible/cc/themes`);
		themes.value = (await res.json()).themes;
	} catch (e) {}
	if (!themes.value.some((t) => t.id == themeId.value) && themes.value.length) {
		// (the watch loads it)
		themeId.value = themes.value[0].id;
	} else {
		await loadTheme();
	}
	loadMine();
	focusMainHeading();
});
</script>

<template>
	<div class="a11y_cc">
		<div class="cc_top" role="toolbar" aria-label="Character">
			<h1 tabindex="-1">Accessible character creator</h1>
			<Button primary :aria-disabled="saving ? 'true' : undefined" @click="save">{{ saving ? "Saving…" : editingId ? "Save changes" : "Save character" }}</Button>
			<Button v-if="editingId" @click="stopEditing">New character</Button>
			<Button @click="describe">Describe character</Button>
			<Button @click="surpriseAll">Surprise me with everything</Button>
			<Button @click="exit">Exit</Button>
		</div>

		<p v-if="loading" role="status">Loading…</p>
		<p v-if="loadError" role="alert">{{ loadError }}</p>
		<p v-if="description" class="description">{{ description }}</p>
		<p v-if="saved" class="note">{{ saved.updated ? `Saved changes to ${saved.title}.` : `Saved ${saved.title}. Make another by changing things and saving again with a new name.` }}</p>
		<p v-if="editingId" class="note" role="status">Editing {{ title || "a character" }}. Save changes updates them; New character starts a separate one. Changing the style starts that style's look over. Changing the body type keeps your choices where it can; saving rebuilds the character for that body and resets old part positions and extras.</p>

		<section aria-labelledby="sec_mine">
			<h2 id="sec_mine">Your characters</h2>
			<p v-if="mineError" role="alert">{{ mineError }}</p>
			<p v-else-if="mineLoading && !mine.length" role="status">Loading your characters…</p>
			<p v-else-if="!mine.length" class="note">You haven't saved any characters yet. Make one below and it will show up here, ready to edit.</p>
			<ul v-else class="char_list">
				<li v-for="c in mine" :key="c.id">
					<Button @click="editCharacter(c)">Edit {{ c.title }}, {{ c.themeName }}</Button>
				</li>
			</ul>
		</section>

		<section aria-labelledby="sec_basics">
			<h2 id="sec_basics">Basics</h2>
			<div class="field">
				<label for="cc_name">Name</label>
				<input id="cc_name" type="text" maxlength="60" v-model="title"/>
			</div>
			<div class="field">
				<label for="cc_style">Style</label>
				<select id="cc_style" v-model="themeId">
					<option v-for="t in themes" :key="t.id" :value="t.id">{{ t.name }}</option>
				</select>
			</div>
			<div class="field" v-if="bodies.length">
				<label for="cc_body">Body type</label>
				<select id="cc_body" v-model="bodyId">
					<option v-for="b in bodies" :key="b.id" :value="b.id">{{ b.name }}</option>
				</select>
				<Button @click="resetLook">Back to the starting look</Button>
			</div>
			<p class="note">Characters you make here can be used in both video editors, like ones made in the Flash character creator.</p>
		</section>

		<section v-if="body" aria-labelledby="sec_parts">
			<h2 id="sec_parts">Parts</h2>
			<p class="note">The original character creator only shows pictures of the parts. Here they're described in words;
				any that haven't been described yet are numbered. Use Describe character to hear the whole look.</p>
			<div class="field" v-for="p in shownParts" :key="p.type">
				<label :for="`part_${p.type}`">{{ p.label }}</label>
				<select :id="`part_${p.type}`" v-model="parts[p.type]">
					<option v-if="!p.required" value="">None</option>
					<option v-for="id in p.options" :key="id" :value="id">{{ styleText(p, id) }}{{ id == p.current ? ", starting style" : "" }}</option>
				</select>
				<Button :aria-label="`Surprise me: ${p.label}`" @click="surprisePart(p)">Surprise me</Button>
			</div>
		</section>

		<section v-if="body" aria-labelledby="sec_colors">
			<h2 id="sec_colors">Colours</h2>
			<div class="field" v-for="c in shownColors" :key="c.slot">
				<label :for="`color_${c.slot}`">{{ c.label }}</label>
				<span class="swatch" aria-hidden="true" :style="{ background: colors[c.slot] }"></span>
				<select :id="`color_${c.slot}`" v-model="colors[c.slot]">
					<option v-if="!paletteFor(c.slot).some(([, v]) => v == c.value)" :value="c.value">Starting colour ({{ colorName(c.value).toLowerCase() }})</option>
					<option v-for="[name, value] in paletteFor(c.slot)" :key="value" :value="value">{{ name }}</option>
				</select>
			</div>
		</section>
	</div>
</template>
