<style lang="css" scoped>
header {
	background: hsl(255 13% 88% / 1);
	border-bottom: 1px solid hsl(240 12% 76% / 1);
	border-radius: 10px 0 0;
	display: flex;
	flex-shrink: 0;
	justify-content: space-between;
	padding: 6.5px 8px;
	height: 50px;
}
header>div {
	display: flex;
	align-items: center;
	height: 100%;
}
/* navigation buttons */
header .nav_btn {
	background: none;
	font: inherit;
	display: inline-block;
	border: 1px solid #0000;
	color: hsl(211 4% 32% / 1);
	border-radius: 5px;
	transition: 0.2s var(--button-anim);
	font-size: 16px;
	margin: 0 3px 0 3px;
	padding: 2px 8px;
}
header .nav_btn i {
	transform: translateY(1px);
}
header .nav_btn:hover {
	background: hsl(338deg 37% 83%);
	border-color: hsl(344deg 57% 58% / 45%);
	color: hsl(344deg 15% 30% / 1);
	transition: none;
	cursor: pointer;
}

/**
address
**/
header .link_container {
	display: flex;
	align-items: center;
	margin-left: 2px;
	overflow: hidden;
	white-space: nowrap;
}
header .link_container h1.final_link {
	font-size: inherit;
	line-height: inherit;
	margin: 0;
}
header .link_container .link {
	color: #454257;
	border-radius: 3px;
	transition: background 0.2s var(--button-anim);
	padding: 4px 8px;
	height: 100%;
}
header .link_container .link:hover {
	background: hsl(338deg 37% 83%);
	transition: none;
}
/* previous links */
header .link_container .parent_link {
	text-decoration: none;
	margin: 0 20px 0 0;
}
header .link_container .parent_link .caret {
	opacity: 0.6;
	pointer-events: none;
	font-size: 12px;
	position: relative;
	display: inline;
	margin-left: -16px;
	left: 24px;
}
/* current link */
header .link_container .final_link {
	user-select: none;
	font-weight: bold;
}

/**
search bar
**/
header .btn {
	margin: 0;
}
header .search_box {
	background: hsl(255 13% 90% / 1);
	border: 1px solid hsl(255 12% 73% / 1);
	border-radius: 3px;
	transition: 0.2s var(--button-anim);
	padding: 5px 6px;
}
header .search_box:focus {
	background: hsl(255 13% 91% / 1);
	border-color: #5589d8;
}

/**
dark mode
**/
html.dark header {
	background: hsl(250 9% 13% / 1);
	border-color: hsl(250 9% 24% / 1);
}
html.dark header .nav_btn {
	color: hsl(0deg 0% 82%);
}
html.dark header .nav_btn:hover {
	background: hsl(328 21% 21% / 1);
	color: hsl(328 23% 88% / 1);
}
html.dark header .link_container .link {
	color: hsl(0deg 0% 85%);
}
html.dark header .link_container .link:hover {
	background: hsl(328 21% 21% / 1);
}
html.dark header .search_box {
	background: hsl(250 9% 16% / 1);
	border-color: hsl(250 9% 24% / 1);
	color: hsl(0deg 0% 82%);
}
html.dark header .search_box:focus {
	border-color: #5589d8;
}
</style>

<script setup lang="ts">
import { announce, uniqueId } from "../utils/a11y";
import Dropdown from "./controls/Dropdown.vue";
import DropdownItem from "./controls/DropdownItem.vue";
import { useRouter } from "vue-router";
import useListStore from "../composables/useListStore";

export interface NavbarEntry {
	path: string,
	title: string,
};

const emit = defineEmits<{
	downloadClick: [],
	newFolderClick: []
}>();
const props = defineProps<{
	/** display a number at the end of a final link */
	count?: number,
	/** address entries */
	entries: NavbarEntry[],
	/** specify supported features to show */
	supported?: {
		/**	displays a download button */
		download?: boolean,
		/** displays a new folder icon */
		newFolder?: boolean,
		/** display a search box */
		search?: boolean,
		/** display view mode toggle (list or grid) */
		viewMode?: boolean,
		/** display a zoom slider */
		zoom?: boolean,
	}
}>();

const router = useRouter();
const { search, viewMode, zoomLevel } = useListStore();
const zoomId = uniqueId("zoom");

/*
the search text is shared by every list, so a search typed on one page used
to silently filter the next page while its search box looked empty.
every page now starts with the search cleared.
*/
if (search.value.length > 0) {
	search.set("");
}

/**
 * the page heading as it should be read, eg. "Videos, 3 items"
 */
function headingSpoken(): string {
	const title = props.entries[props.entries.length - 1]?.title ?? "";
	if (typeof props.count != "number") {
		return title;
	}
	return `${title}, ${props.count} ${props.count == 1 ? "item" : "items"}`;
}

function backButtonClick() {
	router.back();
}
function forwardButtonClick() {
	router.forward();
}

function onSearchInput(e:InputEvent) {
	const target = e.currentTarget as HTMLInputElement;
	search.set(target.value);
}

/**
 * called when the download button is clicked, emits event for it
 */
function downloadButton_click() {
	emit("downloadClick");
}

/**
 * called when the new folder icon is clicked, emits event for it
 */
function newFolderClick() {
	emit("newFolderClick");
}

/**
 * called when the user clicks the view buttons
 * @param newView view to switch to
 */
function changeView(newView:"grid"|"list") {
	viewMode.set(newView);
	announce(newView == "grid" ? "Grid view" : "List view");
}

/**
 * called when the user adjusts the zoom slider
 */
function zoomSliderMoved(e:InputEvent) {
	const target = e.currentTarget as HTMLInputElement;
	const newVal = target.valueAsNumber;
	zoomLevel.set(newVal);
}
</script>

<template>
	<header>
		<div class="head_left">
			<button type="button" class="nav_btn" aria-label="Back" title="Back" @click="backButtonClick">
				<i aria-hidden="true" class="ico left"></i>
			</button>
			<button type="button" class="nav_btn" aria-label="Forward" title="Forward" @click="forwardButtonClick">
				<i aria-hidden="true" class="ico right"></i>
			</button>
			<nav class="link_container" aria-label="Breadcrumb">
				<RouterLink v-for="parent in entries.slice(0, -1)" :to="parent.path" class="link parent_link">
					{{ parent.title }}
					<span class="caret" aria-hidden="true"><i class="ico right"></i></span>
				</RouterLink>
				<!-- the current page's name doubles as the page's main heading -->
				<!--
				what's shown and what's read are separate pieces, because chromium
				adds a space before screen-reader-only text ("Videos , 3 items")
				-->
				<h1 v-if="entries.length > 0" class="link final_link" tabindex="-1" aria-current="page">
					<span aria-hidden="true">{{ entries[entries.length - 1].title }}<template v-if="typeof count == 'number'"> ({{ count }})</template></span>
					<span class="sr-only">{{ headingSpoken() }}</span>
				</h1>
			</nav>
		</div>
		<div class="head_right" role="toolbar" aria-label="List options">
			<!-- download button -->
			<button v-if="supported?.download"
				type="button"
				class="nav_btn"
				title="Download"
				aria-label="Download"
				@click="downloadButton_click">
				<i aria-hidden="true" class="ico download"></i>
			</button>
			<!-- search box -->
			<input v-if="supported?.search"
				class="search_box"
				type="search"
				placeholder="Search"
				aria-label="Search this list"
				:value="search.value"
				@input="onSearchInput"/>
			<!-- zoom slider -->
			<Dropdown v-if="supported?.zoom" align="right" :menu="false" label="Adjust zoom level">
				<template #toggle>
					<span class="nav_btn" title="Adjust zoom level">
						<i aria-hidden="true" class="ico magnify"></i>
					</span>
				</template>
				<DropdownItem plain>
					<label class="sr-only" :for="zoomId">Zoom level</label>
					<input :id="zoomId" type="range" min="42" max="70" :value="zoomLevel.get()" @input="zoomSliderMoved"/>
				</DropdownItem>
			</Dropdown>
			<!-- view options -->
			<button v-if="supported?.viewMode && viewMode.value == 'list'"
				type="button"
				class="nav_btn"
				title="Grid view"
				aria-label="Switch to grid view"
				@click="() => changeView('grid')">
				<i aria-hidden="true" class="ico grid"></i>
			</button>
			<button v-if="supported?.viewMode && viewMode.value == 'grid'"
				type="button"
				class="nav_btn"
				title="List view"
				aria-label="Switch to list view"
				@click="() => changeView('list')">
				<i aria-hidden="true" class="ico blist"></i>
			</button>
		</div>
	</header>
</template>
