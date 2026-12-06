import App from "./App.vue";
import { createApp } from "vue";
import { initAnnouncer } from "./utils/a11y";
import router from "./router";
import useAppSettings from "./composables/useAppSettings";

// live regions must exist before anything is announced
initAnnouncer();

const appSettings = useAppSettings();
appSettings.loadSettings().then(() => {
	const app = createApp(App);
	app.use(router);
	app.mount("#app");
});
