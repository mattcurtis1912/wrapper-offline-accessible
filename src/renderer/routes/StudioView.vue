<style lang="css" scoped>
#full_page_container {
	display: flex;
	flex-direction: column;
	padding: 0;
	width: 100%;
	height: 100%;
}
main {
	display: flex;
	flex-grow: 1;
	min-height: 0;
	width: 100%;
}
/* always-available toolbar above the flash editor */
.studio_toolbar {
	background: #1e1b2b;
	color: #fff;
	display: flex;
	align-items: center;
	flex-shrink: 0;
	gap: 6px;
	padding: 3px 8px;
}
.studio_toolbar .btn {
	margin: 0;
	padding: 2px 10px;
}
.studio_toolbar .hint {
	color: #c9c6d8;
	font-size: 13px;
	margin-left: auto;
}
#studio_object {
	display: block;
	margin: auto;
	width: 100%;
	height: 100%;
}

/**
previewer is open
**/
#full_page_container.popup_mode {
	background: var(--popup-gradient-bg);
}
#full_page_container.popup_mode #studio_object {
	margin: 0;
	height: 1px;
}
</style>

<script setup lang="ts">
import {
	apiServer,
	Params,
	staticPaths,
	staticServer,
	swfUrlBase,
	toAttrString
} from "../utils/AppInit";
import { announce } from "../utils/a11y";
import AssetImporter from "../components/studio/importer/AssetImporter.vue";
import Button from "../components/controls/Button.vue";
import type { AssetStatus } from "../components/studio/importer/ImporterFile.vue";
import CCModal from "../components/studio/CCModal.vue";
import { onMounted, onUnmounted, ref, toValue, useTemplateRef } from "vue";
import MoviePreviewModal from "../components/studio/MoviePreviewModal.vue";
import StudioObject from "../interfaces/StudioObject";
import ThemeSelector from "../components/ThemeSelector.vue";
import useAppSettings from "../composables/useAppSettings";
import { useRoute, useRouter } from "vue-router";

type CCModalType = InstanceType<typeof CCModal>;
type MoviePreviewModalType = InstanceType<typeof MoviePreviewModal>;

const appSettings = useAppSettings();
const importer = useTemplateRef<InstanceType<typeof AssetImporter>>("importer");
const ccModal = useTemplateRef<CCModalType>("ccModal");
const previewModal = useTemplateRef<MoviePreviewModalType>("previewModal");
const router = useRouter();
const studio = useTemplateRef<StudioObject>("studio-object");

const showCCModal = ref(false);
const showImporter = ref(false);
const showPreviewer = ref(false);
/** show studio object */
const showObject = ref(false);
/** show theme selector */
const showSelector = ref(false);
let swfUrl:string;

let params:Params = {
	flashvars: {
		appCode: "go",
		collab: "0",
		ctc: "go",
		goteam_draft_only: "1",
		isLogin: "Y",
		isWide: appSettings.get("isWide") ? "1" : "0",
		lid: "0",
		page: "",
		retut: "1",
		siteId: "go",
		tlang: "en_US",
		ut: "60",
		apiserver: apiServer + "/",
		storePath: staticServer + staticPaths.storeUrl + "/<store>",
		clientThemePath: staticServer + staticPaths.clientUrl + "/<client_theme>"
	},
	allowScriptAccess: "always"
};

/* cc callbacks */

function exitCCModal() {
	showCCModal.value = false;
}
function charSaved(id:string) {
	studio.value.loadCharacterById(id);
}

/* importer callbacks */

function exitImporter() {
	showImporter.value = false;
	studio.value.importerStatus("clear");
	announce("Asset importer closed");
	// hand focus back to the editor
	studio.value?.focus();
}

/**
 * called when a file in the queue has progressed a step
 * this would update the cloud icon in the LVM
 */
function onImportStatusUpdate(status:AssetStatus) {
	switch (status) {
		case "uploading": {
			studio.value.importerStatus("processing");
			break;
		}
		case "error": {
			studio.value.importerStatus("clear");
			break;
		}
		case "finished": {
			studio.value.importerStatus("done");
		}
	}
}

/**
 * called when a in the importer queue has finished uploading
 */
function onImporterUploadSuccess(
	assetType: string,
	assetId: string,
	lvmObject: Record<string, string>
) {
	studio.value.importerUploadComplete(assetType, assetId, lvmObject);
}

/**
 * called when a user clicks the 'add to scene' button on an uploaded asset
 */
function onImportAddToScene(assetType:string, assetId:string) {
	studio.value.importerAddAsset(assetType, assetId);
}

/* preview callbacks */

function exitPreviewer() {
	showPreviewer.value = false;
}
function showSavePopup() {
	studio.value.onExternalPreviewPlayerPublish();
}

/**
 * called when a theme has been selected by the user
 * @param themeId theme id
 */
function themeSelected(themeId:string) {
	swfUrl = swfUrlBase + "/go_full.swf";
	params.flashvars.tray = themeId;
	params.movie = swfUrl;
	showSelector.value = false;
	showObject.value = true;
}

/* toolbar + shortcuts */

type AppWindow = {
	setStudioActive?: (active:boolean) => void,
	requestExitEditor?: () => void,
	showShortcutHelp?: () => void,
	onShortcut?: (cb:(name:string) => void) => () => void,
};
const appWindow = (window as unknown as { appWindow?:AppWindow }).appWindow;
const exitBtn = useTemplateRef<{ $el:HTMLElement }>("exit-btn");
let stopShortcuts:(() => void) | undefined;

function exitEditor_click() {
	if (appWindow?.requestExitEditor) {
		appWindow.requestExitEditor();
		return;
	}
	// not running in the app shell (eg. a dev browser), confirm here instead
	if (confirm("Exit the video editor? Any changes you haven't saved will be lost.")) {
		leaveEditor();
	}
}

function help_click() {
	if (appWindow?.showShortcutHelp) {
		appWindow.showShortcutHelp();
		return;
	}
	alert("F6: move between the Flash editor and this toolbar.\nCtrl+Shift+E: exit the video editor.\nAlt+F4: close Wrapper: Offline.");
}

/**
 * opens this video in the accessible editor. the flash editor's unsaved
 * changes can't be carried over, so ask first
 */
function switchToAccessible() {
	if (!movieId) return;
	if (!confirm("Switch to the accessible editor? Save first in the Flash editor, or changes you haven't saved will be lost.")) return;
	router.push(`/movies/accessible/${movieId}`);
}

function leaveEditor() {
	announce("Leaving the video editor");
	router.push("/");
}

/**
 * puts keyboard focus inside the flash editor
 */
function focusEditor() {
	studio.value?.focus();
	announce("Flash video editor. Press F6 to come back to the toolbar.");
}

/**
 * F6: move between the flash editor and the toolbar
 */
function toggleEditorFocus() {
	if (document.activeElement == studio.value) {
		exitBtn.value?.$el.focus();
		announce("Video editor toolbar");
	} else {
		focusEditor();
	}
}

onMounted(() => {
	appWindow?.setStudioActive?.(true);
	stopShortcuts = appWindow?.onShortcut?.((name) => {
		switch (name) {
			case "exit-editor":
				leaveEditor();
				break;
			case "toggle-editor-focus":
				toggleEditorFocus();
				break;
		}
	});
});
onUnmounted(() => {
	appWindow?.setStudioActive?.(false);
	stopShortcuts?.();
});

onMounted(() => {
	let showTutorial = false;
	// @ts-ignore
	window.studioLoaded = function (arg) {
		console.log(arg)
	}
	//@ts-ignore
	window.interactiveTutorial = {
		neverDisplay: function() {
			return !showTutorial;
		}
	};
	//@ts-ignore
	window.quitStudio = function (skipAsk:boolean) {
		const shouldQuit = skipAsk || confirm("Are you sure you want to exit the studio? You may have unsaved changes.");
		if (shouldQuit) {
			router.push("/");
		}
	};
	//@ts-ignore
	window.restartTutorial = function () {
		showTutorial = true;
		showObject.value = false;
		setTimeout(() => {
			showObject.value = true;
		}, 55);
	}
	//@ts-ignore
	window.initPreviewPlayer = function (movieXml:string, startFrame:number) {
		showPreviewer.value = true;
		showImporter.value = false;
		setTimeout(() => {
			previewModal.value.displayPlayer(movieXml, startFrame);
		}, 55);
	};
	//@ts-ignore
	window.createCharacter = function (themeId:string) {
		showCCModal.value = true;
		showImporter.value = false;
		ccModal.value.displayBrowser(themeId);
	}
	//@ts-ignore
	window.copyCharacter = function (themeId:string, assetId:string) {
		showCCModal.value = true;
		showImporter.value = false;
		ccModal.value.copyCharacter(themeId, assetId);
	}
	//@ts-ignore
	window.showImporter = function () {
		if (toValue(showImporter) == false) {
			showImporter.value = true;
			announce("Asset importer opened");
			importer.value?.focus();
		} else {
			showImporter.value = false;
			announce("Asset importer closed");
		}
	};
});
onUnmounted(() => {
	// @ts-ignore
	delete window.studioLoaded;
	//@ts-ignore
	delete window.interactiveTutorial;
	//@ts-ignore
	delete window.quitStudio;
	//@ts-ignore
	delete window.restartTutorial;
	//@ts-ignore
	delete window.initPreviewPlayer;
	//@ts-ignore
	delete window.createCharacter;
	//@ts-ignore
	delete window.copyCharacter;
	//@ts-ignore
	delete window.showImporter;
});

/* get flashvars */
const route = useRoute();
let movieId = route.params.movieId as string | void;
if (movieId) {
	params.flashvars.movieId = movieId;
	themeSelected("MovieLibrary");
} else {
	let themeId = route.query.themeId as string | void;
	if (themeId) {
		themeSelected(themeId);
	} else {
		showSelector.value = true;
	}
}
</script>

<template>
	<div id="full_page_container" :class="{ popup_mode: showPreviewer || showCCModal }">
		<h1 class="sr-only" tabindex="-1">Video editor</h1>
		<ThemeSelector heading-for="Create a video" v-if="showSelector" @theme-clicked="(theme) => themeSelected(theme.id)"/>
		<!--
		normal html buttons outside of flash. F6 moves focus between this
		toolbar and the flash editor; the shortcuts are caught by the main
		process so they work even while flash has focus.
		-->
		<div v-if="showObject" class="studio_toolbar" role="toolbar" aria-label="Video editor toolbar">
			<Button ref="exit-btn" @click="exitEditor_click">Exit video editor</Button>
			<Button @click="focusEditor">Go to Flash editor</Button>
			<Button @click="help_click">Keyboard shortcuts</Button>
			<Button v-if="movieId" @click="switchToAccessible">Switch to accessible editor</Button>
			<span class="hint" aria-hidden="true">F6: switch to/from editor · Ctrl+Shift+E: exit · Ctrl+Shift+H: help</span>
		</div>
		<main>
			<AssetImporter
				ref="importer"
				v-show="showImporter"
				@add-to-scene="onImportAddToScene"
				@exit-clicked="exitImporter"
				@status-updated="onImportStatusUpdate"
				@upload-success="onImporterUploadSuccess"/>
			<object
				v-if="showObject"
				id="studio_object"
				:src="swfUrl"
				type="application/x-shockwave-flash"
				title="Video editor (Flash)"
				aria-label="Video editor (Flash)"
				ref="studio-object">
				<param v-for="[name, param] of Object.entries(params)" :name="name" :value="toAttrString(param)"/>
			</object>
		</main>
		<CCModal :show="showCCModal == true" ref="ccModal" @char-saved="charSaved" @user-close="exitCCModal"/>
		<MoviePreviewModal :show="showPreviewer == true" ref="previewModal" @save-video="showSavePopup" @user-close="exitPreviewer"/>
	</div>
</template>
