import { apiServer } from "../utils/AppInit";

class AppSettings {
	private static _instance:AppSettings;
	private settings:{};
	private settingsLoaded:boolean = false;

	static get instance() {
		if (!this._instance) {
			this._instance = new AppSettings();
		}
		return this._instance;
	}

	public async loadSettings() {
		if (!this.settingsLoaded) {
			const res = await fetch(`${apiServer}/api/settings/list`);
			this.settings = await res.json();
		}
		return this.settings;
	}

	async set(id:string, value:boolean|string) {
		const form = new FormData();
		form.append("setting", id);
		form.append("value", value.toString());
		const res = await fetch(`${apiServer}/api/settings/update`, {
			method: "POST",
			body: form
		});
		if (!res.ok) {
			throw new Error("Failed to save setting " + id);
		}
		// keep the local copy in sync so the new value is used right away.
		// the server turns "true" and "false" into booleans, so do the same
		const str = value.toString();
		this.settings[id] = str == "true" ? true : str == "false" ? false : value;
	}

	/**
	 * returns a setting value from id
	 * @param id setting id
	 * @returns setting value
	 */
	get(id:string): boolean | string {
		return this.settings[id];
	}
}

export default function useAppSettings() {
	return AppSettings.instance;
};
