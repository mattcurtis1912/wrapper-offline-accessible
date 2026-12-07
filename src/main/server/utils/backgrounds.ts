/*
background choices for the scene background dropdown
 theme files list ready-made rooms and plain backgrounds separately, and many
 of them reuse the same picture and name for both (eg. the "Office" room is
 built on the same picture as the "Office" background). the accessible editor
 shows both kinds in one dropdown, so every name has to point at exactly one
 choice: plain backgrounds that are just a room's own picture under the same
 name are dropped, then the names that are left are made unique
*/

export interface CatalogBackground {
	kind: "room" | "background",
	id: string,
	name: string,
	isDefault: boolean,
	/** plain backgrounds: the movie file name */
	file?: string,
	/** ready-made rooms: the picture and furniture they're built from */
	bg?: { id:string, file:string },
	props?: unknown[],
	order?: number,
}

const norm = (name:string) => name.trim().toLowerCase();

/**
 * merges rooms and plain backgrounds into one list of uniquely named choices
 * @param rooms ready-made rooms, in display order
 * @param plain plain backgrounds, in the order they should be offered
 */
export function mergeBackgrounds(rooms:CatalogBackground[], plain:CatalogBackground[]): CatalogBackground[] {
	// a plain background with the same picture and name as a room is the same
	// choice (the room just adds furniture), so keep only the room
	const roomPictures = new Map<string, Set<string>>();
	for (const room of rooms) {
		const file = (room.bg?.file || "").trim().toLowerCase();
		if (!file) continue;
		if (!roomPictures.has(file)) roomPictures.set(file, new Set());
		roomPictures.get(file)!.add(norm(room.name));
	}
	const visiblePlain = plain.filter((bg) => {
		const file = (bg.file || "").trim().toLowerCase();
		return !file || !roomPictures.get(file)?.has(norm(bg.name));
	});

	// make the names unique, eg. several "Office" rooms become "Office",
	// "Office 2", "Office 3"; a plain background that shares a name with a
	// different room's picture becomes "Office (background)"
	const used = new Map<string, "room" | "background">();
	const out:CatalogBackground[] = [];
	for (const bg of [...rooms, ...visiblePlain]) {
		const base = bg.name.trim() || "Background";
		let name = base;
		const owner = used.get(norm(base));
		if (owner) {
			if (owner != bg.kind && bg.kind == "background") {
				name = `${base} (background)`;
			}
			if (used.has(norm(name))) {
				let n = 2;
				do {
					name = owner != bg.kind && bg.kind == "background" ?
						`${base} ${n} (background)` :
						`${base} ${n}`;
					n++;
				} while (used.has(norm(name)));
			}
		}
		used.set(norm(name), bg.kind);
		out.push({ ...bg, name });
	}
	return out;
}
