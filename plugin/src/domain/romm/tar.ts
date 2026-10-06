// What a save packed as a tar holds, file by file, whatever its headers say about times: the old
// ROM Manager wrote file times into them, hermir writes none, and one save must compare equal.
import * as crypto from "node:crypto";

const BLOCK = 512;

/** Path → MD5 of each regular file in a ustar archive; `undefined` when it isn't one. */
export const tarContents = (
	bytes: Uint8Array,
): Map<string, string> | undefined => {
	const dec = new TextDecoder();
	const text = (at: number, len: number) =>
		dec.decode(bytes.subarray(at, at + len)).replace(/\0.*$/s, "");
	const out = new Map<string, string>();
	let at = 0;
	while (at + BLOCK <= bytes.length) {
		const name = text(at, 100);
		if (!name) return out;
		if (text(at + 257, 5) !== "ustar") return undefined;
		const prefix = text(at + 345, 155);
		const size = Number.parseInt(text(at + 124, 12).trim() || "0", 8);
		if (!Number.isFinite(size)) return undefined;
		const type = text(at + 156, 1);
		at += BLOCK;
		if (type === "0" || type === "") {
			const full = (prefix ? `${prefix}/${name}` : name).replace(/^\.\//, "");
			out.set(
				full,
				crypto
					.createHash("md5")
					.update(bytes.subarray(at, at + size))
					.digest("hex"),
			);
		}
		at += size + ((BLOCK - (size % BLOCK)) % BLOCK);
	}
	return out;
};

/** The same files with the same contents: one save, however each side packed it. */
export const sameSave = (a: Uint8Array, b: Uint8Array): boolean => {
	const x = tarContents(a);
	const y = tarContents(b);
	if (!x || !y) {
		const md5 = (v: Uint8Array) =>
			crypto.createHash("md5").update(v).digest("hex");
		return md5(a) === md5(b);
	}
	return x.size === y.size && [...x].every(([k, v]) => y.get(k) === v);
};
