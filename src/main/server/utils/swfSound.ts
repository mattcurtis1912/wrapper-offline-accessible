/*
gets playable mp3 audio out of the theme sound files, so the accessible
editor can preview them. theme sounds come in three forms:
 - plain mp3 (most of them, even when the name ends in .swf)
 - a flash file with the sound inside, encrypted with GoAnimate's asset key
 - a few licensed themes use a different, unknown key: no preview for those
the movie itself always uses the original file; this is only for listening.
*/
import zlib from "zlib";

const ASSET_KEY = Buffer.from("sorrypleasetryagainlater");

function rc4(key:Buffer, data:Buffer): Buffer {
	const s = new Uint8Array(256);
	for (let i = 0; i < 256; i++) s[i] = i;
	let j = 0;
	for (let i = 0; i < 256; i++) {
		j = (j + s[i] + key[i % key.length]) & 255;
		const t = s[i]; s[i] = s[j]; s[j] = t;
	}
	const out = Buffer.alloc(data.length);
	let i = 0;
	j = 0;
	for (let n = 0; n < data.length; n++) {
		i = (i + 1) & 255;
		j = (j + s[i]) & 255;
		const t = s[i]; s[i] = s[j]; s[j] = t;
		out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
	}
	return out;
}

function isMp3(buf:Buffer): boolean {
	return buf.length > 3 && (
		buf.subarray(0, 3).toString("latin1") == "ID3" ||
		(buf[0] == 0xff && (buf[1] & 0xe0) == 0xe0)
	);
}

/** true for the few sound files that are actually saved error pages */
export function isBrokenSound(buf:Buffer): boolean {
	return buf.length < 2048 && buf.subarray(0, 5).toString("latin1") == "<?xml";
}

/** returns the mp3 data inside an (uncompressed) swf body, or null */
function mp3FromSwf(swf:Buffer): Buffer | null {
	// header: signature(3) version(1) length(4), then the frame rect
	let pos = 8;
	const nbits = swf[pos] >> 3;
	pos += Math.ceil((5 + 4 * nbits) / 8);
	pos += 4; // frame rate + frame count

	let best:Buffer | null = null;
	const stream:Buffer[] = [];
	while (pos + 2 <= swf.length) {
		const head = swf.readUInt16LE(pos);
		pos += 2;
		const code = head >> 6;
		let len = head & 0x3f;
		if (len == 0x3f) {
			len = swf.readUInt32LE(pos);
			pos += 4;
		}
		const body = swf.subarray(pos, pos + len);
		pos += len;
		if (code == 0) break;
		if (code == 14 && body.length > 9) { // DefineSound
			const format = body[2] >> 4;
			if (format == 2) { // mp3: id(2) flags(1) samples(4) seek(2) data
				const data = body.subarray(9);
				if (!best || data.length > best.length) best = data;
			}
		}
		if (code == 19 && body.length > 4) { // SoundStreamBlock (mp3): samples(2) seek(2) data
			stream.push(body.subarray(4));
		}
	}
	if (best) return best;
	if (stream.length > 0) return Buffer.concat(stream);
	return null;
}

/**
 * returns mp3 audio for a theme sound file, or null if it can't be previewed
 */
export function playableSound(buf:Buffer): Buffer | null {
	if (isMp3(buf)) return buf;
	if (isBrokenSound(buf)) return null;
	let swf = buf;
	let sig = swf.subarray(0, 3).toString("latin1");
	if (sig != "CWS" && sig != "FWS") {
		swf = rc4(ASSET_KEY, buf);
		sig = swf.subarray(0, 3).toString("latin1");
	}
	try {
		if (sig == "CWS") {
			swf = Buffer.concat([swf.subarray(0, 8), zlib.inflateSync(swf.subarray(8))]);
		} else if (sig != "FWS") {
			return null; // unknown encryption
		}
		return mp3FromSwf(swf);
	} catch (e) {
		return null;
	}
}

/**
 * quick check from the first bytes of a file: can it be previewed?
 * (decrypting just the first bytes only needs the start of the key stream)
 */
export function canPreview(head:Buffer): boolean {
	if (isMp3(head)) return true;
	if (head.subarray(0, 5).toString("latin1") == "<?xml") return false;
	const sig = head.subarray(0, 3).toString("latin1");
	if (sig == "CWS" || sig == "FWS") return true;
	const dec = rc4(ASSET_KEY, head.subarray(0, 3)).toString("latin1");
	return dec == "CWS" || dec == "FWS";
}
