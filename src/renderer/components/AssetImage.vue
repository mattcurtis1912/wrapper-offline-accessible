<style scoped>
img {
	object-fit: contain;
	width: 100%;
	height: 100%;
}
/* play button for previewable assets */
.audio_play {
	background: none;
	border: none;
	padding: 0;
	transition: 0.2s var(--button-anim);
	cursor: pointer;
	position: absolute;
	width: 160px;
	height: 170px;
}
.audio_play .play_icon {
	background: #0007;
	color: #fff;
	border-radius: 100%;
	display: none;
	padding: 8px 13px;
	margin: 65px auto 0;
	width: 40px;
	height: 40px;
}
.audio_play:hover {
	background: #0002;
	border-radius: 4px;
	transition: none;
}
.audio_play:hover .play_icon,
.audio_play:focus-visible .play_icon,
.audio_play.is_playing .play_icon {
	display: block;
}
</style>

<script setup lang="ts">
import { apiServer } from "../utils/AppInit";
import { Asset } from "../interfaces/Asset";
import { ref, useTemplateRef } from "vue";

const props = defineProps<{
	asset: Asset,
	playable?: boolean
}>();
const audio = useTemplateRef<HTMLAudioElement>("audio");

const playing = ref(props.playable ? false : null);

function containerClicked() {
	if (props.playable && props.asset.type == "sound") {
		playing.value = !playing.value;
		if (playing.value == true) {
			audio.value.play();
			return;
		}
		audio.value.pause();
		audio.value.currentTime = 0;
	}
}

/**
 * these are the user's own uploads, so the picture can't be described ahead
 * of time; say what it is and what it's called instead
 */
function altText(): string {
	if (props.asset.subtype == "video") {
		return `Video thumbnail of ${props.asset.title}`;
	}
	if (props.asset.type == "bg") {
		return `Background picture: ${props.asset.title}`;
	}
	return `Prop picture: ${props.asset.title}`;
}
</script>

<template>
	<div @click="containerClicked">
		<!-- sound preview, a real button so it works from the keyboard -->
		<button
			v-if="playable && asset.type == 'sound'"
			type="button"
			class="audio_play"
			:class="{ is_playing: playing }"
			:aria-label="playing ? `Stop ${asset.title}` : `Play ${asset.title}`"
			@click.stop="containerClicked">
			<span v-if="playing" class="play_icon"><i aria-hidden="true" class="ico pause"></i></span>
			<span v-else class="play_icon"><i aria-hidden="true" class="ico play"></i></span>
		</button>
		<img v-if="asset.id.endsWith('swf')" src="/img/importer/flash.svg" alt="Flash file icon, the Flash f logo"/>

		<img v-else-if="asset.type == 'sound'" src="/img/importer/sound.svg" alt="Sound file icon, a music note"/>

		<img v-else-if="asset.subtype == 'video'"
			:src="`${apiServer}/assets/${asset.id.slice(0, -4)}.png`"
			loading="lazy"
			:alt="altText()"/>

		<img v-else-if="asset.type == 'bg' || asset.type == 'prop'"
			:src="`${apiServer}/assets/${asset.id}`"
			loading="lazy"
			:alt="altText()"/>

		<audio
			v-if="asset.type == 'sound'"
			:src="`${apiServer}/assets/${asset.id}`"
			preload="none"
			@ended="playing = false"
			ref="audio">
		</audio>
	</div>
</template>
