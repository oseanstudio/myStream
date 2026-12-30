// Which Steam account can play which app, read from Steam's own files.
//
// `userdata/<id>/config/licensecache` is an account's licence list as Steam last received it, the
// ones its Steam Family shares with it included. A licence names a package, and
// `appcache/packageinfo.vdf` names each package's apps. Neither format is documented: a file that
// does not check out answers `undefined`, never a partial list.
import {
	crc32,
	MAX_CACHE_BYTES,
	readBytesCapped,
} from "@punktfunk/plugin-kit/library";

/** A read past the end throws, so a cut-off file can't loop or pass for a short one. */
class Reader {
	pos = 0;
	private readonly view: DataView;
	constructor(private readonly buf: Uint8Array) {
		this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	}
	get done(): boolean {
		return this.pos >= this.buf.length;
	}
	u8(): number {
		return this.view.getUint8(this.pos++);
	}
	u32(): number {
		const v = this.view.getUint32(this.pos, true);
		this.pos += 4;
		return v;
	}
	bytes(n: number): Uint8Array {
		const end = this.pos + n;
		if (end > this.buf.length) throw new RangeError("past the end");
		const out = this.buf.subarray(this.pos, end);
		this.pos = end;
		return out;
	}
	/** NUL-terminated text. */
	text(): string {
		const end = this.buf.indexOf(0, this.pos);
		if (end === -1) throw new RangeError("unterminated text");
		const out = new TextDecoder().decode(this.buf.subarray(this.pos, end));
		this.pos = end + 1;
		return out;
	}
	/** A protobuf varint. Inexact past 2^53, which only fields nobody reads here reach. */
	varint(): number {
		let value = 0;
		for (let scale = 1; ; scale *= 128) {
			const byte = this.u8();
			value += (byte & 127) * scale;
			if (byte < 128) return value;
		}
	}
}

/** The fields of one protobuf message; a fixed-width one has no value. */
function* fields(
	buf: Uint8Array,
): Generator<[field: number, value: number | Uint8Array | undefined]> {
	const r = new Reader(buf);
	while (!r.done) {
		const tag = r.varint();
		const field = Math.floor(tag / 8);
		const wire = tag % 8;
		if (wire === 0) yield [field, r.varint()];
		else if (wire === 2) yield [field, r.bytes(r.varint())];
		else if (wire === 1 || wire === 5) {
			r.bytes(wire === 1 ? 8 : 4);
			yield [field, undefined];
		} else throw new Error(`protobuf wire type ${wire}`);
	}
}

/**
 * The bytes Steam XORs over `accountId`'s licence list: printable characters from the Source
 * engine's uniform random stream, seeded with the account id.
 */
export const licenceKey = (accountId: number, length: number): Uint8Array => {
	const MOD = 2147483647;
	let state = Math.abs(accountId | 0) || 1;
	const step = (): number => {
		state = (16807 * state) % MOD;
		return state;
	};
	const table = new Array<number>(32).fill(0);
	for (let i = 39; i >= 0; i--) {
		const v = step();
		if (i < 32) table[i] = v;
	}
	let last = table[0] ?? 0;
	const next = (): number => {
		const v = step();
		const slot = Math.floor(last / 67108864);
		last = table[slot] ?? 0;
		table[slot] = v;
		return last;
	};
	// 95 printable characters: a draw past the last whole multiple of 95 is thrown away.
	const limit = 2147483648 - (2147483648 % 95);
	return Uint8Array.from({ length }, () => {
		let v = next();
		while (v >= limit) v = next();
		return 32 + (v % 95);
	});
};

/** Pending, expired, cancelled by either side, locked for fraud, not activated. */
const NOT_PLAYABLE = 0x04 | 0x08 | 0x10 | 0x20 | 0x400 | 0x800;

/** The packages `accountId` can play from, in a `licensecache`. Throws on a bad file. */
const parseLicences = (buf: Uint8Array, accountId: number): Set<number> => {
	const key = licenceKey(accountId, buf.length);
	const plain = buf.map((byte, i) => byte ^ (key[i] ?? 0));
	const list = plain.subarray(0, -4);
	if (new Reader(plain.subarray(-4)).u32() !== crc32(list))
		throw new Error("licensecache checksum");
	const packages = new Set<number>();
	for (const [field, licence] of fields(list)) {
		if (field !== 2 || !(licence instanceof Uint8Array)) continue;
		const row = new Map(fields(licence));
		const [id, flags] = [row.get(1), row.get(7) ?? 0];
		if (typeof id !== "number" || typeof flags !== "number") continue;
		if ((flags & NOT_PLAYABLE) === 0) packages.add(id);
	}
	return packages;
};

/** Reads one binary VDF map to its end, and the values of its `appids` map into `apps`. */
const readMap = (r: Reader, apps: Set<number>, isAppIds = false): void => {
	for (let tag = r.u8(); tag !== 8; tag = r.u8()) {
		const key = r.text();
		if (tag === 0) readMap(r, apps, key === "appids");
		else if (tag === 1) r.text();
		else if (tag === 2) {
			const value = r.u32();
			if (isAppIds) apps.add(value);
		} else if (tag === 7) r.bytes(8);
		else throw new Error(`packageinfo value type ${tag}`);
	}
};

const PACKAGE_INFO_V40 = 0x06565528;

/** The apps of each package in a `packageinfo.vdf`. Throws on a bad file. */
const parsePackages = (buf: Uint8Array): Map<number, Set<number>> => {
	const r = new Reader(buf);
	if (r.u32() !== PACKAGE_INFO_V40) throw new Error("packageinfo version");
	r.u32(); // Steam universe
	const packages = new Map<number, Set<number>>();
	for (let id = r.u32(); id !== 0xffffffff; id = r.u32()) {
		r.bytes(20 + 4 + 8); // SHA-1, change number, access token
		const apps = new Set<number>();
		readMap(r, apps);
		packages.set(id, apps);
	}
	return packages;
};

const parsed = <T>(
	file: string,
	parse: (buf: Uint8Array) => T,
): T | undefined => {
	const buf = readBytesCapped(file, MAX_CACHE_BYTES);
	try {
		return buf && parse(buf);
	} catch {
		return undefined;
	}
};

/**
 * The apps `accountId` can play, own and family-shared. `undefined` when either file is missing,
 * closed to this sandbox or in a format this does not know.
 */
export const licensedApps = (
	licenceCache: string,
	packageInfo: string,
	accountId: number,
): Set<number> | undefined => {
	const licences = parsed(licenceCache, (b) => parseLicences(b, accountId));
	const packages = licences && parsed(packageInfo, parsePackages);
	return (
		packages &&
		new Set([...licences].flatMap((id) => [...(packages.get(id) ?? [])]))
	);
};
