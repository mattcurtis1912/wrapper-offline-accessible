<style lang="css">
.dropdown_item {
	background: none;
	border: none;
	color: #232323;
	border-radius: 1px;
	font: inherit;
	text-align: left;
	text-decoration: none;
	display: block;
	line-height: 16px;
	font-size: 15px;
	margin: 0 4px;
	padding: 6px 15px;
	width: calc(100% - 8px);
	white-space: nowrap;
}
.dropdown_item:hover,
.dropdown_item:focus {
	background: #5db8a7;
	color: #fff;
	cursor: pointer;
}
/* a non-interactive item, used to hold controls like sliders */
div.dropdown_item:hover,
div.dropdown_item:focus {
	background: none;
	color: inherit;
	cursor: default;
}
</style>

<script setup lang="ts">
/*
a menu item. focus is moved between items with the arrow keys by the
parent dropdown, so items are taken out of the tab order (tabindex -1).
pass `plain` to hold other controls instead of being a menu item.
*/
defineProps<{
	value?: any,
	name?: string,
	plain?: boolean,
}>();
</script>

<template>
	<div v-if="plain" class="dropdown_item">
		<slot></slot>
	</div>
	<button v-else type="button" role="menuitem" tabindex="-1" class="dropdown_item">
		<slot></slot>
	</button>
</template>
