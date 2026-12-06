/*
accessibility helpers
 shared tools for screen reader announcements, focus management and modal
 dialogs. used throughout the renderer so NVDA, JAWS and Narrator users get
 the same information sighted users get from the screen.
*/

let politeRegion:HTMLDivElement | null = null;
let assertiveRegion:HTMLDivElement | null = null;

/**
 * creates an offscreen live region and attaches it to the body
 * @param politeness aria-live value
 */
function createRegion(politeness:"polite" | "assertive"): HTMLDivElement {
	const region = document.createElement("div");
	region.className = "sr-only";
	region.setAttribute("aria-live", politeness);
	region.setAttribute("aria-atomic", "true");
	if (politeness == "assertive") {
		region.setAttribute("role", "alert");
	} else {
		region.setAttribute("role", "status");
	}
	document.body.appendChild(region);
	return region;
}

/**
 * creates the live regions; called once on app startup so they exist in the
 * accessibility tree before the first announcement (screen readers ignore
 * regions that are created and filled at the same time)
 */
export function initAnnouncer() {
	if (!politeRegion) {
		politeRegion = createRegion("polite");
	}
	if (!assertiveRegion) {
		assertiveRegion = createRegion("assertive");
	}
}

let clearTimer:number | undefined;

/**
 * speaks a message through the user's screen reader
 * @param message text to announce
 * @param assertive interrupt whatever is being read (use for errors)
 */
export function announce(message:string, assertive = false) {
	initAnnouncer();
	const region = assertive ? assertiveRegion! : politeRegion!;
	// clear first so the same message twice in a row is still announced
	region.textContent = "";
	window.clearTimeout(clearTimer);
	window.setTimeout(() => {
		region.textContent = message;
		clearTimer = window.setTimeout(() => {
			region.textContent = "";
		}, 7000);
	}, 60);
}

/**
 * moves focus to the page's main heading, used after navigation
 * or when the focused element is removed (deleting a list entry)
 */
export function focusMainHeading() {
	// never pull focus out of an open dialog (eg. the theme selector that
	// opens on top of the video editor page)
	if (modalStack.length > 0) {
		return;
	}
	const heading = document.querySelector<HTMLElement>("#app h1");
	if (!heading) {
		return;
	}
	if (!heading.hasAttribute("tabindex")) {
		heading.setAttribute("tabindex", "-1");
	}
	heading.focus();
}

/** selector for everything a keyboard user can tab to */
export const FOCUSABLE_SELECTOR = [
	"a[href]",
	"area[href]",
	"button:not([disabled])",
	"input:not([disabled]):not([type=hidden])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	"object",
	"embed",
	"iframe",
	"[contenteditable=true]",
	"[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * returns all visible, tabbable elements inside a container
 * @param container element to search
 */
export function getFocusable(container:HTMLElement): HTMLElement[] {
	const elems = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
	return elems.filter((el) => {
		if (el.closest("[inert], [aria-hidden=true]")) {
			return false;
		}
		const style = window.getComputedStyle(el);
		if (style.visibility == "hidden" || style.display == "none") {
			return false;
		}
		// elements inside display:none parents have no client rects
		return el.getClientRects().length > 0;
	});
}

let idCounter = 0;
/**
 * creates an id unique to this session, for aria-labelledby and friends
 * @param prefix readable prefix
 */
export function uniqueId(prefix = "a11y") {
	idCounter++;
	return `${prefix}_${idCounter}`;
}

/*
modal stack
 while a modal dialog is open, everything else in #app is hidden from screen
 readers so browse mode can't wander out of the dialog
*/
const modalStack:HTMLElement[] = [];

function syncAppHidden() {
	const app = document.getElementById("app");
	if (!app) {
		return;
	}
	if (modalStack.length > 0) {
		app.setAttribute("aria-hidden", "true");
	} else {
		app.removeAttribute("aria-hidden");
	}
	// only the topmost dialog should be reachable
	modalStack.forEach((elem, i) => {
		if (i == modalStack.length - 1) {
			elem.removeAttribute("aria-hidden");
		} else {
			elem.setAttribute("aria-hidden", "true");
		}
	});
}

/**
 * registers an open modal dialog
 * @param elem dialog container
 */
export function pushModal(elem:HTMLElement) {
	if (modalStack.includes(elem)) {
		return;
	}
	modalStack.push(elem);
	syncAppHidden();
}

/**
 * unregisters a modal dialog
 * @param elem dialog container
 */
export function popModal(elem:HTMLElement) {
	const index = modalStack.indexOf(elem);
	if (index == -1) {
		return;
	}
	modalStack.splice(index, 1);
	elem.removeAttribute("aria-hidden");
	syncAppHidden();
}

/**
 * returns true if this dialog is the topmost one
 * @param elem dialog container
 */
export function isTopModal(elem:HTMLElement) {
	return modalStack[modalStack.length - 1] == elem;
}

/**
 * true when the keyboard event came from a text field, where shortcuts like
 * ctrl+a must keep their normal behavior
 * @param e keyboard event
 */
export function isTypingTarget(e:Event) {
	const target = e.target as HTMLElement | null;
	if (!target) {
		return false;
	}
	const tag = target.tagName;
	return tag == "INPUT" ||
		tag == "TEXTAREA" ||
		tag == "SELECT" ||
		target.isContentEditable;
}
