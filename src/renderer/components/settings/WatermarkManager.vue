<style>
.wm_manager input {
	display: none;
}

.wm_manager .watermark_container {
	width: calc(100% + 20px);
}

.wm_manager .upload_button,
.wm_manager .watermark {
	background-color: hsl(252deg 16% 97%);
	border: 1px solid hsl(252deg 16% 82%);
	border-radius: 4px;
	user-select: none;
	-webkit-user-drag: none;
	display: inline-block;
	margin: 0 14px 16px 0;
	width: 124px;
	height: 66px;
}

.wm_manager .upload_button {
	color: inherit;
	cursor: pointer;
	font: inherit;
	display: inline-flex;
	justify-content: center;
	vertical-align: top;
}
.wm_manager .watermark {
	vertical-align: top;
}
/* the whole tile is the select button */
.wm_manager .watermark .wm_select {
	background: none;
	border: none;
	cursor: pointer;
	display: block;
	padding: 0;
	width: 100%;
	height: 100%;
}
.wm_manager .upload_button small {
	font-size: 14px;
	font-weight: bold;
	margin: 0;
	padding: 20px 0 0 5px;
}

.wm_manager .watermark .thumbnail  {
	object-fit: contain;
	width: 100%;
	height: 100%;
}
.wm_manager .watermark {
	position: relative;
}
/* see-through rather than display:none, so screen readers can still find them */
.wm_manager .watermark .actions {
	opacity: 0;
	position: absolute;
	top: 4px;
	left: 0;
	height: 0;
}
.wm_manager .watermark .actions .ico.btn {
	margin: 0 2px 0 4px;
}

.wm_manager .upload_button:hover,
.wm_manager .watermark:hover {
	background-color: hsl(338deg 55% 85%);
	border-color: hsl(338deg 55% 77%);
	cursor: pointer;
}
/* show the replace/delete buttons on hover and when tabbing through */
.wm_manager .watermark:hover .actions,
.wm_manager .watermark:focus-within .actions {
	opacity: 1;
}

.wm_manager .upload_button.checked,
.wm_manager .watermark.checked {
	background-color: hsl(338deg 55% 85%);
	border-color: hsl(344deg 97% 65%);
	box-shadow: inset 0 0 0 1px hsl(344deg 97% 65%);
}
.wm_manager .watermark.checked::after {
	content: "\E207";
    font-family: "GlyphiconsRegular";
    background: hsl(344deg 97% 65%);
	color: #fff;
    border-radius: 100%;
    float: right;
    position: relative;
    top: -78px;
    right: -10px;
    padding: 0 5px 1px 6px;
}

html.dark .wm_manager .upload_button,
html.dark .wm_manager .watermark {
	background-color: hsl(250deg 10% 19%);
	border-color: hsl(250deg 11% 26%);
}

html.dark .wm_manager .upload_button:hover,
html.dark .wm_manager .watermark:hover {
	background-color: hsl(330 26% 26% / 1);
	border-color: hsl(330 26% 41% / 1);
}

html.dark .wm_manager .watermark.checked {
	background: hsl(342 47% 40% / 0.45);
	border-color: hsl(342deg 55% 48%);
	box-shadow: inset 0 0 0 1px hsl(342deg 55% 48%);
}
html.dark .wm_manager .watermark.checked::after {
    background: hsl(342deg 55% 48%);
}
</style>

<script setup lang="ts">
import { apiServer } from "../../utils/AppInit";
import Button from "../controls/Button.vue";
import { announce, uniqueId } from "../../utils/a11y";
import { nextTick, onMounted, ref, useTemplateRef } from "vue";
import useAppSettings from "../../composables/useAppSettings";

const helpId = uniqueId("wm_help");

type Watermark = {
	id: string,
	/** thumbnail path */
	thumbnail: string
};

const appSettings = useAppSettings();
const container = useTemplateRef("wm-container");
const defaultWm = ref<string>(appSettings.get("defaultWatermark") as string);
const pendingReplaceId = ref<string>();
const wmInput = useTemplateRef<HTMLInputElement>("wm-input");
const wmReplaceInput = useTemplateRef<HTMLInputElement>("wm-replace-input");
const watermarks = ref<Watermark[]>([]);

/**
 * requests a list of watermarks from the api server
 */
async function loadWatermarks() {
	const xhttp = new XMLHttpRequest();
	xhttp.onreadystatechange = function () {
		if (this.readyState != 4 || this.status != 200) {
			return;
		}
		let responseJson = JSON.parse(this.responseText);
		watermarks.value = responseJson;
	};
	const url = apiServer + "/api/watermark/list";
	xhttp.open("GET", url, true);
	xhttp.send();
}

/**
 * called when an image is selected,
 * uploads image to api server
 */
async function wmInput_input(replaceMode?:boolean) {
	const image = replaceMode ?
		wmReplaceInput.value.files[0] :
		wmInput.value.files[0];
	const id = pendingReplaceId.value;

	const body = new FormData();
	body.append("image", image);
	if (replaceMode) {
		body.append("id", id);
	}
	const res = await fetch(apiServer + "/api/watermark/save", {
		method: "POST",
		body
	});

	wmInput.value.value = "";
	wmReplaceInput.value.value = "";
	pendingReplaceId.value = null;
	if (!res.ok) {
		announce("Could not upload the watermark", true);
		return;
	}
	const json = await res.json();
	if (replaceMode) {
		const wmImage:HTMLImageElement = container.value.querySelector(`[src*="${id}"]`);
		if (wmImage) {
			await fetch(wmImage.src);
			wmImage.src = wmImage.src;
		}
		announce("Watermark replaced");
		return;
	}
	watermarks.value.unshift(json);
	announce("Watermark uploaded");
}

/**
 * called when a watermark is clicked, sets the default
 * @param id wm id
 */
async function wm_click(id:string) {
	const body = new FormData();
	if (id == defaultWm.value) {
		id = null;
	} else {
		body.append("id", id);
	}

	const res = await fetch(apiServer + "/api/watermark/set_default", {
		method: "POST",
		body
	});
	if (res.ok) {
		defaultWm.value = id;
		announce(id ? "Default watermark set" : "No default watermark");
	} else {
		announce("Could not change the default watermark", true);
	}
}

/**
 * called when a watermark's replace button is clicked, starts upload process
 * @param id wm id
 */
async function wmReplace_click(id:string) {
	pendingReplaceId.value = id;
	wmReplaceInput.value.click();
}

/**
 * called when a watermark's delete button is clicked, deletes
 * @param id wm id
 */
async function wmDelete_click(id:string) {
	if (!confirm("Are you sure you want to delete this watermark? It cannot be recovered.")) {
		return;
	}
	const body = new FormData();
	body.append("id", id);

	const res = await fetch(apiServer + "/api/watermark/delete", {
		method: "POST",
		body
	});
	if (res.ok) {
		const index = watermarks.value.findIndex(w => w.id == id);
		watermarks.value.splice(index, 1);
		announce("Watermark deleted");
		// the delete button is gone, move focus to the upload button
		nextTick(() => container.value?.querySelector<HTMLElement>(".upload_button")?.focus());
	} else {
		announce("Could not delete the watermark", true);
	}
}

onMounted(loadWatermarks);
</script>

<template>
	<div class="wm_manager">
		<div class="app_setting">
			<div>
				<h3>Manage watermarks</h3>
				<p :id="helpId">Upload, delete or set a default watermark.
					Press a watermark to make it the default; press it again to go back to no watermark.</p>
			</div>
		</div>
		<div class="watermark_container" ref="wm-container" role="group" :aria-describedby="helpId" aria-label="Watermarks">
			<button type="button" class="upload_button" @click="wmInput.click()">
				<img src="/img/importer/import.svg" alt="Upload icon, a cloud with an arrow pointing up"/>
				<small>Upload watermark</small>
			</button>
			<div class="watermark" :class="{ checked: defaultWm == '0vTLbQy9hG7k' }">
				<button
					type="button"
					class="wm_select"
					:aria-pressed="defaultWm == '0vTLbQy9hG7k' ? 'true' : 'false'"
					@click="wm_click('0vTLbQy9hG7k')">
					<img class="thumbnail" src="/img/logo.svg" alt="Built-in watermark: the Wrapper: Offline logo, two wrapped candies, one pink and one blue, next to the words Wrapper Offline"/>
				</button>
			</div>
			<div v-for="(wm, index) in watermarks" class="watermark" :class="{ checked: defaultWm == wm.id }">
				<button
					type="button"
					class="wm_select"
					:aria-pressed="defaultWm == wm.id ? 'true' : 'false'"
					@click="wm_click(wm.id)">
					<!-- uploaded watermarks are the user's own pictures, so they're named, not described -->
					<img
						class="thumbnail"
						:alt="wm.thumbnail.endsWith('.swf') ?
							`Watermark ${index + 1}, a Flash file, shown as the Flash f logo` :
							`Watermark ${index + 1}, your uploaded picture`"
						:src="wm.thumbnail.endsWith('.swf') ?
							'/img/importer/flash.svg' :
							wm.thumbnail"/>
				</button>
				<div class="actions">
					<Button icon primary @click.stop="wmReplace_click(wm.id)" title="Replace" :aria-label="`Replace watermark ${index + 1}`">
						<i aria-hidden="true" class="ico arr_swap"></i>
					</Button>
					<Button icon @click.stop="wmDelete_click(wm.id)" title="Delete" :aria-label="`Delete watermark ${index + 1}`">
						<i aria-hidden="true" class="ico trash"></i>
					</Button>
				</div>
			</div>
		</div>
		<input type="file" ref="wm-input" accept=".png" aria-hidden="true" tabindex="-1" @input="wmInput_input()"/>
		<input type="file" ref="wm-replace-input" accept=".png" aria-hidden="true" tabindex="-1" @input="wmInput_input(true)"/>
	</div>
</template>
