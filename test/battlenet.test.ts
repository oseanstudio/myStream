// The Battle.net-specific half: the wire-format reader, the product filter and the code table.
// Everything else (store claim, reconcile, __config, CLI verbs) is the kit's and is tested there.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	gameFor,
	launcherEntries,
	normalizeInstallDir,
	type ProductInstall,
	parseProductDb,
	readProductDb,
	toEntry,
} from "../src/plugin.js";

// A minimal protobuf encoder — varint and length-delimited only, plus two raw fixed-width fields
// so the fixture also proves the reader skips wire types it does not decode.
const varint = (n: number): number[] => {
	const out: number[] = [];
	let v = n;
	while (v >= 0x80) {
		out.push((v % 0x80) | 0x80);
		v = Math.floor(v / 0x80);
	}
	out.push(v);
	return out;
};
const key = (n: number, wt: number): number[] => varint(n * 8 + wt);
const bool = (n: number, v: boolean): number[] => [...key(n, 0), v ? 1 : 0];
const bytes = (n: number, b: ArrayLike<number>): number[] => [
	...key(n, 2),
	...varint(b.length),
	...Array.from(b),
];
const str = (n: number, s: string): number[] =>
	bytes(n, new TextEncoder().encode(s));
const fixed64 = (n: number): number[] => [...key(n, 1), 1, 2, 3, 4, 5, 6, 7, 8];
const fixed32 = (n: number): number[] => [...key(n, 5), 9, 9, 9, 9];

const product = (p: ProductInstall): number[] =>
	bytes(1, [
		...str(1, p.uid),
		...str(2, p.productCode),
		...fixed32(11),
		...bytes(3, [...str(1, p.installPath), ...str(2, "eu")]),
		...bytes(4, [
			...bytes(1, [
				...bool(1, p.installed),
				...bool(2, p.playable),
				...str(7, "1.2.3"),
				...fixed64(9),
			]),
		]),
	]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pf-battlenet-"));
const dir = (name: string): string => {
	const d = path.join(tmp, name);
	fs.mkdirSync(d);
	return d;
};

const records: ProductInstall[] = [
	{
		uid: "battle.net",
		productCode: "bna",
		installPath: dir("Battle.net"),
		installed: true,
		playable: true,
	},
	{
		uid: "agent",
		productCode: "agent",
		installPath: path.join(tmp, "Battle.net", "Agent"),
		installed: true,
		playable: true,
	},
	{
		uid: "hs_beta",
		productCode: "hsb",
		installPath: dir("Hearthstone"),
		installed: true,
		playable: true,
	},
	{
		uid: "fenris",
		productCode: "fenris",
		installPath: dir("Diablo IV"),
		installed: true,
		playable: false,
	},
	{
		uid: "wow",
		productCode: "wow",
		installPath: dir("World of Warcraft"),
		installed: false,
		playable: false,
	},
	{
		uid: "osi",
		productCode: "osi",
		installPath: "C:/Program Files (x86)/Diablo II Resurrected/",
		installed: true,
		playable: true,
	},
	{
		uid: "newgame",
		productCode: "newgame",
		installPath: dir("Brand New Game"),
		installed: true,
		playable: true,
	},
];
const fixture = new Uint8Array(records.flatMap(product));

describe("product.db decoding", () => {
	test("round-trips every record, skipping fixed-width fields", () => {
		expect(parseProductDb(fixture)).toEqual(records);
	});

	test("reads from disk, and a missing or truncated file yields nothing", () => {
		const file = path.join(tmp, "product.db");
		fs.writeFileSync(file, fixture);
		expect(readProductDb(file)).toEqual(records);
		expect(readProductDb(path.join(tmp, "nope.db"))).toEqual([]);
		fs.writeFileSync(file, fixture.subarray(0, fixture.length - 5));
		expect(readProductDb(file)).toEqual([]);
	});

	test("garbage never throws", () => {
		expect(parseProductDb(undefined)).toEqual([]);
		expect(parseProductDb(new Uint8Array([0xff, 0xff, 0xff]))).toEqual([]);
		// A length past the end, an unknown wire type, an unbalanced end-group.
		expect(parseProductDb(new Uint8Array([0x0a, 0x7f, 0x01]))).toEqual([]);
		expect(parseProductDb(new Uint8Array([0x0e, 0x01]))).toEqual([]);
		expect(parseProductDb(new Uint8Array([0x0c]))).toEqual([]);
	});
});

describe("entries", () => {
	test("installed games become tiles; the client and the uninstalled do not", () => {
		const entries = records.flatMap((p) => toEntry(p) ?? []);
		expect(entries.map((e) => e.external_id)).toEqual([
			"hsb",
			"fenris",
			"osi",
			"newgame",
		]);
		expect(entries[0]).toEqual({
			external_id: "hsb",
			title: "Hearthstone",
			launch: { kind: "battlenet", value: "WTCG" },
			detect: {
				install_dir: path.win32.normalize(path.join(tmp, "Hearthstone")),
			},
			platform: "PC",
			developer: "Blizzard Entertainment",
			publisher: "Blizzard Entertainment",
			release_year: 2014,
		});
		// `installed` without `playable` (mid-update) still counts.
		expect(entries[1]?.launch).toEqual({ kind: "battlenet", value: "Fen" });
		// The Agent writes forward slashes; the host compares against process image paths.
		expect(entries[2]?.detect).toEqual({
			install_dir: "C:\\Program Files (x86)\\Diablo II Resurrected",
		});
		// Unknown product: folder name as the title, the db code as the launch code.
		expect(entries[3]).toMatchObject({
			title: "Brand New Game",
			launch: { kind: "battlenet", value: "newgame" },
		});
	});

	test("a drive root keeps its separator; an empty path is no entry", () => {
		expect(normalizeInstallDir("D:/")).toBe("D:\\");
		expect(normalizeInstallDir("  ")).toBeUndefined();
	});

	test("a code the host would refuse drops the entry", () => {
		expect(
			toEntry({
				uid: "x",
				productCode: "bad code",
				installPath: tmp,
				installed: true,
				playable: true,
			}),
		).toBeUndefined();
	});
});

describe("the code table", () => {
	test("matches product_code first, then uid, case-insensitively", () => {
		expect(gameFor({ uid: "hs_beta", productCode: "hsb" })?.launch).toBe(
			"WTCG",
		);
		expect(gameFor({ uid: "hs_beta", productCode: "" })?.launch).toBe("WTCG");
		expect(gameFor({ uid: "prometheus", productCode: "PRO" })?.title).toBe(
			"Overwatch 2",
		);
		expect(gameFor({ uid: "WOW", productCode: "" })?.launch).toBe("WoW");
		expect(gameFor({ uid: "nope", productCode: "nope" })).toBeUndefined();
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "battlenet" });
});
