<style lang="css">
.app_setting {
	border-bottom: 1px solid #bbb;
	user-select: none;
	display: flex;
	justify-content: space-between;
	margin: auto;
	padding: 0 0 12px;
	margin-bottom: 11px;
}
.app_setting h3 {
	margin: 0;
	font-size: 15px;
}
.app_setting h3 label {
	cursor: inherit;
}
.app_setting p {
	color: #5d6878;
	margin: 0;
	font-size: 13px;
}

.app_setting.binary {
	cursor: pointer;
}

.app_setting:last-of-type {
	border: none;
}

html.dark .app_setting {
	border-color: #313041;
}
html.dark .app_setting p {
	color: #a3a7ae;
}
</style>

<script setup lang="ts">
/*
a single setting with a title, description and a checkbox or select box.
the control is labelled by the title and described by the description, so
NVDA reads eg. "Dark mode, checkbox, not checked, Does not apply in the
video editor or the character creator."
*/
import { announce, uniqueId } from "../../utils/a11y";
import { ref, toValue, useTemplateRef } from "vue";
import useAppSettings from "../../composables/useAppSettings";
import useLocalSettings from "../../composables/useLocalSettings";

const props = defineProps<{
	id: string,
	binary?: boolean,
	local?: boolean,
	options?: Record<string, string>,
}>();

const appSettings = useAppSettings();
const localSettings = useLocalSettings();
const value = ref<boolean | string>();
const controlId = uniqueId(`setting_${props.id}`);
const descId = uniqueId(`setting_${props.id}_desc`);
const checkbox = useTemplateRef<HTMLInputElement>("checkbox");

if (props.local) {
	value.value = localSettings[props.id];
} else {
	value.value = appSettings.get(props.id);
}

/**
 * clicking anywhere on a checkbox setting toggles it, like before.
 * clicks on the checkbox or its label already toggle it natively
 */
function settingClicked(e:MouseEvent) {
	if (!props.binary || !checkbox.value) {
		return;
	}
	const target = e.target as HTMLElement;
	if (target == checkbox.value || target.closest("label")) {
		return;
	}
	checkbox.value.click();
}

function checkbox_change(e:Event) {
	const target = e.currentTarget as HTMLInputElement;
	value.value = target.checked;
	set(toValue(value).toString());
}

function optionSelected(e:Event) {
	const target = e.currentTarget as HTMLSelectElement;
	value.value = target.value;
	set(toValue(value).toString());
}

/**
 * new setting
 * @param strValue value to set to
 */
async function set(strValue:string) {
	let value = props.binary ? strValue == "true" : strValue;
	if (props.local) {
		if (props.id == "darkMode") {
			if (value == true) {
				document.documentElement.classList.add("dark");
			} else {
				document.documentElement.classList.remove("dark");
			}
		}
		localSettings[props.id] = value;
		return;
	}
	try {
		await appSettings.set(props.id, value);
	} catch (e) {
		announce("Could not save the setting", true);
	}
}
</script>

<template>
	<div class="app_setting" :class="{ binary: props.binary }" @click="settingClicked">
		<div class="setting_info">
			<h3 part="h3"><label :for="controlId"><slot name="title"></slot></label></h3>
			<p part="p" :id="descId"><slot name="description"></slot></p>
		</div>
		<input
			v-if="props.binary"
			:id="controlId"
			ref="checkbox"
			class="setting"
			type="checkbox"
			:aria-describedby="$slots.description ? descId : undefined"
			:checked="Boolean(value) == true"
			@change="checkbox_change"/>
		<select
			v-if="!props.binary"
			:id="controlId"
			class="setting"
			:aria-describedby="$slots.description ? descId : undefined"
			@change="optionSelected">
			<option v-for="(option, id) in props.options" :value="id" :selected="value?.toString() == id">
				{{ option }}
			</option>
		</select>
	</div>
</template>
