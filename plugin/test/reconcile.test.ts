import { describe, expect, test } from "bun:test";
import { resolveConfig } from "@rom-manager/contract";
import type { DetectedEmulator } from "../src/domain/emulators.js";
import { computeDesired } from "../src/domain/reconcile.js";
import type { RomCandidate } from "../src/domain/scanner.js";
import { libraryNotices } from "../src/services/api.js";
import { registryWith } from "./registry.js";

const RA: DetectedEmulator = {
	id: "retroarch",
	name: "RetroArch",
	kind: "native",
	exe: "/usr/bin/retroarch",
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
		registry: registryWith(...detected.map((d) => d.id)),
	});

describe("computeDesired", () => {
	test("names the emulator, the system and the game; the host builds the command", () => {
		const { entries } = run({}, [cand("Chrono Trigger (USA).sfc")]);
		expect(entries).toHaveLength(1);
		// No command travels with the entry, and none is composed here: hermir on the host turns
		// these values into the argv.
		expect(entries[0]).toMatchObject({
			external_id: "snes/Chrono Trigger (USA).sfc",
			title: "Chrono Trigger",
			launch: {
				kind: "emulator",
				value: "retroarch",
				args: [
					{ name: "platform", value: "snes" },
					{ name: "file", value: "/roms/snes/Chrono Trigger (USA).sfc" },
					{ name: "core", value: "snes9x" },
				],
			},
		});
		expect("prep" in (entries[0] ?? {})).toBe(false);
	});

	test("the operator's own emulator goes through the custom template", () => {
		const { entries } = run(
			{
				emulators: [
					{
						id: "my-snes",
						name: "My SNES",
						template: "/opt/emu/snes --full {rom}",
						supportsArchives: false,
					},
				],
				platformLaunch: { snes: { emulator: "my-snes" } },
			},
			[cand("A.sfc")],
		);
		expect(entries[0]?.launch).toEqual({
			kind: "exec",
			value: "custom",
			args: [
				{ name: "exe", value: "/opt/emu/snes" },
				{ name: "args", value: "--full" },
				{ name: "args", value: "/roms/snes/A.sfc" },
			],
		});
	});

	test("names the folders its titles launch from, for the host to grant", () => {
		expect(run({}, [cand("A.sfc")]).folders).toEqual(["/roms/snes"]);
		const custom = (template: string) =>
			run(
				{
					emulators: [
						{
							id: "my-snes",
							name: "My SNES",
							template,
							supportsArchives: false,
						},
					],
					platformLaunch: { snes: { emulator: "my-snes" } },
				},
				[cand("A.sfc")],
			).folders;
		expect(custom("/opt/emu/snes {rom}")).toEqual(["/opt/emu", "/roms/snes"]);
	});

	test("a system ROM Manager once called otherwise keeps its title ids", () => {
		const ps1: RomCandidate = {
			...cand("Crash (USA).cue"),
			platform: "psx",
			rootDir: "/roms/psx",
			absPath: "/roms/psx/Crash (USA).cue",
			ext: ".cue",
		};
		const { entries } = computeDesired({
			config: resolveConfig({ roots: [{ dir: "/roms/psx", platform: "psx" }] }),
			scan: [ps1],
			detected: [
				{
					id: "duckstation",
					name: "DuckStation",
					kind: "flatpak",
					exe: "flatpak run org.duckstation.DuckStation",
				},
			],
			registry: registryWith("duckstation"),
		});
		expect(entries[0]?.external_id).toBe("ps1/Crash (USA).cue");
		expect(entries[0]?.launch?.value).toBe("duckstation");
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
			"age_ratings",
		]) {
			expect(field in entry).toBe(false);
		}
	});

	test("a remote title keeps the age ratings the kit lists", () => {
		const { entries } = run({}, [
			cand("Chrono Trigger (USA).sfc", {
				remote: {
					externalId: "romm/romm.lan/1",
					title: "Chrono Trigger",
					ageRatings: ["ESRB E", "CERO A"],
				},
			}),
		]);
		expect(entries[0]?.age_ratings).toEqual(["ESRB E"]);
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
			kind: "flatpak",
			exe: "flatpak run org.libretro.RetroArch",
		};
		const { entries: flatpak } = run(
			{},
			[cand("Chrono Trigger (USA).sfc")],
			[asFlatpak],
		);
		expect(flatpak[0]?.detect).toEqual({ install_dir: "/roms/snes" });
		expect(flatpak[0]?.launch?.value).toBe("retroarch");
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
		expect(report.skipped[0]?.reason).toBe("no copy of retroarch on this host");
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
		const pcsx2: DetectedEmulator = {
			id: "pcsx2",
			name: "PCSX2",
			kind: "native",
			exe: "/usr/bin/pcsx2-qt",
		};
		const { entries, report } = computeDesired({
			config: resolveConfig({ roots: [{ dir: "/roms/ps2", platform: "ps2" }] }),
			scan: [
				{
					...cand("A.zip", { ext: ".zip", isArchive: true }),
					platform: "ps2",
					rootDir: "/roms/ps2",
				},
			],
			detected: [pcsx2],
			registry: registryWith("pcsx2"),
		});
		expect(entries).toHaveLength(0);
		expect(report.skipped[0]?.reason).toContain("archive");
		// RetroArch opens one.
		expect(
			run({}, [cand("B.zip", { ext: ".zip", isArchive: true })]).entries,
		).toHaveLength(1);
	});

	test("a disc set without a playlist lists once, as its first disc", () => {
		const { entries, report } = run({}, [
			cand("Forza 4 (Europe) (Disc 2) (Content Install Disc).sfc"),
			cand("Forza 4 (Europe) (Disc 1) (Play Disc).sfc"),
			cand("Other (Disc 2).sfc"),
		]);
		expect(entries.map((e) => e.external_id).sort()).toEqual([
			"snes/Forza 4 (Europe) (Disc 1) (Play Disc).sfc",
			"snes/Other (Disc 2).sfc",
		]);
		expect(report.skipped.map((s) => s.reason)).toEqual([
			"another disc of the same game",
		]);
	});

	test("scale guard truncates deterministically and reports it", () => {
		const { entries, report } = run({ sync: { maxEntries: 1 } }, [
			cand("B.sfc"),
			cand("A.sfc"),
		]);
		expect(entries.map((e) => e.external_id)).toEqual(["snes/A.sfc"]); // sorted, first kept
		expect(report.truncated).toBe(1);
		expect(
			libraryNotices(report, undefined).map((p) => [p.text, p.target]),
		).toEqual([
			[
				"1 game isn't listed — ROM Manager stops at 1. Raise sync.maxEntries in the config file, then sync.",
				"settings",
			],
		]);
		expect(libraryNotices(report, undefined, true)[0]).toMatchObject({
			text: "1 game isn't listed — ROM Manager stops at 1. Choose collections of a RomM server under Sources, or raise sync.maxEntries in the config file.",
			action: "Sources",
		});
	});

	test("a warning titles share is one line with their number; a failed sync comes first", () => {
		const extra = { emulator: "retroarch", extraArgs: "--verbose" };
		const one = run({ gameOverrides: { "snes/A.sfc": extra } }, [
			cand("A.sfc"),
			cand("B.sfc"),
		]);
		expect(one.report.warnings).toEqual([
			"A — extra arguments left out: RetroArch is started by the host, which takes none",
		]);
		const both = run({ platformLaunch: { snes: extra } }, [
			cand("A.sfc"),
			cand("B.sfc"),
		]);
		expect(
			libraryNotices(both.report, "It failed.").map((p) => p.text),
		).toEqual([
			"It failed.",
			"2 games — extra arguments left out: RetroArch is started by the host, which takes none",
		]);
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
			registry: registryWith("retroarch"),
		});
		expect(lacking.missing).toEqual(["pcsx2"]);
		const pcsx2: DetectedEmulator = {
			id: "pcsx2",
			name: "PCSX2",
			kind: "native",
			exe: "/usr/bin/pcsx2-qt",
		};
		const covered = computeDesired({
			config: resolveConfig(withRoots),
			scan: [ps2],
			detected: [RA, pcsx2],
			registry: registryWith("retroarch", "pcsx2"),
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
			registry: registryWith("retroarch"),
		});
		expect(lacking.missingCores).toEqual(["mupen64plus_next"]);
		const withCore = { ...RA, cores: ["snes9x", "mupen64plus_next"] };
		expect(
			computeDesired({
				config: resolveConfig(raw),
				scan: [n64],
				detected: [withCore],
				registry: registryWith("retroarch"),
			}).missingCores,
		).toEqual([]);
	});
});
