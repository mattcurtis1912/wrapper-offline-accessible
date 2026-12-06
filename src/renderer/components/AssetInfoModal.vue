<style>
.popup_container.asset_preview .contents {
	min-width: 400px;
	max-width: 450px;
}
.asset_info {
	display: flex;
}
/* asset preview */
.asset_info .asset_info_left {
	flex-shrink: 0;
	margin-right: 8px;
	width: 160px;
	height: 170px;
}
.asset_info .asset_info_left .image_container {
	user-select: none;
	display: block;
	width: 160px;
	height: 170px;
}
/* information column */
.asset_info .asset_info_right h3 {
	margin: 0 0 4px 3px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	width: 250px;
}
.asset_info .asset_info_right .title_input {
	font: inherit;
	font-weight: bold;
	margin: 0 0 4px 3px;
	padding: 2px 4px;
	width: 250px;
}
.asset_info .asset_info_right table {
	margin: 0 0 4px;
}
.asset_info .asset_info_right table tr>td {
	padding: 1px 6px;
}
.asset_info .asset_info_right table tr>td:nth-child(1) {
	font-weight: bold;
	text-align: right;
	padding-right: 4px;
	min-width: 60px;
}
.asset_info .asset_info_right table tr>td:nth-child(2) {
	padding-left: 4px;
}
.asset_info .asset_info_right table tr>td:hover {
	background: #e3e2e9;
	cursor: default;
}
</style>

<script setup lang="ts">
import { apiServer } from "../utils/AppInit";
import { Asset } from "../interfaces/Asset";
import AssetImage from "./AssetImage.vue";
import Button from "./controls/Button.vue";
import { flattenAssetType } from "../utils/flattenAssetType";
import { formatDur } from "../utils/formatDur";
import locale from "../locale/en_US";
import Popup from "./Popup.vue";
import { announce, uniqueId } from "../utils/a11y";
import { nextTick, ref, useTemplateRef } from "vue";

const emit = defineEmits<{
	closeClicked: [],
	update: [Partial<Asset>]
}>();

let popupKey = ref("ok");
const props = defineProps<{
	asset: Asset
}>();
const isConfirmCancel = ref(false);
const isEditing = ref(false);
const titleInput = useTemplateRef<HTMLInputElement>("title_input");
const titleInputId = uniqueId("asset_title");
const draftTitle = ref(props.asset.title);

/**
 * switches to edit mode and focuses the name field
 */
function startEditing() {
	draftTitle.value = props.asset.title;
	isEditing.value = true;
	nextTick(() => titleInput.value?.focus());
}

const keepEditingBtn = useTemplateRef<{ $el:HTMLElement }>("keep_editing_btn");
const renameBtn = useTemplateRef<{ $el:HTMLElement }>("rename_btn");

/**
 * asks the user to confirm throwing away their edits
 */
function askCancel() {
	isConfirmCancel.value = true;
	nextTick(() => keepEditingBtn.value?.$el.focus());
}

/**
 * puts focus back on the rename button once editing is over,
 * the button the user pressed no longer exists
 */
function focusRename() {
	nextTick(() => renameBtn.value?.$el.focus());
}

/**
 * escape inside the dialog: back out of whatever step we're on
 */
function popup_close() {
	if (isConfirmCancel.value) {
		confirmCancel(false);
	} else if (isEditing.value) {
		askCancel();
	} else {
		emit("closeClicked");
	}
}

/**
 * flattens the props type and returns its name
 * type: prop, subtype: video -> Video
 */
function flattenedTypeName() {
	const flatType = flattenAssetType(
		props.asset.type,
		props.asset.subtype,
		props.asset.ptype
	);
	return locale.asset.flat_type_map[flatType];
}

function confirmCancel(response:boolean) {
	isConfirmCancel.value = false;
	if (response) {
		isEditing.value = false;
		draftTitle.value = props.asset.title;
		announce("Changes discarded");
		focusRename();
	} else {
		nextTick(() => titleInput.value?.focus());
	}
}

/**
 * called when the finish editing button is clicked
 */
function editFinished() {
	const title = draftTitle.value.trim();
	if (title.length == 0) {
		announce("The name can't be empty", true);
		titleInput.value?.focus();
		return;
	}
	isEditing.value = false;
	focusRename();
	updateAssetInfo({ title });
}

async function updateAssetInfo(newInfo:Partial<Asset>) {
	try {
		const res = await fetch(apiServer + "/api_v2/asset/update/", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				data: {
					id: props.asset.id,
					title: newInfo.title,
				}
			})
		});
		if (!res.ok) {
			throw new Error(res.statusText);
		}
	} catch (e) {
		announce("Could not rename the asset", true);
		return;
	}
	emit("update", newInfo);
	announce(`Renamed to ${newInfo.title}`);
}
</script>

<template>
	<Popup :key="popupKey" class="asset_preview" @close="popup_close">
		<template #small-heading>Your Library</template>
		<template #large-heading>Asset information</template>

		<div v-show="!isConfirmCancel" class="asset_info">
			<div class="asset_info_left">
				<AssetImage class="image_container" :asset="asset" playable/>
			</div>
			<div class="asset_info_right">
				<template v-if="isEditing">
					<label :for="titleInputId" class="sr-only">Asset name</label>
					<input
						:id="titleInputId"
						ref="title_input"
						class="title_input"
						type="text"
						v-model="draftTitle"
						@keydown.enter.prevent="editFinished"/>
				</template>
				<h3 v-else :title="asset.title.length > 25 ? asset.title : ''">
					{{ asset.title }}
				</h3>
				<table>
					<tbody>
						<tr>
							<td>ID:</td>
							<td>{{ asset.id }}</td>
						</tr>
						<tr>
							<td>Type:</td>
							<td>{{ flattenedTypeName() }}</td>
						</tr>
						<tr v-if="asset.type == 'sound'">
							<td>Duration:</td>
							<td>{{ formatDur(asset.duration) }}</td>
						</tr>
						<template v-if="asset.subtype == 'video'">
							<tr>
								<td>Width:</td>
								<td>{{ asset.width }}px</td>
							</tr>
							<tr>
								<td>Height:</td>
								<td>{{ asset.height }}px</td>
							</tr>
						</template>
					</tbody>
				</table>
			</div>
		</div>
		<div v-show="isConfirmCancel" class="confirm_cancel" role="alert">
			<h3>Cancel edit</h3>
			<p>Are you sure you would like to cancel your pending changes?<br/>
				They will not be saved!</p>
		</div>

		<template #foot>
			<template v-if="isConfirmCancel">
				<Button @click="confirmCancel(true)">Yes, discard changes</Button>
				<Button primary ref="keep_editing_btn" @click="confirmCancel(false)">No, keep editing</Button>
			</template>
			<template v-else-if="isEditing">
				<Button @click="askCancel">Cancel</Button>
				<Button primary @click="editFinished">Save changes</Button>
			</template>
			<template v-else>
				<Button ref="rename_btn" @click="startEditing">Rename</Button>
				<Button primary @click="$emit('closeClicked')">Close</Button>
			</template>
		</template>
	</Popup>
</template>
