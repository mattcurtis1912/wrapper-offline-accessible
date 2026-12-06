<style src="./list_row_options.css"></style>

<script setup lang="ts" generic="T extends Movie">
import { announce } from "../../../utils/a11y";
import { apiServer } from "../../../utils/AppInit";
import type { Movie } from "../../../interfaces/Movie";
import openPlayerWindow from "../../../utils/openPlayerWindow";
import en_US from "../../../locale/en_US";
import ExportDialog from "../../ExportDialog.vue";
import { ref } from "vue";

const showExport = ref(false);

const emit = defineEmits<{
	entryDelete: [string[]]
}>();
const props = defineProps<{
	entry: T | string[]
}>();

const isSingular = !Array.isArray(props.entry);

/**
 * returns the movie's title for button labels
 */
function title(): string {
	if (Array.isArray(props.entry)) {
		return "";
	}
	// titles can contain html entities from the lvm, strip any markup
	const div = document.createElement("div");
	div.innerHTML = props.entry.title;
	return div.textContent || "untitled video";
}

/**
 * builds an accessible label for an action button
 * @param action verb, eg. "Play"
 */
function label(action:string): string {
	if (isSingular) {
		return `${action} ${title()}`;
	}
	const count = (props.entry as string[]).length;
	return `${action} ${count} selected ${count == 1 ? "video" : "videos"}`;
}

/**
 * called when play button is clicked
 */
function playBtn_click() {
	announce("Opening video player");
	openPlayerWindow((props.entry as Movie).id);
}

/**
 * called when delete button is clicked
 */
async function deleteBtn_click() {
	const msg = isSingular ?
		en_US.list.actions.movie_delete_confirm.sing :
		en_US.list.actions.movie_delete_confirm.plr;
	if (!confirm(msg)) {
		return;
	}

	const idField = Array.isArray(props.entry) ?
		props.entry.join(",") :
		props.entry.id;
	const body = new FormData();
	body.append("id", idField);
	const res = await fetch(apiServer + "/api/movie/delete", {
		method: "POST",
		body
	});
	if (!res.ok) {
		announce("Failed to delete the video", true);
		alert("Failed to delete movie");
		return;
	}
	const ids = idField.split(",");
	announce(ids.length == 1 ? "Video deleted" : `${ids.length} videos deleted`);
	emit("entryDelete", ids);
}

/**
 * returns array of entry ids
 */
function idsAsArray() {
	return Array.isArray(props.entry) ?
		props.entry :
		[ props.entry.id ];
}
</script>

<template>
	<div class="list_row_options">
		<button
			v-show="isSingular"
			type="button"
			class="option"
			title="Play"
			:aria-label="label('Play')"
			@click.stop.prevent="playBtn_click">
			<i aria-hidden="true" class="ico play"></i>
		</button>
		<RouterLink
			v-show="isSingular"
			class="option"
			:to="`/movies/accessible/${(entry as T).id}`"
			title="Edit in the accessible editor"
			:aria-label="label('Edit in the accessible editor:')"
			@click.stop>
			<span aria-hidden="true" class="option_text">A11y</span>
		</RouterLink>
		<RouterLink
			v-show="isSingular"
			class="option"
			:to="`/movies/edit/${(entry as T).id}`"
			title="Edit in the Flash editor"
			:aria-label="label('Edit in the Flash editor:')"
			@click.stop>
			<i aria-hidden="true" class="ico brush"></i>
		</RouterLink>
		<button
			v-show="isSingular"
			type="button"
			class="option"
			title="Export as MP4 video"
			:aria-label="label('Export as MP4:')"
			@click.stop.prevent="showExport = true">
			<span aria-hidden="true" class="option_text">MP4</span>
		</button>
		<a
			class="option"
			:href="`${apiServer}/file/movie/file/${idsAsArray().join(',')}`"
			download="download.zip"
			title="Download project files"
			:aria-label="label('Download project files for')"
			@click.stop>
			<i aria-hidden="true" class="ico download"></i>
		</a>
		<button
			type="button"
			class="option"
			title="Delete"
			:aria-label="label('Delete')"
			@click.stop.prevent="deleteBtn_click">
			<i aria-hidden="true" class="ico trash"></i>
		</button>
		<ExportDialog
			v-if="showExport && isSingular"
			:movie-id="(entry as T).id"
			:title="title()"
			@click.stop
			@close="showExport = false"/>
	</div>
</template>
