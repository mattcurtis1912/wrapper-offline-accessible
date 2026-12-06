<style lang="css">
.export_popup .contents {
	background: #fff;
	padding: 15px 25px;
	width: 520px;
	max-width: calc(100vw - 50px);
}
.export_popup progress {
	width: 100%;
	height: 18px;
	margin: 8px 0 12px;
}
.export_popup .export_status {
	font-size: 15px;
	margin: 0 0 10px;
}
.export_popup .export_note {
	color: #555;
	font-size: 13px;
	margin: 0 0 10px;
}
.export_popup .export_buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
</style>

<script setup lang="ts">
/*
export dialog
 makes an mp4 of a saved video (see src/main/exporter.ts) and keeps a screen
 reader user up to date without talking over them: it speaks when the stage
 changes, every quarter of the way through recording, and when it's done.
 the progress bar shows the rest for anyone who checks
*/
import { announce } from "../utils/a11y";
import { apiServer } from "../utils/AppInit";
import Button from "./controls/Button.vue";
import { nextTick, onMounted, onUnmounted, ref } from "vue";
import Popup from "./Popup.vue";

const props = defineProps<{
	movieId: string,
	title: string,
}>();
const emit = defineEmits<{
	close: []
}>();

interface JobInfo {
	id: string,
	state: "preparing" | "loading" | "recording" | "mixing" | "done" | "failed" | "cancelled",
	percent: number,
	message: string,
	fileName?: string,
	skippedSounds: string[],
	durationSeconds: number,
	error?: string,
}

const job = ref<JobInfo | null>(null);
const startError = ref("");
let timer:ReturnType<typeof setInterval> | null = null;
let lastState = "";
let lastQuarter = 0;

const running = () => !!job.value && ["preparing", "loading", "recording", "mixing"].includes(job.value.state);

function seconds(n:number) {
	const s = Math.round(n);
	if (s < 60) return `${s} ${s == 1 ? "second" : "seconds"}`;
	const m = Math.floor(s / 60), r = s % 60;
	return `${m} ${m == 1 ? "minute" : "minutes"}${r ? ` ${r} ${r == 1 ? "second" : "seconds"}` : ""}`;
}

async function start() {
	startError.value = "";
	job.value = null;
	lastState = "";
	lastQuarter = 0;
	try {
		const res = await fetch(`${apiServer}/api/export/start?movieId=${encodeURIComponent(props.movieId)}`, { method: "POST" });
		const json = await res.json();
		if (!res.ok) throw new Error(json.msg || "The export couldn't start.");
		job.value = json;
		announce(`Exporting ${props.title} as an MP4 video. The video is ${seconds(json.durationSeconds)} long. ` +
			"It's played once in real time to record it, so this takes about that long plus a little loading time. You'll hear when it's done.");
		timer = setInterval(poll, 1000);
	} catch (e) {
		startError.value = (e as Error).message;
		announce(`Export didn't start: ${startError.value}`, true);
	}
}

async function poll() {
	if (!job.value) return;
	let info:JobInfo;
	try {
		const res = await fetch(`${apiServer}/api/export/status?id=${job.value.id}`);
		if (!res.ok) return;
		info = await res.json();
	} catch (e) {
		return;
	}
	job.value = info;
	if (info.state != lastState) {
		lastState = info.state;
		switch (info.state) {
			case "recording":
				announce("Recording started");
				break;
			case "mixing":
				announce("Recording finished. Mixing the sound and saving the file");
				break;
			case "done": {
				stop();
				let msg = `Export finished. Saved as ${info.fileName} in the exports folder.`;
				if (info.skippedSounds.length) {
					msg += ` ${info.skippedSounds.length} ${info.skippedSounds.length == 1 ? "sound" : "sounds"} couldn't be included: ${info.skippedSounds.join(", ")}.`;
				}
				announce(msg, true);
				await nextTick();
				focusFinishedButton();
				break;
			}
			case "failed":
				stop();
				announce(`Export failed. ${info.error || ""}`, true);
				await nextTick();
				focusFinishedButton();
				break;
			case "cancelled":
				stop();
				announce("Export cancelled");
				await nextTick();
				focusFinishedButton();
				break;
		}
	}
	if (info.state == "recording") {
		const quarter = Math.floor(info.percent / 25);
		if (quarter > lastQuarter && quarter < 4) {
			lastQuarter = quarter;
			announce(`${info.percent} percent`);
		}
	}
}

function focusFinishedButton() {
	const el = document.getElementById("export_first_after");
	el?.focus();
}

function stop() {
	if (timer) clearInterval(timer);
	timer = null;
}

async function cancel() {
	if (!job.value) return;
	await fetch(`${apiServer}/api/export/cancel?id=${job.value.id}`, { method: "POST" }).catch(() => {});
	poll();
}

function showFile() {
	fetch(`${apiServer}/api/export/show?id=${job.value?.id || ""}`, { method: "POST" }).catch(() => {});
	announce("Opening the exports folder");
}

function close() {
	if (running()) {
		announce("The export is still running. Use the Cancel export button to stop it, or wait for it to finish.", true);
		return;
	}
	emit("close");
}

onMounted(start);
onUnmounted(() => {
	stop();
	// closing the dialog while exporting (eg. leaving the page) stops the export
	if (running()) cancel();
});
</script>

<template>
	<Popup class="export_popup" @close="close">
		<template #small-heading>{{ title }}</template>
		<template #large-heading>Export as MP4 video</template>
		<template v-if="startError">
			<p class="export_status" role="alert">Export didn't start: {{ startError }}</p>
			<div class="export_buttons">
				<Button id="export_first_after" primary @click="start">Try again</Button>
				<Button @click="emit('close')">Close</Button>
			</div>
		</template>
		<template v-else>
			<p class="export_status">{{ job?.message || "Starting" }}</p>
			<progress
				max="100"
				:value="job?.percent || 0"
				aria-label="Export progress"></progress>
			<template v-if="!job || running()">
				<p class="export_note">
					The video plays once, silently, in a small window to be recorded.
					It doesn't take focus, and your screen reader keeps working as normal.
				</p>
				<div class="export_buttons">
					<Button @click="cancel">Cancel export</Button>
				</div>
			</template>
			<template v-else-if="job.state == 'done'">
				<p class="export_note">
					Saved as {{ job.fileName }} in the exports folder.
					<template v-if="job.skippedSounds.length">
						These sounds couldn't be included: {{ job.skippedSounds.join(", ") }}.
					</template>
				</p>
				<div class="export_buttons">
					<Button id="export_first_after" primary @click="showFile">Open exports folder</Button>
					<Button @click="emit('close')">Close</Button>
				</div>
			</template>
			<template v-else>
				<p class="export_note" v-if="job.state == 'failed'">{{ job.error }}</p>
				<div class="export_buttons">
					<Button id="export_first_after" primary @click="start">Try again</Button>
					<Button @click="emit('close')">Close</Button>
				</div>
			</template>
		</template>
	</Popup>
</template>
