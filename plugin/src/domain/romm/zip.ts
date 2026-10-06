// RomM keeps a memory card's versions as zip archives with the card image inside. One file in,
// one file out: enough of the format for that, deflated, nothing else.
import * as zlib from "node:zlib";

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

export const crc32 = (b: Uint8Array): number => {
	let c = 0xffffffff;
	for (const x of b) c = (CRC_TABLE[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};

/** A zip holding `data` as `name`. No time is written, so one card is one archive everywhere. */
export const zipOne = (name: string, data: Uint8Array): Uint8Array => {
	const nameBytes = new TextEncoder().encode(name);
	const packed = zlib.deflateRawSync(data);
	const crc = crc32(data);
	const local = new DataView(new ArrayBuffer(30));
	local.setUint32(0, 0x04034b50, true);
	local.setUint16(4, 20, true);
	local.setUint16(8, 8, true);
	local.setUint16(12, 0x21, true); // 1980-01-01
	local.setUint32(14, crc, true);
	local.setUint32(18, packed.length, true);
	local.setUint32(22, data.length, true);
	local.setUint16(26, nameBytes.length, true);
	const central = new DataView(new ArrayBuffer(46));
	central.setUint32(0, 0x02014b50, true);
	central.setUint16(4, 20, true);
	central.setUint16(6, 20, true);
	central.setUint16(10, 8, true);
	central.setUint16(14, 0x21, true);
	central.setUint32(16, crc, true);
	central.setUint32(20, packed.length, true);
	central.setUint32(24, data.length, true);
	central.setUint16(28, nameBytes.length, true);
	const localSize = 30 + nameBytes.length + packed.length;
	const centralSize = 46 + nameBytes.length;
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, 1, true);
	end.setUint16(10, 1, true);
	end.setUint32(12, centralSize, true);
	end.setUint32(16, localSize, true);
	const out = new Uint8Array(localSize + centralSize + 22);
	let at = 0;
	for (const part of [
		new Uint8Array(local.buffer),
		nameBytes,
		packed,
		new Uint8Array(central.buffer),
		nameBytes,
		new Uint8Array(end.buffer),
	]) {
		out.set(part, at);
		at += part.length;
	}
	return out;
};

/** The first file in a zip, by its central directory; `undefined` when it holds none. */
export const unzipFirst = (
	zip: Uint8Array,
): { name: string; data: Uint8Array } | undefined => {
	const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
	let end = -1;
	for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
		if (dv.getUint32(i, true) === 0x06054b50) {
			end = i;
			break;
		}
	}
	if (end < 0) return undefined;
	let at = dv.getUint32(end + 16, true);
	const count = dv.getUint16(end + 10, true);
	for (let i = 0; i < count && at + 46 <= zip.length; i++) {
		if (dv.getUint32(at, true) !== 0x02014b50) return undefined;
		const method = dv.getUint16(at + 10, true);
		const size = dv.getUint32(at + 20, true);
		const nameLen = dv.getUint16(at + 28, true);
		const extra = dv.getUint16(at + 30, true);
		const comment = dv.getUint16(at + 32, true);
		const offset = dv.getUint32(at + 42, true);
		const name = new TextDecoder().decode(
			zip.subarray(at + 46, at + 46 + nameLen),
		);
		at += 46 + nameLen + extra + comment;
		if (name.endsWith("/")) continue;
		const lName = dv.getUint16(offset + 26, true);
		const lExtra = dv.getUint16(offset + 28, true);
		const start = offset + 30 + lName + lExtra;
		const raw = zip.subarray(start, start + size);
		const data =
			method === 0
				? raw
				: method === 8
					? new Uint8Array(zlib.inflateRawSync(raw))
					: undefined;
		if (!data) return undefined;
		return { name, data };
	}
	return undefined;
};
