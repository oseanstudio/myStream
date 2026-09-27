import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { computeDesired } from "../src/domain/reconcile.js";
import type { RomCandidate } from "../src/domain/scanner.js";

const RA: DetectedEmulator = {
	id: "retroarch",
	name: "RetroArch",
	template: "{exe} -f -L {core} {rom}",
	supportsArchives: true,
	exeToken: "'/usr/bin/retroarch'",
	// Detection records the program it found. A registry command on PATH launches by name through
	// its own template; any other program travels as this path.
	exePath: "/usr/bin/retroarch",
	via: "path",
	coresDir: "/cores",
	cores: ["snes9x"],
};

const cand = (rel: string, over: Partial<RomCandidate> = {}): RomCandidate => ({
	platform: "snes",
	rootDir: "/roms/snes",
	absPath: `/roms/snes/${rel}`,
	relPath: rel,
	ext: ".sfc",
	stem: rel.replace(/\.[^.]+$/, ""),
	isArchive: false,
	isFolder: false,
	gameDir: "/roms/snes",
	...over,
});

const base = { roots: [{ dir: "/roms/snes", platform: "snes" }] };
const run = (
	raw: Record<string, unknown>,
	scan: RomCandidate[],
	detected = [RA],
) =>
	computeDesired({
		config: resolveConfig({ ...base, ...raw }),
		scan,
		detected,
		os: "linux",
	});

describe("computeDesired", () => {
	test("names an exec template and the values the host fills it with", () => {
		const { entries } = run({}, [cand("Chrono Trigger (USA).sfc")]);
		expect(entries).toHaveLength(1);
		// No command travels with the entry, and none is composed here: the template lives in this
		// package's manifest and the host builds the argv from these values.
		expect(entries[0]).toMatchObject({
			external_id: "snes/Chrono Trigger (USA).sfc",
			title: "Chrono Trigger",
			launch: {
				kind: "exec",
				value: "retroarch-bin-retroarch",
				args: [
					{ name: "core", value: "/cores/snes9x_libretro.so" },
					{ name: "rom", value: "/roms/snes/Chrono Trigger (USA).sfc" },
				],
			},
		});
	});

	test("closeOnEnd is refused with a warning instead of poisoning the reconcile", () => {
		// `prep` is the other field the plugin lane may not set, and it would refuse the entire
		// payload — so the option is dropped loudly rather than costing the operator their library.
		const { entries, report } = run({ sync: { closeOnEnd: true } }, [
			cand("Chrono Trigger (USA).sfc"),
		]);
		expect(entries).toHaveLength(1);
		expect("prep" in (entries[0] ?? {})).toBe(false);
		expect(report.warnings.some((w) => w.includes("closeOnEnd"))).toBe(true);
	});

	test("entries carry the ids an Art & Metadata source matches on", () => {
		const { entries } = run(
			{
				gameOverrides: {
					"snes/Chrono Trigger (USA).sfc": { artGameId: "steamgriddb:5407" },
				},
			},
			[cand("Chrono Trigger (USA).sfc")],
		);
		expect(entries[0]).toMatchObject({
			platform: "SNES",
			region: "USA",
			ids: {
				libretro:
					"Nintendo - Super Nintendo Entertainment System/Chrono Trigger (USA)",
				sgdb: "5407",
			},
		});
	});

	test("a title with no metadata omits the fields rather than nulling them", () => {
		const { entries } = run({}, [cand("Homebrew Thing.sfc")]);
		const entry = entries[0] ?? {};
		for (const field of [
			"developer",
			"publisher",
			"genres",
			"release_year",
			"players",
		]) {
			expect(field in entry).toBe(false);
		}
	});

	test("every entry carries a detect hint, with the emulator binary when it is known", () => {
		// Why this matters: the dominant launch shape is `flatpak run <emulator>`, whose child exits
		// immediately — without a hint the host loses the game and both lifetime behaviours go quiet.
		const { entries } = run({}, [cand("Chrono Trigger (USA).sfc")]);
		expect(entries[0]?.detect).toMatchObject({
			install_dir: "/roms/snes",
			exe: "/usr/bin/retroarch",
			process_name: "retroarch",
		});

		// A Flatpak emulator resolves to no path of ours, and still gets the install dir.
		const asFlatpak: DetectedEmulator = {
			...RA,
			exeToken: "flatpak run org.libretro.RetroArch",
			via: "flatpak",
			appId: "org.libretro.RetroArch",
			exePath: undefined,
		};
		const { entries: flatpak } = run(
			{},
			[cand("Chrono Trigger (USA).sfc")],
			[asFlatpak],
		);
		expect(flatpak[0]?.detect).toEqual({ install_dir: "/roms/snes" });
		// …and it names the manifest's flatpak template, which bakes the app id in.
		expect(flatpak[0]?.launch?.value).toBe("retroarch-flatpak");
	});

	test("a folder-shaped title's detect hint names the GAME folder", () => {
		const { entries } = run({}, [
			cand("Demon's Souls [BLES00932]", {
				isFolder: true,
				gameDir: "/roms/ps3/Demon's Souls [BLES00932]",
				ext: "",
			}),
		]);
		expect(entries[0]?.detect?.install_dir).toBe(
			"/roms/ps3/Demon's Souls [BLES00932]",
		);
	});

	test("entries carry library metadata: platform badge name + No-Intro region", () => {
		const { entries } = run({}, [
			cand("Chrono Trigger (USA).sfc"),
			cand("Terranigma (Europe) (Rev 1).sfc"),
			cand("Homebrew Thing.sfc"),
		]);
		// The platform is the badge-length shortName ("SNES", not "Super Nintendo").
		expect(entries.map((e) => e.platform)).toEqual(["SNES", "SNES", "SNES"]);
		expect(entries.map((e) => [e.external_id, e.region ?? null])).toEqual([
			["snes/Chrono Trigger (USA).sfc", "USA"],
			["snes/Homebrew Thing.sfc", null], // no region tag → field omitted, not ""
			["snes/Terranigma (Europe) (Rev 1).sfc", "Europe"],
		]);
		// Absent means absent on the wire (the host omits absent fields too).
		expect("region" in (entries[1] ?? {})).toBe(false);
	});

	test("a multi-region cart carries the full No-Intro tag, comma-joined", () => {
		const { entries } = run({}, [cand("Aladdin (USA, Europe).sfc")]);
		expect(entries[0]?.region).toBe("USA, Europe");
	});

	test("per-game exclude drops the entry", () => {
		const { entries } = run(
			{ gameOverrides: { "snes/A.sfc": { exclude: true } } },
			[cand("A.sfc"), cand("B.sfc")],
		);
		expect(entries.map((e) => e.external_id)).toEqual(["snes/B.sfc"]);
	});

	test("an undetected emulator is skipped with a reason", () => {
		const { entries, report } = run({}, [cand("A.sfc")], []);
		expect(entries).toHaveLength(0);
		expect(report.skipped[0]?.reason).toContain("not detected");
	});

	test("region dedupe keeps the preferred release", () => {
		const { entries, report } = run({ sync: { dedupeRegions: ["snes"] } }, [
			cand("Sonic (USA).sfc"),
			cand("Sonic (Europe).sfc"),
		]);
		expect(entries.map((e) => e.external_id)).toEqual(["snes/Sonic (USA).sfc"]);
		expect(report.skipped.some((s) => s.reason.includes("deduped"))).toBe(true);
	});

	test("a cover pasted in by hand stays the entry's own portrait", () => {
		const { entries } = run(
			{ gameOverrides: { "snes/A.sfc": { art: "http://o/p.png" } } },
			[cand("A.sfc")],
		);
		expect(entries[0]?.art).toEqual({ portrait: "http://o/p.png" });
		expect(run({}, [cand("B.sfc")]).entries[0]?.art).toBeUndefined();
	});

	test("archive gating skips a zip when the emulator can't read archives", () => {
		const noArc = { ...RA, supportsArchives: false };
		const { entries, report } = run(
			{},
			[cand("A.zip", { ext: ".zip", isArchive: true })],
			[noArc],
		);
		expect(entries).toHaveLength(0);
		expect(report.skipped[0]?.reason).toContain("archive");
	});

	test("scale guard truncates deterministically and reports it", () => {
		const { entries, report } = run({ sync: { maxEntries: 1 } }, [
			cand("B.sfc"),
			cand("A.sfc"),
		]);
		expect(entries.map((e) => e.external_id)).toEqual(["snes/A.sfc"]); // sorted, first kept
		expect(report.truncated).toBe(1);
	});
});

describe("missing emulators", () => {
	test("names the registry emulators titles need and no copy provides", () => {
		const ps2: RomCandidate = {
			...cand("Okami (USA).iso"),
			platform: "ps2",
			rootDir: "/roms/ps2",
			absPath: "/roms/ps2/Okami (USA).iso",
			ext: ".iso",
			gameDir: "/roms/ps2",
		};
		const withRoots = { roots: [{ dir: "/roms/ps2", platform: "ps2" }] };
		const lacking = computeDesired({
			config: resolveConfig(withRoots),
			scan: [ps2, cand("Chrono Trigger (USA).sfc")],
			detected: [RA],
			os: "linux",
		});
		expect(lacking.missing).toEqual(["pcsx2"]);
		const pcsx2 = {
			...RA,
			id: "pcsx2",
			name: "PCSX2",
			template: "{exe} -- {rom}",
		};
		const covered = computeDesired({
			config: resolveConfig(withRoots),
			scan: [ps2],
			detected: [RA, pcsx2],
			os: "linux",
		});
		expect(covered.missing).toEqual([]);
	});
});

describe("missing cores", () => {
	test("names the cores titles launch with that RetroArch lacks", () => {
		const n64: RomCandidate = {
			...cand("Mario 64 (USA).z64"),
			platform: "n64",
			rootDir: "/roms/n64",
			absPath: "/roms/n64/Mario 64 (USA).z64",
			ext: ".z64",
			gameDir: "/roms/n64",
		};
		const raw = { roots: [{ dir: "/roms/n64", platform: "n64" }] };
		const lacking = computeDesired({
			config: resolveConfig(raw),
			scan: [n64, cand("Chrono Trigger (USA).sfc")],
			detected: [RA],
			os: "linux",
		});
		expect(lacking.missingCores).toEqual(["mupen64plus_next"]);
		const withCore = { ...RA, cores: ["snes9x", "mupen64plus_next"] };
		expect(
			computeDesired({
				config: resolveConfig(raw),
				scan: [n64],
				detected: [withCore],
				os: "linux",
			}).missingCores,
		).toEqual([]);
	});
});
