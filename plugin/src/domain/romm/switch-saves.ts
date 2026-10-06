// Switch saves for Eden and Ryujinx. A save is one title's data for one profile (or for the whole
// console), and the two emulators file it differently: Eden under `<profile>/<title>`, Ryujinx
// under a save id its own index maps to a title and profile. Both are named the same on the
// server, `<TITLE>.account.<user>.tar` or `<TITLE>.device.tar`, so either can restore the other's.
import * as fs from "node:fs";
import * as path from "node:path";
import type { SaveRoot, UnitNaming } from "./saves.js";

/** Reads a file, or `undefined` when it is not there: the only I/O the profile and index reads need. */
export type ReadFile = (p: string) => Uint8Array | undefined;

export const realRead: ReadFile = (p) => {
	try {
		return new Uint8Array(fs.readFileSync(p));
	} catch {
		return undefined;
	}
};

const TITLE = /^[0-9a-f]{16}$/i;
const USER = /^[0-9a-f]{32}$/i;
const ZERO_USER = "0".repeat(32);
/** The profile a fresh Ryujinx starts with; the save that a host's only profile takes over. */
export const RYUJINX_DEFAULT_USER = "00000000000000010000000000000000";

const hex16 = (b: Uint8Array, at: number): string =>
	new DataView(b.buffer, b.byteOffset, b.byteLength)
		.getBigUint64(at, true)
		.toString(16)
		.padStart(16, "0");

/** A user id as Ryujinx spells it: the 16 raw bytes as two little-endian u64, in order. */
export const userOfBytes = (id: Uint8Array): string =>
	hex16(id, 0) + hex16(id, 8);

/** Eden names a profile's folder with the two halves the other way round, in capitals. */
const swapHalves = (s: string): string => s.slice(16) + s.slice(0, 16);
export const edenDirOf = (user: string): string =>
	swapHalves(user).toUpperCase();
export const userOfEdenDir = (dir: string): string | undefined =>
	USER.test(dir) ? swapHalves(dir).toLowerCase() : undefined;

/** `<TITLE>.account.<user>` or `<TITLE>.device`, the name without its `.tar`. */
export const nameOfSave = (title: string, user: string | undefined): string =>
	user === undefined
		? `${title.toUpperCase()}.device`
		: `${title.toUpperCase()}.account.${user.toLowerCase()}`;

export const parseSaveName = (
	name: string,
): { title: string; user?: string } | undefined => {
	const m = /^([0-9a-f]{16})\.(?:device|account\.([0-9a-f]{32}))$/i.exec(name);
	if (!m?.[1]) return undefined;
	return m[2]
		? { title: m[1].toUpperCase(), user: m[2].toLowerCase() }
		: { title: m[1].toUpperCase() };
};

/**
 * Which of this host's profiles takes a server save made for `wanted`. The one it names; failing
 * that, a host with a single profile takes the one profile no local profile matches, or the
 * default user's when several are left, so a player's first profile follows them between emulators.
 * `siblings` are the users of the title's other account saves on the server.
 */
export const localUserFor = (
	wanted: string,
	siblings: ReadonlyArray<string>,
	locals: ReadonlyArray<string>,
): string | undefined => {
	if (locals.includes(wanted)) return wanted;
	const only = locals.length === 1 ? locals[0] : undefined;
	if (only === undefined || siblings.some((u) => locals.includes(u))) {
		return undefined;
	}
	const unmatched = siblings.filter((u) => !locals.includes(u));
	const chosen =
		unmatched.length === 1
			? unmatched[0]
			: unmatched.find((u) => u === RYUJINX_DEFAULT_USER);
	return chosen === wanted ? only : undefined;
};

/** The account users of a title's saves among `names`. */
const usersOf = (names: ReadonlyArray<string>, title: string): string[] =>
	names.flatMap((n) => {
		const p = parseSaveName(n);
		return p?.user && p.title === title ? [p.user] : [];
	});

// ── Eden ──

const EDEN_PROFILES =
	"nand/system/save/8000000000000010/su/avators/profiles.dat";

/** The profile ids in Eden's `profiles.dat`: a 16-byte header, then eight 200-byte user slots. */
export const edenProfiles = (bytes: Uint8Array): string[] => {
	const out: string[] = [];
	for (let at = 0x10; at + 16 <= bytes.length && out.length < 8; at += 0xc8) {
		const id = bytes.subarray(at, at + 16);
		if (id.some((x) => x !== 0)) out.push(userOfBytes(id));
	}
	return out;
};

/** `<profile folder>/<title>` under Eden's `save/0000000000000000`. */
export const edenNaming = (dataDir: string, read: ReadFile): UnitNaming => ({
	nameOf: (rel) => {
		const [dir, title, extra] = rel.split("/");
		if (!dir || !title || extra !== undefined || !TITLE.test(title)) {
			return undefined;
		}
		if (dir === ZERO_USER) return nameOfSave(title, undefined);
		const user = userOfEdenDir(dir);
		return user ? nameOfSave(title, user) : undefined;
	},
	relOf: (name, all) => {
		const wanted = parseSaveName(name);
		if (!wanted) return undefined;
		if (wanted.user === undefined) return `${ZERO_USER}/${wanted.title}`;
		const bytes = read(path.join(dataDir, ...EDEN_PROFILES.split("/")));
		const user = localUserFor(
			wanted.user,
			usersOf(all, wanted.title),
			bytes ? edenProfiles(bytes) : [],
		);
		return user ? `${edenDirOf(user)}/${wanted.title}` : undefined;
	},
});

// ── Ryujinx ──

export interface RyujinxSave {
	readonly title: string;
	readonly user: string;
	readonly type: "account" | "device";
	readonly saveId: string;
}

/**
 * The records in Ryujinx's save index (`imkvdb.arc`): `IMKV`, a count, then `IMEN` entries of a
 * 64-byte key (title, user, type) and a value that begins with the save id. Only account and
 * device saves are returned.
 */
export const ryujinxIndex = (b: Uint8Array): RyujinxSave[] => {
	const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
	const tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
	if (b.length < 12 || tag(0) !== "IMKV") return [];
	const count = dv.getUint32(8, true);
	const out: RyujinxSave[] = [];
	let at = 12;
	for (let i = 0; i < count && at + 12 <= b.length; i++) {
		if (tag(at) !== "IMEN") break;
		const keySize = dv.getUint32(at + 4, true);
		const valueSize = dv.getUint32(at + 8, true);
		const key = at + 12;
		const value = key + keySize;
		at = value + valueSize;
		if (keySize < 0x22 || valueSize < 8 || at > b.length) break;
		const type = b[key + 0x20];
		if (type !== 1 && type !== 3) continue;
		out.push({
			title: dv
				.getBigUint64(key, true)
				.toString(16)
				.padStart(16, "0")
				.toUpperCase(),
			user: userOfBytes(b.subarray(key + 8, key + 24)),
			type: type === 1 ? "account" : "device",
			saveId: dv.getBigUint64(value, true).toString(16).padStart(16, "0"),
		});
	}
	return out;
};

const RYUJINX_INDEX = "bis/system/save/8000000000000000/0/imkvdb.arc";

/** The profile ids in Ryujinx's `system/Profiles.json`. */
export const ryujinxProfiles = (bytes: Uint8Array): string[] => {
	try {
		const j = JSON.parse(new TextDecoder().decode(bytes).replace(/^﻿/, ""));
		const rows: unknown[] = Array.isArray(j?.profiles) ? j.profiles : [];
		return rows.flatMap((p) => {
			const id = (p as { user_id?: unknown })?.user_id;
			return typeof id === "string" && USER.test(id) ? [id.toLowerCase()] : [];
		});
	} catch {
		return [];
	}
};

/**
 * `<save id>/0` under Ryujinx's `bis/user/save`: the committed data of a save. Its index says
 * which title and profile a save id is; a title that has not saved here yet has no record, so a
 * server save for it waits until the game has run once.
 */
export const ryujinxNaming = (dataDir: string, read: ReadFile): UnitNaming => {
	const index = () => {
		const bytes = read(path.join(dataDir, ...RYUJINX_INDEX.split("/")));
		return bytes ? ryujinxIndex(bytes) : [];
	};
	return {
		nameOf: (rel) => {
			const m = /^([0-9a-f]{16})\/0$/.exec(rel);
			const save = m && index().find((s) => s.saveId === m[1]);
			return save
				? nameOfSave(
						save.title,
						save.type === "account" ? save.user : undefined,
					)
				: undefined;
		},
		relOf: (name, all) => {
			const wanted = parseSaveName(name);
			if (!wanted) return undefined;
			const saves = index().filter((s) => s.title === wanted.title);
			let save: RyujinxSave | undefined;
			if (wanted.user === undefined) {
				save = saves.find((s) => s.type === "device");
			} else {
				const bytes = read(path.join(dataDir, "system", "Profiles.json"));
				const user = localUserFor(
					wanted.user,
					usersOf(all, wanted.title),
					bytes ? ryujinxProfiles(bytes) : [],
				);
				save = saves.find((s) => s.type === "account" && s.user === user);
			}
			return save ? `${save.saveId}/0` : undefined;
		},
	};
};

/** The save roots for each candidate data folder: where the emulator keeps its saves. */
export const edenRoots = (
	dataDirs: ReadonlyArray<string>,
	read: ReadFile,
	join: (...p: string[]) => string,
): SaveRoot[] =>
	dataDirs.map((d) => ({
		dir: join(d, "nand", "user", "save", "0000000000000000"),
		shape: "folders",
		depth: 2,
		naming: edenNaming(d, read),
	}));

export const ryujinxRoots = (
	dataDirs: ReadonlyArray<string>,
	read: ReadFile,
	join: (...p: string[]) => string,
): SaveRoot[] =>
	dataDirs.map((d) => ({
		dir: join(d, "bis", "user", "save"),
		shape: "folders",
		depth: 2,
		naming: ryujinxNaming(d, read),
		// Ryujinx works in `1` and commits into `0`; after a commit the two match.
		mirror: (rel) => (rel.endsWith("/0") ? `${rel.slice(0, -1)}1` : undefined),
	}));
