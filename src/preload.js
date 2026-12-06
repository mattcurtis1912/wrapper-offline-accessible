const { contextBridge, ipcRenderer } = require("electron/renderer");

contextBridge.exposeInMainWorld("appWindow", {
	openDiscord: () => ipcRenderer.send("open-discord"),
	openFAQ: () => ipcRenderer.send("open-faq"),
	openGitHub: () => ipcRenderer.send("open-github"),
	openDataFolder: () => ipcRenderer.send("open-data-folder"),

	/* video editor keyboard shortcuts (handled in the main process) */
	/** tells the main process whether the video editor is open */
	setStudioActive: (active) => ipcRenderer.send("studio-active", !!active),
	/** asks to leave the video editor, the main process confirms first */
	requestExitEditor: () => ipcRenderer.send("request-exit-editor"),
	/** shows the list of keyboard shortcuts */
	showShortcutHelp: () => ipcRenderer.send("show-shortcut-help"),
	/**
	 * listens for shortcuts the main process caught
	 * @param {(name:string) => void} cb
	 * @returns {() => void} call to stop listening
	 */
	onShortcut: (cb) => {
		const handler = (_e, name) => cb(name);
		ipcRenderer.on("shortcut", handler);
		return () => ipcRenderer.removeListener("shortcut", handler);
	},
});
