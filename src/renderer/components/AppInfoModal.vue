<style>
.app_info_popup .about {
	display: flex;
	padding-bottom: 8px;
}
.app_info_popup .about img {
	margin-right: 8px;
	width: 150px;
	height: 150px;
}
.app_info_popup .about h3.app_name {
	font-size: 2em;
	margin: 0 0 4px;
}
.app_info_popup .about p.app_version {
	font-size: 1.17em;
	font-weight: bold;
	margin: 0 0 8px;
}
.app_info_popup .about p {
	margin: 0 0 16px;
}
.app_info_popup .about .links {
	text-align: center;
}
.app_info_popup .about .links a {
	margin: 0 18px;
}
</style>

<script setup lang="ts">
import Button from "./controls/Button.vue";
import Popup from "./Popup.vue";
import { wrapperVer } from "../utils/AppInit";
import { onMounted, onUnmounted } from "vue";

const emit = defineEmits<{
	userClose: []
}>();

/**
 * called on keypress, checks for escape
 * emits close event
 * @param e keyboard event
 */
function escPress(e:KeyboardEvent) {
	if (e.key != "Escape") {
		return;
	}
	emit("userClose");
}

onMounted(() => {
	document.addEventListener("keydown", escPress);
});
onUnmounted(() => {
	document.removeEventListener("keydown", escPress);
});
</script>

<template>
	<div class="app_info_modal">
		<Popup class="app_info_popup">
			<template #small-heading>Wrapper: Offline</template>
			<template #large-heading>About Wrapper</template>

			<div class="about">
				<img src="/img/logo_icon.svg" alt="Wrapper: Offline logo, two wrapped candies, one pink and one blue"/>
				<div>
					<h3 class="app_name">Wrapper: Offline</h3>
					<p class="app_version">Version {{ wrapperVer }}</p>

					<p>All original code written for Wrapper: Offline is<br/>
						distributed under the MIT license.</p>
					
					<div class="links">
						<a href="javascript:window.appWindow.openDiscord();">Discord</a>
						<span aria-hidden="true">&bull;</span>
						<a href="javascript:window.appWindow.openFAQ();">FAQ</a>
						<span aria-hidden="true">&bull;</span>
						<a href="javascript:window.appWindow.openGitHub();">GitHub</a>
						<br/>
						<a href="javascript:window.appWindow.openDataFolder();">Open data folder</a>
					</div>
				</div>
			</div>

			<template #foot>
				<Button primary @click="$emit('userClose')">Close</Button>
			</template>
		</Popup>
	</div>
</template>