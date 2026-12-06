<style lang="css">
.popup_container {
	background: #0e0e109d;
	animation: 0.1s popup_container_fade forwards ease-out;
	z-index: 9;
	display: flex;
	position: absolute;
	top: 0;
	left: 0;
	width: 100%;
	height: 100%;
}

.popup {
	border-radius: 3px;
	box-shadow: 0 2px 5px #0004;
	animation: 0.145s popup_flyDown forwards cubic-bezier(0, 1.1, 0.4, 0.96);
	overflow: hidden;
	display: flex;
	flex-direction: column;
	margin: auto;
	height: auto;
	max-height: calc(100% - 50px);
}
.popup .popup_head {
	background: #dbd9e4;
	/* border-bottom: 1px solid #c1bfce; */
	user-select: none;
	font-size: 20px;
	font-weight: 700;
	display: flex;
	margin: 0;
	padding: 6px 25px;
	height: 49px;
}
.popup .popup_head .btn {
	margin-top: 0;
	margin-bottom: 0;
}

.popup .popup_head .head_left {
	flex: 1;
}
.popup .popup_head .head_center {
	text-align: center;
}
.popup .popup_head .head_center .small {
	color: #84899a;
	font-size: 10px;
	display: block;
    line-height: 0;
    margin-top: 6px;
}
.popup .popup_head .head_center .main {
	font-size: 17px;
	font-weight: 700;
	margin: 0;
	line-height: inherit;
}
.popup .popup_head .head_right {
	text-align: right;
	flex: 1;
}

.popup .popup_head small {
	color: #bbb;
}

.popup .close_btn {
	background: #0000;
	border: none;
	color: #fff;
	cursor: pointer;
	font-size: 30px;
	position: absolute;
	top: 20px;
	right: 30px;
}

.popup .contents {
	background: hsl(252deg 16% 94%);
	overflow: auto;
	padding: 15px 25px;
}

.popup .popup_foot {
	background: #dbd9e4;
	/* border-top: 1px solid #c7c5d3; */
	display: flex;
	justify-content: flex-end;
	padding: 2px 20px;
	max-height: 56px;
}

html.dark .popup .popup_head,
html.dark .popup .popup_foot {
	background: hsl(250deg 11% 14%);
	border-color: hsl(247deg 11% 20%);
}
html.dark .popup .contents {
	background: hsl(250deg 11% 17%);
}


/**
popup animations
**/
@keyframes popup_container_fade {
	0% {
		opacity: 0.5;
	}
	100% {
		opacity: 1;
	}
}
@keyframes popup_flyDown {
	0% {
		transform: scale(0.85) translateY(-150px);
	}
	100% {
		transform: none;
	}
}
</style>

<script setup lang="ts">
/*
popup
 an accessible modal dialog:
 - announced as a dialog named after its large heading
 - focus moves into it when it opens and back to where it was when it closes
 - Tab and Shift+Tab stay inside the dialog
 - Escape emits `close`
 - the rest of the app is hidden from screen readers while it is open
*/
import {
	focusMainHeading,
	getFocusable,
	isTopModal,
	popModal,
	pushModal,
	uniqueId
} from "../utils/a11y";
import { nextTick, onMounted, onUnmounted, useTemplateRef, watch } from "vue";

const emit = defineEmits<{
	/** escape was pressed inside the dialog */
	close: []
}>();
const { class: classList, show = true } = defineProps<{
	class?: string,
	show?: boolean
}>();

const container = useTemplateRef<HTMLDivElement>("container");
const dialog = useTemplateRef<HTMLDivElement>("dialog");
const headingId = uniqueId("popup_heading");
const subheadingId = uniqueId("popup_subheading");
let returnFocusTo:HTMLElement | null = null;
let isOpen = false;
/*
the elements are kept here too, because template refs are already cleared
by the time onUnmounted runs, and closing needs them to un-hide the app
*/
let openContainer:HTMLElement | null = null;

function opened() {
	if (isOpen || !container.value) {
		return;
	}
	isOpen = true;
	openContainer = container.value;
	returnFocusTo = document.activeElement as HTMLElement | null;
	pushModal(openContainer);
	nextTick(() => {
		// give the contents a moment to render before picking a target
		setTimeout(() => {
			if (!dialog.value || !isOpen) {
				return;
			}
			if (dialog.value.contains(document.activeElement)) {
				return;
			}
			const focusable = getFocusable(dialog.value);
			// prefer something in the contents over header buttons like "exit"
			const contents = dialog.value.querySelector<HTMLElement>(".contents");
			const inContents = focusable.find((el) => contents?.contains(el));
			const target = inContents ?? focusable[0] ?? dialog.value;
			target.focus();
		}, 50);
	});
}

function closed() {
	if (!isOpen || !openContainer) {
		return;
	}
	isOpen = false;
	popModal(openContainer);
	openContainer = null;
	const target = returnFocusTo;
	returnFocusTo = null;
	setTimeout(() => {
		if (target && document.body.contains(target) && target != document.body) {
			target.focus();
		} else {
			focusMainHeading();
		}
	}, 30);
}

/**
 * keeps tab focus inside the dialog, handles escape
 */
function dialog_keydown(e:KeyboardEvent) {
	if (!container.value || !isTopModal(container.value)) {
		return;
	}
	if (e.key == "Escape") {
		emit("close");
		return;
	}
	if (e.key != "Tab" || !dialog.value) {
		return;
	}
	const focusable = getFocusable(dialog.value);
	if (focusable.length == 0) {
		e.preventDefault();
		dialog.value.focus();
		return;
	}
	const first = focusable[0];
	const last = focusable[focusable.length - 1];
	const active = document.activeElement;
	if (e.shiftKey && (active == first || active == dialog.value)) {
		e.preventDefault();
		last.focus();
	} else if (!e.shiftKey && active == last) {
		e.preventDefault();
		first.focus();
	}
}

watch(() => show, (newShow) => {
	if (newShow !== false) {
		opened();
	} else {
		closed();
	}
});
onMounted(() => {
	if (show !== false) {
		opened();
	}
});
onUnmounted(closed);
</script>

<template>
	<div>
		<Teleport to="body">
			<div
				class="popup_container"
				:class="classList"
				ref="container"
				v-show="typeof show != undefined ? show !== false : true">
				<div
					class="popup"
					ref="dialog"
					role="dialog"
					aria-modal="true"
					tabindex="-1"
					:aria-labelledby="headingId"
					:aria-describedby="$slots['small-heading'] ? subheadingId : undefined"
					@keydown="dialog_keydown">
					<div class="popup_head">
						<div class="head_left"></div>
						<div class="head_center">
							<span class="small" :id="subheadingId"><slot name=small-heading></slot></span>
							<h2 class="main" :id="headingId"><slot name="large-heading"></slot></h2>
						</div>
						<div class="head_right"><slot name="head-right"></slot></div>
					</div>
					<div class="contents"><slot></slot></div>
					<div class="popup_foot">
						<slot name="foot"></slot>
					</div>
				</div>
			</div>
		</Teleport>
	</div>
</template>
