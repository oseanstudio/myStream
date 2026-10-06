import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	decideCardPull,
	decideCardPush,
	ownSaves,
	report,
	stampOf,
} from "../src/domain/romm/sync.js";
import { unzipFirst, zipOne } from "../src/domain/romm/zip.js";
import type { HostUnit } from "../src/services/host.js";

const unit = (over: Partial<HostUnit> = {}): HostUnit => ({
	kind: "save",
	name: "BLES00932-SAVE.tar",
	size: 10,
	files: 2,
	modified: Date.UTC(2026, 9, 6, 12),
	...over,
});

describe("what a host tells RomM about a save", () => {
	test("unchanged since the last sync, it carries that sync's time and hash", () => {
		const u = unit();
		const anchor = {
			stamp: stampOf(u),
			at: "2026-10-01T00:00:00Z",
			md5: "aaa",
		};
		expect(report(u, 7, "rpcs3", anchor, "bbb")).toEqual({
			rom_id: 7,
			file_name: u.name,
			slot: u.name,
			emulator: "rpcs3",
			content_hash: "aaa",
			updated_at: "2026-10-01T00:00:00Z",
			file_size_bytes: 10,
		});
	});

	test("changed, its own time and hash", () => {
		const u = unit({ size: 11 });
		const anchor = {
			stamp: stampOf(unit()),
			at: "2026-10-01T00:00:00Z",
			md5: "aaa",
		};
		expect(report(u, 7, "rpcs3", anchor, "bbb")).toMatchObject({
			content_hash: "bbb",
			updated_at: "2026-10-06T12:00:00.000Z",
		});
	});

	test("an empty save the emulator wrote at a first start is left out until it was synced", () => {
		const u = unit({ written_at_start: true });
		expect(report(u, 7, "eden", undefined, "ccc")).toBeUndefined();
		expect(
			report(
				u,
				7,
				"eden",
				{ stamp: "x", at: "2026-10-01T00:00:00Z", md5: "m" },
				"ccc",
			),
		).toBeDefined();
	});

	test("cards every game shares and states are not a game's own saves", () => {
		const all = [
			unit(),
			unit({ name: "Mcd001.ps2", kind: "memcard", shared: true }),
			unit({ kind: "state", name: "s.p2s" }),
		];
		expect(ownSaves(all).map((u) => u.name)).toEqual(["BLES00932-SAVE.tar"]);
	});
});

describe("a shared memory card", () => {
	test("comes down when only the server moved; both moved is a conflict", () => {
		const anchor = { version: 3, stamp: "s" };
		expect(decideCardPull({ server: 4, local: "s", anchor })).toBe("pull");
		expect(decideCardPull({ server: 4, local: "t", anchor })).toBe("conflict");
		expect(decideCardPull({ server: 3, local: "t", anchor })).toBe("nothing");
		expect(decideCardPull({ server: 4 })).toBe("pull");
		expect(decideCardPull({ server: 4, local: "t" })).toBe("conflict");
		expect(decideCardPull({ local: "t" })).toBe("nothing");
	});

	test("goes up unless the server moved meanwhile", () => {
		expect(
			decideCardPush({ server: 3, anchor: { version: 3, stamp: "s" } }),
		).toBe("push");
		expect(decideCardPush({})).toBe("push");
		expect(
			decideCardPush({ server: 4, anchor: { version: 3, stamp: "s" } }),
		).toBe("conflict");
	});

	const card = new Uint8Array(8192).map((_, i) => i % 7);

	test("is zipped as RomM wants it, and read back", () => {
		const zip = zipOne("Mcd001.ps2", card);
		expect(unzipFirst(zip)).toEqual({ name: "Mcd001.ps2", data: card });
		expect(unzipFirst(new Uint8Array([1, 2, 3]))).toBeUndefined();
	});

	// Where the system has an unzip, it reads the same card back.
	test.skipIf(!Bun.which("unzip"))("opens in the system's unzip", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rmzip-"));
		try {
			fs.writeFileSync(path.join(dir, "c.zip"), zipOne("Mcd001.ps2", card));
			execFileSync("unzip", ["-q", "c.zip"], { cwd: dir });
			expect(
				new Uint8Array(fs.readFileSync(path.join(dir, "Mcd001.ps2"))),
			).toEqual(card);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
