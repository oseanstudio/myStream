import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { LOCAL, Slots, slotKey } from "../src/slots.js";

let tmp: string;
let slots: Slots;
let cfgDir: string;
let cfgFile: string;
const APP = "steam:504230";

const write = async (p: string, text: string) => {
	await fs.mkdir(path.dirname(p), { recursive: true });
	await fs.writeFile(p, text);
};
const read = (p: string) => fs.readFile(p, "utf8");

const launch = (
	fingerprint: string,
	preset?: { id: string; name: string },
	split = false,
) => ({
	app: APP,
	slot: slotKey(fingerprint, preset?.id, split),
	fingerprint,
	device: fingerprint === "aa" ? "Steam Deck" : "Living Room TV",
	...(preset ? { preset: preset.name } : {}),
	paths: [cfgDir, cfgFile],
});

beforeEach(async () => {
	tmp = await fs.mkdtemp(path.join(os.tmpdir(), "game-slots-"));
	slots = new Slots(path.join(tmp, "state", "slots"));
	cfgDir = path.join(tmp, "game", "config");
	cfgFile = path.join(tmp, "game", "settings.ini");
	await write(path.join(cfgDir, "video.cfg"), "host video");
	await write(path.join(cfgDir, "sub", "keys.cfg"), "host keys");
	await write(cfgFile, "host ini");
});

afterEach(() => fs.rm(tmp, { recursive: true, force: true }));

describe("slots", () => {
	test("a first launch starts from the host's files and keeps them at restore", async () => {
		await slots.swapIn(launch("aa"));
		expect(await read(path.join(cfgDir, "video.cfg"))).toBe("host video");
		await write(path.join(cfgDir, "video.cfg"), "deck video");
		await write(cfgFile, "deck ini");
		await slots.restore(APP);
		expect(await read(path.join(cfgDir, "video.cfg"))).toBe("host video");
		expect(await read(cfgFile)).toBe("host ini");
		expect(await slots.journal(APP)).toBeUndefined();
		await expect(fs.stat(slots.copyOf(APP, LOCAL, cfgDir))).rejects.toThrow();
	});

	test("the next launch from the same device gets its own files back", async () => {
		await slots.swapIn(launch("aa"));
		await write(path.join(cfgDir, "video.cfg"), "deck video");
		await fs.rm(path.join(cfgDir, "sub"), { recursive: true });
		await write(cfgFile, "deck ini");
		await slots.restore(APP);
		// The host plays in between.
		await write(path.join(cfgDir, "video.cfg"), "host video 2");
		await slots.swapIn(launch("aa"));
		expect(await read(path.join(cfgDir, "video.cfg"))).toBe("deck video");
		await expect(fs.stat(path.join(cfgDir, "sub"))).rejects.toThrow();
		expect(await read(cfgFile)).toBe("deck ini");
		expect(await fs.readdir(cfgDir)).toEqual(["video.cfg"]);
		await slots.restore(APP);
		expect(await read(path.join(cfgDir, "video.cfg"))).toBe("host video 2");
		expect(await read(path.join(cfgDir, "sub", "keys.cfg"))).toBe("host keys");
	});

	test("two devices keep two slots", async () => {
		await slots.swapIn(launch("aa"));
		await write(cfgFile, "deck ini");
		await slots.restore(APP);
		await slots.swapIn(launch("bb"));
		expect(await read(cfgFile)).toBe("host ini");
		await write(cfgFile, "tv ini");
		await slots.restore(APP);
		await slots.swapIn(launch("aa"));
		expect(await read(cfgFile)).toBe("deck ini");
		await slots.restore(APP);
		const lines = await slots.status(APP, [cfgDir, cfgFile]);
		expect(lines.map((l) => l.text.split(" — saved ")[0])).toEqual([
			"Living Room TV: config, settings.ini",
			"Steam Deck: config, settings.ini",
		]);
		// A path added after the slot was saved has no copy in it yet.
		const added = path.join(tmp, "game", "extra.ini");
		const [tv] = await slots.status(APP, [added]);
		expect(tv?.text).toStartWith(
			"Living Room TV: no copy of these paths yet — saved ",
		);
	});

	test("split by preset makes a slot per preset of one device", async () => {
		const docked = { id: "p1", name: "Docked" };
		const handheld = { id: "p2", name: "Handheld" };
		await slots.swapIn(launch("aa", docked, true));
		await write(cfgFile, "docked ini");
		await slots.restore(APP);
		await slots.swapIn(launch("aa", handheld, true));
		expect(await read(cfgFile)).toBe("host ini");
		await write(cfgFile, "handheld ini");
		await slots.restore(APP);
		await slots.swapIn(launch("aa", docked, true));
		expect(await read(cfgFile)).toBe("docked ini");
		const status = await slots.status(APP, []);
		expect(status[0]?.text).toStartWith(
			"In place: Steam Deck · Docked, since ",
		);
	});

	test("a swap that never finished restores the host's files without keeping a slot", async () => {
		await slots.swapIn(launch("aa"));
		await write(cfgFile, "deck ini");
		await slots.restore(APP);
		// Crash after the journal and the host's copy, before the slot is in place.
		const j = {
			...launch("aa"),
			since: Date.now(),
			staged: false,
		};
		await write(
			path.join(tmp, "state", "slots", encodeURIComponent(APP), "journal.json"),
			JSON.stringify(j),
		);
		await fs.cp(cfgFile, slots.copyOf(APP, LOCAL, cfgFile));
		await write(cfgFile, "half-placed");
		expect(await slots.pending()).toEqual([APP]);
		await slots.restore(APP);
		expect(await read(cfgFile)).toBe("host ini");
		// The device's slot is untouched by the half-placed file.
		await slots.swapIn(launch("aa"));
		expect(await read(cfgFile)).toBe("deck ini");
	});

	test("a new launch first puts back a swap left in place", async () => {
		await slots.swapIn(launch("aa"));
		await write(cfgFile, "deck ini");
		await slots.swapIn(launch("bb"));
		expect(await read(cfgFile)).toBe("host ini");
		await slots.restore(APP);
		await slots.swapIn(launch("aa"));
		expect(await read(cfgFile)).toBe("deck ini");
	});

	test("an unreachable path is skipped and reported", async () => {
		const gone = path.join(tmp, "nowhere");
		await slots.swapIn({ ...launch("aa"), paths: [gone, cfgFile] });
		await slots.restore(APP);
		const lines = await slots.status(APP, [gone]);
		expect(lines).toContainEqual({
			level: "warn",
			text: `Can't reach ${gone}. Check the path.`,
		});
	});

	test.skipIf(process.platform === "win32")(
		"a file swaps when only the file is writable, as in the sandbox",
		async () => {
			await slots.swapIn(launch("aa"));
			await write(cfgFile, "deck ini");
			await slots.restore(APP);
			await fs.chmod(path.dirname(cfgFile), 0o555);
			try {
				await slots.swapIn(launch("aa"));
				expect(await read(cfgFile)).toBe("deck ini");
				await slots.restore(APP);
				expect(await read(cfgFile)).toBe("host ini");
			} finally {
				await fs.chmod(path.dirname(cfgFile), 0o755);
			}
		},
	);

	test("a slot keeps each file's modified time", async () => {
		const when = new Date("2026-01-02T03:04:05Z");
		await fs.utimes(path.join(cfgDir, "sub", "keys.cfg"), when, when);
		await fs.utimes(cfgFile, when, when);
		await slots.swapIn(launch("aa"));
		await slots.restore(APP);
		const kept = slots.copyOf(APP, "aa", cfgDir);
		const keys = await fs.stat(path.join(kept, "sub", "keys.cfg"));
		expect(keys.mtime.getTime()).toBe(when.getTime());
		const ini = await fs.stat(slots.copyOf(APP, "aa", cfgFile));
		expect(ini.mtime.getTime()).toBe(when.getTime());
	});

	test("a tracked folder that is a link keeps its files", async () => {
		const real = path.join(tmp, "elsewhere", "config");
		await write(path.join(real, "video.cfg"), "host video");
		const linked = path.join(tmp, "game", "linked");
		await fs.symlink(real, linked);
		const l = { ...launch("aa"), paths: [linked] };
		await slots.swapIn(l);
		await write(path.join(real, "video.cfg"), "deck video");
		await slots.restore(APP);
		expect(await read(path.join(real, "video.cfg"))).toBe("host video");
		await slots.swapIn(l);
		expect(await read(path.join(real, "video.cfg"))).toBe("deck video");
		await slots.restore(APP);
		expect(await read(path.join(real, "video.cfg"))).toBe("host video");
	});

	test("scratch dirs never land in a slot", async () => {
		await fs.mkdir(path.join(cfgDir, ".pf-slot-incoming"));
		await slots.swapIn(launch("aa"));
		await slots.restore(APP);
		expect(await fs.readdir(slots.copyOf(APP, "aa", cfgDir))).not.toContain(
			".pf-slot-incoming",
		);
	});
});
