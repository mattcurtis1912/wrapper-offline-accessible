/*
Wrapper: Offline
License: MIT
*/

const env = Object.assign(process.env, require("../../env.json"), require("../../config.json"));

import { app, BrowserWindow, dialog, Menu, shell, ipcMain } from "electron";
import { createWriteStream } from "fs";
import Directories from "./storage/directories";
import { join } from "path";
import settings from "./storage/settings";
import { startAll } from "./server/index";

const IS_DEV = app.commandLine.getSwitchValue("dev").length > 0;

startAll();

/*
log files
*/
if (settings.saveLogFiles) {
	const filePath = join(Directories.log, new Date().valueOf() + ".txt");
	const writeStream = createWriteStream(filePath);
	console.log = console.error = console.warn = function (c) {
		writeStream.write(c + "\n");
		process.stdout.write(c + "\n");
	};
	process.on("exit", () => {
		console.log("Exiting...");
		writeStream.close();
	});
}

/*
load flash player
*/
let pluginName:string;
switch (process.platform) {
	case "win32": {
		pluginName = "../resources/extensions/pepflashplayer.dll";
		break;
	}
	case "darwin": {
		pluginName = "../resources/extensions/PepperFlashPlayer.plugin";
		break;
	}
	case "linux": {
		pluginName = "../resources/extensions/libpepflashplayer.so";
		app.commandLine.appendSwitch("no-sandbox");
		break;
	}
	default: {
		throw new Error("You are running Wrapper: Offline on an unsupported platform.");
	}
}
app.commandLine.appendSwitch("ppapi-flash-path", join(__dirname, pluginName));
app.commandLine.appendSwitch("ppapi-flash-version", "32.0.0.371");

app.commandLine.appendSwitch("disable-http-cache");
// the mp4 exporter records the player in a small window. keep that window
// painting even when other windows cover it
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

let mainWindow:BrowserWindow;
let root:string;
const createWindow = () => {
	mainWindow = new BrowserWindow({
		width: 1200,
		height: 700,
		title: "Wrapper: Offline",
		icon: join(__dirname, "app/favicon.ico"),
		webPreferences: {
			preload: join(__dirname, "preload.js"),
			plugins: true,
			contextIsolation: true
		}
	});
	setMenuBar(mainWindow);
	setupKeyboardShortcuts(mainWindow);

	ipcMain.on("exit", () => process.exit(0));
	ipcMain.on("open-discord", openDiscord);
	ipcMain.on("open-faq", openFaq);
	ipcMain.on("open-github", openGitHub);
	ipcMain.on("open-data-folder", openDataFolder);

	let host:string, port:string;
	if (IS_DEV) {
		host = app.commandLine.getSwitchValue("host");
		port = app.commandLine.getSwitchValue("port");
	} else {
		host = process.env.API_SERVER_HOST;
		port = process.env.API_SERVER_PORT;
	}
	root = `${host}:${port}`;
	mainWindow.loadURL(root);
	mainWindow.on("closed", () => process.exit(0));
};

async function openDiscord() {
	await shell.openExternal("https://discord.gg/Kf7BzSw");
}
async function openFaq() {
	await shell.openExternal("https://github.com/wrapper-offline/wrapper-offline/wiki/FAQ");
}
async function openGitHub() {
	await shell.openExternal("https://github.com/wrapper-offline/wrapper-offline");
}
async function openDataFolder() {
	await shell.openPath(Directories.userData);
}

app.whenReady().then(() => {
	setTimeout(createWindow, 2000);

	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) {
			createWindow();
		}
	});
	
});
app.on("window-all-closed", () => {
	if (process.platform !== "darwin") app.quit();
});

/*
keyboard shortcuts that must always work
 the flash plugin swallows every key while it has focus (even alt+f4), so
 these are caught here in the main process, before the page or flash ever
 sees them. confirmations use native windows message boxes, which screen
 readers read reliably and which still work if flash freezes.
*/
let studioActive = false;

const SHORTCUT_HELP = [
	"Keyboard shortcuts that work everywhere, even inside the Flash video editor:",
	"",
	"Alt+F4: close Wrapper: Offline.",
	"Ctrl+Shift+E: exit the video editor and go back to your videos.",
	"F6: move between the Flash video editor and the video editor toolbar.",
	"Ctrl+Shift+H: show this list.",
].join("\n");

function confirmBox(win:BrowserWindow, message:string, detail:string, okLabel:string): boolean {
	const choice = dialog.showMessageBoxSync(win, {
		type: "question",
		title: "Wrapper: Offline",
		message,
		detail,
		buttons: [okLabel, "Cancel"],
		defaultId: 1,
		cancelId: 1,
		noLink: true,
	});
	return choice == 0;
}

function exitEditor(win:BrowserWindow) {
	if (!studioActive) {
		return;
	}
	const ok = confirmBox(win,
		"Exit the video editor?",
		"Any changes you haven't saved will be lost.",
		"Exit video editor");
	if (ok) {
		win.webContents.send("shortcut", "exit-editor");
	}
}

function closeApp(win:BrowserWindow) {
	if (studioActive) {
		const ok = confirmBox(win,
			"Close Wrapper: Offline?",
			"You're in the video editor. Any changes you haven't saved will be lost.",
			"Close");
		if (!ok) {
			return;
		}
	}
	win.close();
}

function setupKeyboardShortcuts(win:BrowserWindow) {
	ipcMain.on("studio-active", (_e, active:boolean) => {
		studioActive = !!active;
	});
	ipcMain.on("request-exit-editor", () => exitEditor(win));
	ipcMain.on("show-shortcut-help", () => {
		dialog.showMessageBoxSync(win, {
			type: "info",
			title: "Keyboard shortcuts",
			message: "Keyboard shortcuts",
			detail: SHORTCUT_HELP,
			buttons: ["OK"],
			noLink: true,
		});
	});

	win.webContents.on("before-input-event", (event, input) => {
		if (input.type != "keyDown") {
			return;
		}
		const key = input.key.toLowerCase();
		const ctrl = input.control || input.meta;
		const onlyAlt = input.alt && !ctrl && !input.shift;
		const ctrlShift = ctrl && input.shift && !input.alt;
		const noMods = !input.alt && !ctrl && !input.shift;

		if (onlyAlt && key == "f4") {
			event.preventDefault();
			closeApp(win);
		} else if (ctrlShift && key == "e") {
			event.preventDefault();
			exitEditor(win);
		} else if (ctrlShift && key == "h") {
			event.preventDefault();
			ipcMain.emit("show-shortcut-help");
		} else if (noMods && key == "f6" && studioActive) {
			event.preventDefault();
			win.webContents.send("shortcut", "toggle-editor-focus");
		}
	});
}

function setMenuBar(mainWindow:BrowserWindow) {
	mainWindow.setAutoHideMenuBar(settings.hideNavbar);
	Menu.setApplicationMenu(Menu.buildFromTemplate([
		{
			label: "Home",
			click: () => {
				mainWindow.loadURL(root);
			}
		},
		{
			label: "View",
			submenu: [
				{ type: "separator" },
				{ role: "zoomIn" },
				{ role: "zoomOut" },
				{ role: "resetZoom" },
				{ type: "separator" },
				{ role: "toggleDevTools" },
				{ role: "reload" },
				{ role: "forceReload" },
				{ type: "separator" },
				{ role: "minimize" },
				...(process.platform == "darwin" ? 
					[
						{ role: "front" },
						{ type: "separator" },
						{ role: "window" }
					] as ({ role: "front" } |
						{ type: "separator" } |
						{ role: "window" })[] : 
					[
						{ role: "close" } as { role: "close" }
					]),
			]
		},
		{
			role: "help",
			submenu: [
				{
					label: "Discord",
					click: openDiscord
				},
				{
					label: "FAQ",
					click: openFaq
				},
				{
					label: "GitHub",
					click: openGitHub
				}
			]
		}
	]));
}
