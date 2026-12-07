import { createMemoryHistory, createRouter } from "vue-router";
import type { RouteRecordRaw } from "vue-router";
import { focusMainHeading } from "./utils/a11y";

const AccessibleCharacterView = () => import("./routes/AccessibleCharacterView.vue");
const AccessibleEditorView = () => import("./routes/AccessibleEditorView.vue");
const DefaultLayout = () => import("./DefaultLayout.vue");
const Error404View = () => import("./routes/Error404View.vue");
const PlayerView = () => import("./routes/PlayerView.vue");
const StudioView = () => import("./routes/StudioView.vue");
const UserCharacters = () => import("./routes/UserCharacters.vue");
const UserMovies = () => import("./routes/UserMovies.vue");
const UserStudioAssets = () => import("./routes/UserStudioAssets.vue");

const routes:RouteRecordRaw[] = [
	{
		path: "/",
		redirect: {
			name: "movie_list"
		}
	},
	{
		path: "/assets",
		component: DefaultLayout,
		children: [
			{ path:"", component:UserStudioAssets },
		],
		meta: {
			title: "Your Library"
		},
	},
	{
		// the screen reader friendly character creator
		path: "/characters/accessible/:ccThemeId?",
		component: AccessibleCharacterView,
		meta: {
			title: "Accessible Character Creator",
			// choosing a style updates the optional theme parameter in place
			keepFocusOnParamChange: true,
		},
	},
	{
		path: "/characters/:themeId?",
		component: DefaultLayout,
		children: [
			{
				name: "cc_page",
				path: "",
				component: UserCharacters
			},
		],
		meta: {
			title: "Characters"
		},
	},
	{
		// the screen reader friendly editor. no id = new video
		path: "/movies/accessible/:movieId?",
		component: AccessibleEditorView,
		meta: {
			title: "Accessible Video Editor"
		},
	},
	{
		path: "/movies/:folderId?",
		component: DefaultLayout,
		children: [
			{ 
				name: "movie_list",
				path: "",
				component: UserMovies,
			},
		],
		meta: {
			title: "Videos"
		},
	},
	{
		path: "/movies/create/:themeId?",
		component: StudioView,
		meta: {
			title: "Video Editor"
		},
	},
	{
		path: "/movies/edit/:movieId?",
		component: StudioView,
		meta: {
			title: "Video Editor"
		},
	},
	{
		path: "/movies/play/:movieId",
		component: PlayerView,
		meta: {
			title: "Video Player"
		},
	},
	{
		path: "/starters",
		component: DefaultLayout,
		children: [
			{
				name: "starter_list",
				path: "",
				component: UserMovies,
			},
		],
		meta: {
			title: "Starters"
		},
	},
	{
		path: "/:pathMatch(.*)*",
		component: DefaultLayout,
		children: [
			{ path:"", component:Error404View },
		],
		meta: {
			title: "404: Page Not Found"
		}
	}
];
const router = createRouter({
	history: createMemoryHistory(),
	routes,
});
router.beforeEach((to) => {
	const title = to.meta.title as string;
	const titleBase = "Wrapper: Offline";
	if (title) {
		document.title = `${title} - ${titleBase}`;
	} else {
		document.title = titleBase;
	}
});
/*
the app is a single page, so screen readers aren't told when the "page"
changes. after each navigation, move focus to the new page's heading so it
gets read out, the same way a full page load would.
*/
let firstNavigation = true;
router.afterEach((to, from) => {
	if (firstNavigation) {
		firstNavigation = false;
		return;
	}
	if (to.path == from.path) {
		return;
	}
	/*
	choosing a character style only changes the page's optional parameter
	(:ccThemeId) on the same route record. the menu the user is choosing from
	is still open, so moving focus to the heading would yank it away mid-choice.
	only pages that opt in (meta.keepFocusOnParamChange) skip focus for this.
	*/
	if (to.meta.keepFocusOnParamChange &&
		to.matched.length == from.matched.length &&
		to.matched.every((record, i) => record === from.matched[i])) {
		return;
	}
	// wait for the new route's components to render
	setTimeout(focusMainHeading, 150);
});

export default router;
