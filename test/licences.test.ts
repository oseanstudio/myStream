import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { crc32 } from "@punktfunk/plugin-kit/library";
import { licenceKey, licensedApps } from "../src/licences.js";
import { forAccounts, playersOf, steamAccounts } from "../src/plugin.js";

const u32 = (v: number): Buffer => {
	const b = Buffer.alloc(4);
	b.writeUInt32LE(v >>> 0);
	return b;
};
const varint = (v: number): number[] =>
	v < 128 ? [v] : [(v % 128) | 128, ...varint(Math.floor(v / 128))];

/** A `licensecache` of `[package, flags]` rows, as Steam writes it for `id`. */
const licenceCache = (id: number, rows: Array<[number, number]>): Buffer => {
	const list = Buffer.concat([
		Buffer.from([0x08, 1]),
		...rows.map(([pkg, flags]) => {
			const row = Buffer.from([
				...[0x08, ...varint(pkg)],
				...[0x15, 1, 2, 3, 4],
				...[0x38, ...varint(flags)],
			]);
			return Buffer.concat([Buffer.from([0x12, row.length]), row]);
		}),
	]);
	const plain = Buffer.concat([list, u32(crc32(list))]);
	const key = licenceKey(id, plain.length);
	return Buffer.from(plain.map((byte, i) => byte ^ (key[i] ?? 0)));
};

/** A `packageinfo.vdf` of `package -> apps`. */
const packageInfo = (packages: Record<number, number[]>): Buffer =>
	Buffer.concat([
		u32(0x06565528),
		u32(1),
		...Object.entries(packages).flatMap(([id, apps]) => [
			u32(Number(id)),
			Buffer.alloc(32),
			Buffer.from(`\x00${id}\x00\x02packageid\x00`),
			u32(Number(id)),
			Buffer.from("\x00appids\x00"),
			...apps.flatMap((app, i) => [Buffer.from(`\x02${i}\x00`), u32(app)]),
			Buffer.from([8]),
			Buffer.from("\x00depotids\x00\x020\x00"),
			u32(999),
			Buffer.from([8, 8, 8]),
		]),
		u32(0xffffffff),
	]);

const BOUGHT = 0x200;
const FAMILY = 0x4200;
const EXPIRED = 0x208;

/** A Steam folder with one `config` per account that has licences, or `undefined` for none. */
const steam = (
	accounts: Record<string, Array<[number, number]> | undefined>,
	packages: Buffer = packageInfo({ 1: [100], 2: [200, 201], 3: [300] }),
): string[] => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-licences-"));
	fs.mkdirSync(path.join(root, "appcache"));
	fs.writeFileSync(path.join(root, "appcache", "packageinfo.vdf"), packages);
	return Object.entries(accounts).map(([id, rows]) => {
		const dir = path.join(root, "userdata", id, "config");
		fs.mkdirSync(dir, { recursive: true });
		if (rows)
			fs.writeFileSync(
				path.join(dir, "licensecache"),
				licenceCache(Number(id), rows),
			);
		return dir;
	});
};

const tags = (dirs: string[], appid: number) => {
	const accounts = steamAccounts(dirs);
	const e = { external_id: String(appid), title: "Game" };
	return forAccounts(e, playersOf(appid, accounts), accounts)[0]?.accounts;
};

describe("Steam's licence files", () => {
	test("the key is the one that opens real files", () => {
		// From a separate decoder whose output matched the checksum of three real licence lists.
		const text = (id: number) => Buffer.from(licenceKey(id, 48)).toString();
		expect(text(10)).toBe("\\j%1q&*WR[aNJd@,}{~vE # bZ`2@5&+PnLd9@QM[W4I>AQ&");
		// An id past 2^31 seeds as a signed integer.
		expect(text(4_000_000_000)).toBe(
			"MmHdt`LSG4H37l k8f}-[Mlf^qyph*3O?V,@uJ-f25Xp:|Oj",
		);
	});

	test("a game belongs to the accounts that bought it or share it", () => {
		const dirs = steam({
			10: [
				[1, BOUGHT],
				[2, FAMILY],
			],
			20: [
				[2, BOUGHT],
				[3, BOUGHT],
			],
		});
		expect(tags(dirs, 100)).toEqual(["10"]);
		expect(tags(dirs, 201)).toBeUndefined();
		expect(tags(dirs, 300)).toEqual(["20"]);
	});

	test("an expired licence is none", () => {
		const dirs = steam({ 10: [[1, EXPIRED]], 20: [[1, BOUGHT]] });
		expect(tags(dirs, 100)).toEqual(["20"]);
	});

	test("a game without a licence stays on every account", () => {
		const dirs = steam({ 0: undefined, 10: [[1, BOUGHT]], 20: [[2, BOUGHT]] });
		expect(tags(dirs, 300)).toBeUndefined();
	});

	test("an account whose licences can't be read keeps every game", () => {
		const dirs = steam({ 10: undefined, 20: [[1, BOUGHT]] });
		expect(tags(dirs, 100)).toBeUndefined();
		const unknown = steam({ 10: [[1, BOUGHT]], 20: [] }, Buffer.from("new!"));
		expect(tags(unknown, 100)).toBeUndefined();
	});

	test("a damaged file answers nothing, not a part", () => {
		const [dir = ""] = steam({ 10: [[1, BOUGHT]] });
		const packages = path.join(dir, "../../../appcache/packageinfo.vdf");
		const licences = path.join(dir, "licensecache");
		const read = (id = 10) => licensedApps(licences, packages, id);
		expect(read()).toEqual(new Set([100]));
		expect(read(11)).toBeUndefined();
		const whole = fs.readFileSync(packages);
		for (let n = 1; n < whole.length; n++) {
			fs.writeFileSync(packages, whole.subarray(0, n));
			expect(read()).toBeUndefined();
		}
	});
});
