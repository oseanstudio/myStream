// The running reader, and the one distinction the whole feature turns on: reporting an
// EMPTY set ("every game stopped") is a different claim from staying QUIET ("I have
// nothing to say"). The host ends a streaming session on the first and falls back to
// process scanning on the second, so every unusable document must produce the second.
import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { RUNNING_FILE, RUNNING_MAX_AGE_MS } from "@playnite/contract";
import { readRunning, sameTitles } from "../src/domain/running.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-playnite-run-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = Date.parse("2026-08-20T12:00:00Z");
const stamp = (msAgo: number) => new Date(NOW - msAgo).toISOString();

/** Write a running document into its own dir and return that dir. */
const drop = (name: string, doc: unknown): string => {
	const dir = path.join(root, name);
	fs.mkdirSync(dir, { recursive: true });
	if (doc !== undefined) {
		fs.writeFileSync(path.join(dir, RUNNING_FILE), JSON.stringify(doc));
	}
	return dir;
};

describe("readRunning", () => {
	test("maps a fresh document, dropping the exporter's 0 pid", () => {
		const dir = drop("fresh", {
			schema: 1,
			generatedAt: stamp(1000),
			running: [
				{ id: "aaaaaaaa-0000-0000-0000-000000000001", pid: 4242 },
				// 0 is the exporter's "Playnite started this one without a usable pid" — it must
				// never travel on as if it were a process id.
				{ id: "aaaaaaaa-0000-0000-0000-000000000002", pid: 0 },
			],
		});
		const read = readRunning(dir, NOW);
		expect(read.usable).toBe(true);
		expect(read.reason).toBeNull();
		expect(read.titles).toEqual([
			{ external_id: "aaaaaaaa-0000-0000-0000-000000000001", pid: 4242 },
			{ external_id: "aaaaaaaa-0000-0000-0000-000000000002" },
		]);
	});

	test("an empty set is a usable REPORT, not silence", () => {
		// The load-bearing case: this is what the exporter writes the moment a game stops, and
		// it is the only thing that ends the streaming session for a title the host cannot see.
		const dir = drop("empty", {
			schema: 1,
			generatedAt: stamp(0),
			running: [],
		});
		const read = readRunning(dir, NOW);
		expect(read.usable).toBe(true);
		expect(read.titles).toEqual([]);
	});

	test("no document at all is silence — Playnite is gone, not idle", () => {
		const read = readRunning(drop("absent", undefined), NOW);
		expect(read.usable).toBe(false);
		expect(read.titles).toEqual([]);
		expect(read.reason).toContain("no running export");
	});

	test("a document nobody has restated is not believed", () => {
		const dir = drop("stale", {
			schema: 1,
			generatedAt: stamp(RUNNING_MAX_AGE_MS + 1000),
			running: [{ id: "aaaaaaaa-0000-0000-0000-000000000001", pid: 7 }],
		});
		const read = readRunning(dir, NOW);
		expect(read.usable).toBe(false);
		expect(read.titles).toEqual([]);
		expect(read.reason).toContain("standing behind it");
	});

	test("a stamp from the future is clock skew, not staleness", () => {
		// The exporter runs as the interactive user and this as a service; an NTP or DST step
		// hits one before the other. Going silent for the length of the skew would cost exactly
		// the tracking this exists to provide.
		const dir = drop("future", {
			schema: 1,
			generatedAt: stamp(-60_000),
			running: [{ id: "aaaaaaaa-0000-0000-0000-000000000001", pid: 7 }],
		});
		expect(readRunning(dir, NOW).usable).toBe(true);
	});

	test("a newer schema, a bad timestamp and malformed JSON are all silence", () => {
		const newer = drop("newer", {
			schema: 99,
			generatedAt: stamp(0),
			running: [],
		});
		expect(readRunning(newer, NOW).usable).toBe(false);

		const undated = drop("undated", { schema: 1, running: [] });
		const read = readRunning(undated, NOW);
		expect(read.usable).toBe(false);
		expect(read.reason).toContain("timestamp");

		const broken = path.join(root, "broken");
		fs.mkdirSync(broken, { recursive: true });
		fs.writeFileSync(path.join(broken, RUNNING_FILE), "{ not json");
		expect(readRunning(broken, NOW).usable).toBe(false);
	});
});

describe("sameTitles", () => {
	const a = { external_id: "a", pid: 1 };
	const b = { external_id: "b" };

	test("order does not matter, but membership and pid do", () => {
		expect(sameTitles([a, b], [b, a])).toBe(true);
		expect(sameTitles([a], [a, b])).toBe(false);
		// A pid change is worth re-reporting: it is what "End game" aims at, and a game that
		// re-execs into a new process keeps the same Playnite id.
		expect(sameTitles([a], [{ external_id: "a", pid: 2 }])).toBe(false);
		expect(sameTitles([], [])).toBe(true);
	});
});
