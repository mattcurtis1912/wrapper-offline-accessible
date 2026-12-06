<style lang="css">
.dropdown {
	position: relative;
}
/* the toggle is a real button, but shouldn't look like one */
.dropdown .dropdown_toggle {
	background: none;
	border: none;
	color: inherit;
	font: inherit;
	text-align: inherit;
	display: block;
	margin: 0;
	padding: 0;
	width: 100%;
}
.dropdown .dropdown_toggle:hover {
	cursor: pointer;
}
.dropdown .dropdown_content {
	background: #fcfcfd;
	border: 1px solid #a09f9f;
	box-shadow: 0 2px 6px #0006;
	border-radius: 4px;
	z-index: 10;
	position: absolute;
	padding: 5px 0;
	margin: -1px 0 0 5px;
}
.dropdown.right .dropdown_content {
	right: 0;
}
/* fade in with a css animation; hiding is instant so the menu can never
   linger on screen after it's closed */
.dropdown .dropdown_content {
	animation: dropdown_fade 300ms linear;
}
@keyframes dropdown_fade {
	from { opacity: 0; }
	to { opacity: 1; }
}
</style>

<script setup lang="ts">
/*
dropdown
 by default this is an accessible menu button (WAI-ARIA menu button pattern).
 note: aria-haspopup is left off on purpose. chromium 87 (the version this
 app's electron uses) reports a button with aria-haspopup as a combo box,
 which NVDA then reads as "combo box". without it NVDA says "button,
 collapsed" and announces the menu once it opens.
 - Enter, Space or Down Arrow opens the menu and focuses the first item
 - Up/Down Arrow, Home and End move between items, letters jump to an item
 - Escape closes the menu and returns focus to the button
 with `menu` set to false it is a plain disclosure (for things like sliders)
*/
import { nextTick, onUnmounted, ref, useTemplateRef } from "vue";
import { uniqueId } from "../../utils/a11y";

const props = withDefaults(defineProps<{
	openWithHover?: boolean,
	align?: "left" | "right",
	/** accessible name for the toggle button, if its contents aren't enough */
	label?: string,
	/** false makes this a disclosure instead of a menu */
	menu?: boolean,
}>(), {
	menu: true,
});

const container = useTemplateRef<HTMLDivElement>("container");
const toggle = useTemplateRef<HTMLButtonElement>("toggle");
const content = useTemplateRef<HTMLDivElement>("content");
const showDropdown = ref(false);
const toggleId = uniqueId("dropdown_toggle");
const contentId = uniqueId("dropdown_content");

/**
 * returns the menu items in order
 */
function items(): HTMLElement[] {
	if (!content.value) {
		return [];
	}
	return Array.from(content.value.querySelectorAll<HTMLElement>("[role=menuitem]"));
}

function focusItem(index:number) {
	const list = items();
	if (list.length == 0) {
		return;
	}
	const wrapped = (index + list.length) % list.length;
	list[wrapped].focus();
}

function open(focus?:"first" | "last") {
	showDropdown.value = true;
	setTimeout(() => {
		window.addEventListener("click", windowClick);
	}, 15);
	if (focus && props.menu) {
		nextTick(() => focusItem(focus == "first" ? 0 : -1));
	}
}

function close(returnFocus = false) {
	window.removeEventListener("click", windowClick);
	showDropdown.value = false;
	if (returnFocus) {
		toggle.value?.focus();
	}
}

/**
 * closes the dropdown when the user clicks somewhere else
 * menus also close when an item is chosen
 */
function windowClick(e:MouseEvent) {
	const target = e.target as Node;
	if (toggle.value?.contains(target)) {
		return;
	}
	if (!props.menu && container.value?.contains(target)) {
		return;
	}
	close();
}

function toggle_click(e:MouseEvent) {
	if (showDropdown.value) {
		close();
		return;
	}
	// detail is 0 when the click came from the keyboard (enter/space)
	open(e.detail == 0 ? "first" : undefined);
}

function toggle_mouseover() {
	if (props.openWithHover && !showDropdown.value) {
		open();
	}
}

function toggle_keydown(e:KeyboardEvent) {
	switch (e.key) {
		case "ArrowDown":
			e.preventDefault();
			open("first");
			break;
		case "ArrowUp":
			e.preventDefault();
			open("last");
			break;
		case "Escape":
			if (showDropdown.value) {
				e.preventDefault();
				e.stopPropagation();
				close(true);
			}
			break;
	}
}

function content_keydown(e:KeyboardEvent) {
	if (e.key == "Escape") {
		e.preventDefault();
		e.stopPropagation();
		close(true);
		return;
	}
	if (!props.menu) {
		return;
	}
	const list = items();
	const current = list.indexOf(document.activeElement as HTMLElement);
	switch (e.key) {
		case "ArrowDown":
			e.preventDefault();
			focusItem(current + 1);
			break;
		case "ArrowUp":
			e.preventDefault();
			focusItem(current - 1);
			break;
		case "Home":
			e.preventDefault();
			focusItem(0);
			break;
		case "End":
			e.preventDefault();
			focusItem(-1);
			break;
		case "Tab":
			close();
			break;
		default: {
			// type a letter to jump to the next item starting with it
			if (e.key.length != 1 || e.ctrlKey || e.altKey || e.metaKey) {
				return;
			}
			const letter = e.key.toLowerCase();
			for (let i = 1; i <= list.length; i++) {
				const item = list[(current + i) % list.length];
				if ((item.textContent || "").trim().toLowerCase().startsWith(letter)) {
					item.focus();
					break;
				}
			}
		}
	}
}

/**
 * close when focus moves outside the dropdown
 */
function container_focusout(e:FocusEvent) {
	const next = e.relatedTarget as Node | null;
	if (!showDropdown.value || !next) {
		return;
	}
	if (!container.value?.contains(next)) {
		close();
	}
}

onUnmounted(() => {
	window.removeEventListener("click", windowClick);
});

defineExpose({ open, close });
</script>

<template>
	<div
		:class="{dropdown:true, right:align == 'right'}"
		ref="container"
		@focusout="container_focusout">
		<button
			type="button"
			class="dropdown_toggle"
			ref="toggle"
			:id="toggleId"
			:aria-label="label"
			:aria-expanded="showDropdown ? 'true' : 'false'"
			:aria-controls="contentId"
			@click="toggle_click"
			@mouseover="toggle_mouseover"
			@keydown="toggle_keydown">
			<slot name="toggle">what</slot>
		</button>
		<div
			class="dropdown_content"
			v-show="showDropdown"
			ref="content"
			:id="contentId"
			:role="menu ? 'menu' : undefined"
			:aria-labelledby="toggleId"
			@keydown="content_keydown">
			<slot></slot>
		</div>
	</div>
</template>
