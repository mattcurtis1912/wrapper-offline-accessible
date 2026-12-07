/*
SAPI 4 voice tags
 SAPI 4 engines read tags from the text itself, like \spd=245\ for speed,
 \pit=120\ for pitch, \vol=30000\ for volume and \pau=500\ for a pause. SAPI 5
 engines don't understand that syntax: System.Speech speaks the tags out loud
 as words. This turns them into the SSML a SAPI 5 voice does understand, and
 leaves ordinary text alone. Text that's already SSML is passed through.
*/

/** a tag found in a line, eg. { tag: "spd", value: "245" } for \spd=245\ */
export interface Sapi4Tag {
	tag: string,
	value: string | undefined,
	/** length of the tag, including both backslashes */
	length: number,
}

const SSML_TAIL = "</speak>";

/** the SSML wrapper, in the voice's own language */
function ssmlHead(lang:string): string {
	const code = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(lang) ? lang : "en-US";
	return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${code}">`;
}

/*
tag names from the SAPI 4 documentation. a known tag is always markup, even
without a value (\Rst\, \Emp\); anything else is only markup when it has a
value, so a path like C:\Users\name stays text.
*/
const KNOWN_TAGS = new Set([
	"spd", "rate", "rspd", "pit", "rpit", "vol", "pau", "rst",
	"emp", "dem", "mrk", "com", "eng", "prn", "pra", "rprn",
	"pro", "prt", "rms", "rmw", "chr", "vce", "ctx", "btp", "etp", "sil",
]);

/** reads the tag that starts at text[start], or null when it isn't one */
export function readSapi4Tag(text:string, start:number): Sapi4Tag | null {
	if (text[start] != "\\") return null;
	const end = text.indexOf("\\", start + 1);
	if (end == -1) return null;
	const body = text.slice(start + 1, end);
	const match = /^([A-Za-z][A-Za-z0-9]*)(?:=([\s\S]*))?$/.exec(body);
	if (!match) return null;
	const tag = match[1].toLowerCase();
	const value = match[2] === undefined ? undefined : match[2].trim();
	if (!KNOWN_TAGS.has(tag) && value === undefined) return null;
	return { tag, value, length: end + 1 - start };
}

function escapeXml(text:string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function clamp(value:number, min:number, max:number): number {
	return Math.max(min, Math.min(max, value));
}

/** a SAPI 4 value as a percentage of the voice's default (170 for speed and pitch) */
function percent(value:number, base:number, min:number, max:number): number {
	return clamp(value / base * 100, min, max);
}

/**
 * doubles backslashes that aren't part of a tag, so a path in a line that
 * also has tags is spoken instead of being parsed as markup
 */
export function escapeSapi4Backslashes(text:string): string {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const start = text.indexOf("\\", i);
		if (start == -1) {
			out += text.slice(i);
			break;
		}
		out += text.slice(i, start);
		const tag = readSapi4Tag(text, start);
		if (tag) {
			out += text.slice(start, start + tag.length);
			i = start + tag.length;
		} else {
			out += "\\\\";
			i = start + 1;
		}
	}
	return out;
}

/**
 * true when the line contains a SAPI 4 tag. plain text is left untagged, so
 * a backslash in it (a path, say) is read as a character and not as a tag
 */
export function hasSapi4Tags(text:string): boolean {
	let i = text.indexOf("\\");
	while (i != -1) {
		if (readSapi4Tag(text, i)) return true;
		i = text.indexOf("\\", i + 1);
	}
	return false;
}

/**
 * the markup to speak, or null when the text has no tags and can be spoken
 * as ordinary text
 */
export function sapi5Markup(text:string, lang = "en-US"): string | null {
	const head = ssmlHead(lang);
	const trimmed = text.trim();
	// the user wrote SSML for SAPI 5, or a fragment of it
	if (/^<speak[\s>]/i.test(trimmed)) return trimmed;
	if (/^<(prosody|emphasis|voice|say-as|break|phoneme|p|s|sub)[\s>]/i.test(trimmed)) {
		return head + trimmed + SSML_TAIL;
	}

	let out = "";
	let i = 0;
	let rate = 100;
	let pitch = 100;
	let volume = 100;
	let prosodyOpen = false;
	let found = false;

	const closeProsody = () => {
		if (!prosodyOpen) return;
		out += "</prosody>";
		prosodyOpen = false;
	};
	// SAPI 4 settings stay in force until they're changed, so each change
	// closes the current prosody element and opens one with the new settings
	const applyProsody = () => {
		closeProsody();
		const attrs:string[] = [];
		if (rate != 100) attrs.push(`rate="${Math.round(rate)}%"`);
		if (pitch != 100) attrs.push(`pitch="${Math.round(pitch)}%"`);
		if (volume != 100) attrs.push(`volume="${Math.round(volume)}"`);
		if (!attrs.length) return;
		out += `<prosody ${attrs.join(" ")}>`;
		prosodyOpen = true;
	};

	while (i < text.length) {
		const start = text.indexOf("\\", i);
		if (start == -1) {
			out += escapeXml(text.slice(i));
			break;
		}
		if (start > i) out += escapeXml(text.slice(i, start));
		const tag = readSapi4Tag(text, start);
		if (!tag) {
			// an ordinary backslash, not the start of a tag
			out += "\\";
			i = start + 1;
			continue;
		}
		found = true;
		const value = tag.value === undefined ? NaN : Number(tag.value);
		switch (tag.tag) {
			case "spd":
			case "rate": {
				if (Number.isFinite(value)) {
					rate = percent(value, 170, 10, 300);
					applyProsody();
				}
				break;
			}
			case "rspd": {
				if (Number.isFinite(value)) {
					rate = clamp(value, 10, 300);
					applyProsody();
				}
				break;
			}
			case "pit": {
				if (Number.isFinite(value)) {
					pitch = percent(value, 170, 20, 300);
					applyProsody();
				}
				break;
			}
			case "rpit": {
				if (Number.isFinite(value)) {
					pitch = clamp(value, 20, 300);
					applyProsody();
				}
				break;
			}
			case "vol": {
				if (Number.isFinite(value)) {
					volume = Math.round(clamp(value, 0, 65535) / 65535 * 100);
					applyProsody();
				}
				break;
			}
			case "pau": {
				// keep the break inside the current prosody: a speed set before
				// the pause still applies to the words after it
				if (Number.isFinite(value)) {
					out += `<break time="${Math.round(clamp(value, 0, 10000))}ms"/>`;
				}
				break;
			}
			case "rst": {
				rate = pitch = volume = 100;
				closeProsody();
				break;
			}
			default:
				// tags with no SAPI 5 equivalent (bookmarks, phonemes, engine
				// commands) are left out rather than read aloud
				break;
		}
		i = start + tag.length;
	}
	closeProsody();
	return found ? head + out + SSML_TAIL : null;
}
