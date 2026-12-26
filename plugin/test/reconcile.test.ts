import { describe, expect, test } from "bun:test";
import type { ExportedGame, LibraryExport } from "@playnite/contract";
import { resolveConfig } from "@playnite/contract";
import {
	computeEntries,
	detectFor,
	isGuid,
	launchSpec,
} from "../src/domain/reconcile.js";

const G1 = "11111111-1111-1111-1111-111111111111";
const G2 = "22222222-2222-2222-2222-222222222222";

const game = (over: Partial<ExportedGame>): ExportedGame => ({
	id: G1,
	name: "Game",
	installed: true,
	hidden: false,
	source: "Steam",
	platforms: ["PC (Windows)"],
	cover: null,
	background: null,
	icon: null,
	installDir: null,
	exe: null,
	processName: null,
	developers: [],
	publishers: [],
	genres: [],
	ageRatings: [],
	categories: [],
	features: [],
	tags: [],
	releaseYear: null,
	description: null,
	...over,
});

const exp = (games: ExportedGame[]): LibraryExport => ({
	schema: 1,
	generatedAt: "2026-01-01T00:00:00Z",
	playnite: { version: "10", mode: "Desktop", exporterVersion: null },
	games,
});

const noArt = () => undefined;

/**
 * Config for the game-oriented tests: the launcher tile has its own describe below, and leaving it
 * on by default would put every `entries.length` assertion in this file off by one.
 */
const cfg = (over: Record<string, unknown> = {}) =>
	resolveConfig({ launcher: false, ...over });

describe("isGuid", () => {
	test("accepts a real Playnite guid", () => {
		expect(isGuid(G1)).toBe(true);
	});
	test("rejects junk", () => {
		expect(isGuid("not-a-guid")).toBe(false);
		expect(isGuid('570" & calc')).toBe(false);
	});
});

describe("launchSpec", () => {
	test("uses the typed playnite kind, valued by the game GUID", () => {
		// NOT `kind: "command"`. The 2026-08-05 security review made `command` operator-only, so a
		// plugin publishing one has its ENTIRE reconcile refused — every title and the launcher
		// tile with it. The host owns building the `playnite://` URI from this value (D1).
		expect(launchSpec(G1)).toEqual({ kind: "playnite", value: G1 });
	});
	test("carries no command line at all", () => {
		const spec = launchSpec(G1);
		expect(spec?.kind).not.toBe("command");
		expect(spec?.value).not.toContain("playnite://");
		expect(spec?.value).not.toContain("start ");
	});
});

describe("computeEntries filtering", () => {
	test("installedOnly drops uninstalled games", () => {
		const { entries, report } = computeEntries({
			exp: exp([game({ id: G1 }), game({ id: G2, installed: false })]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries.map((e) => e.external_id)).toEqual([G1]);
		expect(report.skipped[0]?.reason).toBe("not installed");
	});

	test("includeHidden lets hidden games through", () => {
		const hidden = exp([game({ id: G1, hidden: true })]);
		expect(
			computeEntries({
				exp: hidden,
				config: cfg({}),
				artFor: noArt,
			}).entries.length,
		).toBe(0);
		expect(
			computeEntries({
				exp: hidden,
				config: cfg({ filter: { includeHidden: true } }),
				artFor: noArt,
			}).entries.length,
		).toBe(1);
	});

	test("source include/exclude is case-insensitive", () => {
		const games = exp([
			game({ id: G1, source: "Steam" }),
			game({ id: G2, source: "GOG" }),
		]);
		const only = computeEntries({
			exp: games,
			config: cfg({ filter: { sources: ["steam"] } }),
			artFor: noArt,
		});
		expect(only.entries.map((e) => e.external_id)).toEqual([G1]);

		const without = computeEntries({
			exp: games,
			config: cfg({ filter: { excludeSources: ["GOG"] } }),
			artFor: noArt,
		});
		expect(without.entries.map((e) => e.external_id)).toEqual([G1]);
	});

	describe("excludes by Playnite category / feature / tag", () => {
		const G3 = "33333333-3333-3333-3333-333333333333";
		const lib = exp([
			game({ id: G1, name: "Flat", features: ["Single Player"] }),
			game({
				id: G2,
				name: "Headset",
				features: ["VR"],
				tags: ["Demo"],
				categories: ["Emulation"],
			}),
			game({ id: G3, name: "Noisy", tags: [" demo "] }),
		]);
		const ids = (filter: Record<string, unknown>) =>
			computeEntries({
				exp: lib,
				config: cfg({ filter }),
				artFor: noArt,
			}).entries.map((e) => e.external_id);

		test("feature match ignores case", () => {
			expect(ids({ excludeFeatures: ["vr"] })).not.toContain(G2);
			expect(ids({ excludeFeatures: ["vr"] })).toContain(G1);
		});
		test("tag match ignores case and surrounding spaces", () => {
			const kept = ids({ excludeTags: ["DEMO"] });
			expect(kept).toEqual([G1]);
		});
		test("category match", () => {
			expect(ids({ excludeCategories: ["emulation"] })).not.toContain(G2);
		});
		test("a blank entry excludes nothing", () => {
			expect(
				ids({ excludeFeatures: ["", "  "], excludeTags: [""] }).length,
			).toBe(3);
		});
		test("the skip reason names what matched", () => {
			const r = computeEntries({
				exp: lib,
				config: cfg({ filter: { excludeFeatures: ["VR"] } }),
				artFor: noArt,
			});
			expect(
				r.report.skipped.some((s) => s.reason === 'feature "VR" excluded'),
			).toBe(true);
		});
	});

	/**
	 * The reported config: `+ Exclude source` left one untyped row next to `steam`, and every
	 * installed title with NO Playnite source — manual and standalone games, shown as "None" in
	 * Playnite — disappeared with it (~50 titles down to 3). A blank entry is not a source.
	 */
	test("a blank exclude entry excludes nothing", () => {
		const { entries } = computeEntries({
			exp: exp([
				game({ id: G1, source: null }),
				game({ id: G2, source: "Steam" }),
			]),
			config: cfg({ filter: { excludeSources: ["steam", "", "  "] } }),
			artFor: noArt,
		});
		// Steam was named and goes; the source-less game stays.
		expect(entries.map((e) => e.external_id)).toEqual([G1]);
	});

	test("a padded entry still matches the source it names", () => {
		const { entries } = computeEntries({
			exp: exp([
				game({ id: G1, source: "GOG" }),
				game({ id: G2, source: "Steam" }),
			]),
			config: cfg({ filter: { excludeSources: [" gog "] } }),
			artFor: noArt,
		});
		expect(entries.map((e) => e.external_id)).toEqual([G2]);
	});

	test("invalid ids and empty titles are skipped", () => {
		const { entries, report } = computeEntries({
			exp: exp([game({ id: "bogus" }), game({ id: G2, name: "  " })]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries.length).toBe(0);
		expect(report.skipped.map((s) => s.reason).sort()).toEqual([
			"invalid game id",
			"no title",
		]);
	});

	test("entries are title-sorted and per-source counted", () => {
		const { entries, report } = computeEntries({
			exp: exp([
				game({ id: G1, name: "Zelda", source: "Nintendo" }),
				game({ id: G2, name: "Antichamber", source: "Steam" }),
			]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries.map((e) => e.title)).toEqual(["Antichamber", "Zelda"]);
		expect(report.perSource).toEqual({ Nintendo: 1, Steam: 1 });
	});

	test("artFor result is attached", () => {
		const { entries } = computeEntries({
			exp: exp([game({ id: G1 })]),
			config: cfg({}),
			artFor: () => ({ portrait: "data:image/png;base64,AAAA" }),
		});
		expect(entries[0]?.art?.portrait).toBe("data:image/png;base64,AAAA");
	});

	test("the report carries the export's stamp", () => {
		const { report } = computeEntries({
			exp: exp([game({ id: G1 })]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(report.generatedAt).toBe("2026-01-01T00:00:00Z");
		expect(report.schemaVersion).toBe(1);
		expect(report.considered).toBe(1);
	});
});

describe("per-game overrides", () => {
	test("an excluded game lands in `excluded`, not `skipped`", () => {
		const { entries, report } = computeEntries({
			exp: exp([
				game({ id: G1, name: "Kept" }),
				game({ id: G2, name: "Dropped" }),
			]),
			config: cfg({ gameOverrides: { [G2]: { exclude: true } } }),
			artFor: noArt,
		});
		expect(entries.map((e) => e.title)).toEqual(["Kept"]);
		expect(report.excluded).toEqual([{ id: G2, title: "Dropped" }]);
		expect(report.skipped).toEqual([]);
	});

	test("`exclude: false` is a no-op (the UI omits the key instead)", () => {
		const { entries } = computeEntries({
			exp: exp([game({ id: G1 })]),
			config: cfg({ gameOverrides: { [G1]: { exclude: false } } }),
			artFor: noArt,
		});
		expect(entries.length).toBe(1);
	});

	test("a game already filtered out is not double-reported as excluded", () => {
		const { report } = computeEntries({
			exp: exp([game({ id: G1, installed: false })]),
			config: cfg({ gameOverrides: { [G1]: { exclude: true } } }),
			artFor: noArt,
		});
		expect(report.excluded).toEqual([]);
		expect(report.skipped[0]?.reason).toBe("not installed");
	});
});

describe("dataurl guard rail", () => {
	test("warns once the inlined-cover payload would be too large", () => {
		const many = Array.from({ length: 3001 }, (_, i) =>
			game({
				id: `${i.toString(16).padStart(8, "0")}-1111-1111-1111-111111111111`,
				name: `Game ${i}`,
			}),
		);
		const { report } = computeEntries({
			exp: exp(many),
			config: cfg({ art: { mode: "dataurl" } }),
			artFor: noArt,
		});
		expect(report.warnings[0]).toContain('art.mode "dataurl"');
	});

	test("host mode never warns", () => {
		const { report } = computeEntries({
			exp: exp([game({ id: G1 })]),
			config: cfg({ art: { mode: "host" } }),
			artFor: noArt,
		});
		expect(report.warnings).toEqual([]);
	});
});

describe("detect hint", () => {
	// Every Playnite launch goes through `playnite://`, which hands off to Playnite and exits — so
	// this hint is the only thing that lets the host recognize the game itself rather than the
	// forwarder. Without one the title is honestly untrackable, and the entry must carry no
	// `detect` AT ALL rather than an empty one: an empty install dir would prefix-match every
	// process on the box, and the host ACTS on these matches.
	test("rides along when Playnite knows the install dir, and is absent otherwise", () => {
		const config = resolveConfig({});
		const { entries } = computeEntries({
			exp: exp([
				game({ id: G1, name: "Known", installDir: "  D:\\Games\\Hades  " }),
				game({ id: G2, name: "Unknown", installDir: null }),
			]),
			config,
			artFor: noArt,
		});
		const known = entries.find((e) => e.title === "Known");
		const unknown = entries.find((e) => e.title === "Unknown");
		expect(known?.detect).toEqual({ install_dir: "D:\\Games\\Hades" });
		expect("detect" in (unknown ?? {})).toBe(false);
	});

	test("a blank install dir is treated as no install dir", () => {
		const { entries } = computeEntries({
			exp: exp([game({ id: G1, installDir: "   " })]),
			config: cfg({}),
			artFor: noArt,
		});
		const entry = entries[0];
		expect(entry).toBeDefined();
		expect("detect" in (entry ?? {})).toBe(false);
	});

	// 🛑 The regression this file exists for. An install dir is what Playnite knows for a STORE
	// game; an emulated title, a manually added one, or a library plugin that never records one
	// leaves it null — and those reached the host with nothing to recognize at all. The exporter
	// now also sends the executable it starts and a process name to watch, and either alone is
	// enough to make the title trackable.
	test("an exe alone makes a game with no install dir trackable", () => {
		const { entries } = computeEntries({
			exp: exp([
				game({
					id: G1,
					installDir: null,
					exe: "D:\\Emulators\\RetroArch\\retroarch.exe",
				}),
			]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries[0]?.detect).toEqual({
			exe: "D:\\Emulators\\RetroArch\\retroarch.exe",
		});
	});

	test("a process name alone is still better than nothing", () => {
		const { entries } = computeEntries({
			exp: exp([game({ id: G1, installDir: null, processName: "Hades.exe" })]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries[0]?.detect).toEqual({ process_name: "Hades.exe" });
	});

	// A UNION, not a fallback chain: the host matches on ANY of them, so a game that re-execs into
	// a differently-named binary under the same directory still matches. Sending only the
	// "strongest" one would throw that away.
	test("every signal Playnite gave us is sent, not just the strongest", () => {
		const { entries } = computeEntries({
			exp: exp([
				game({
					id: G1,
					installDir: "D:\\Games\\Hades",
					exe: "D:\\Games\\Hades\\Hades.exe",
					processName: "Hades.exe",
				}),
			]),
			config: cfg({}),
			artFor: noArt,
		});
		expect(entries[0]?.detect).toEqual({
			install_dir: "D:\\Games\\Hades",
			exe: "D:\\Games\\Hades\\Hades.exe",
			process_name: "Hades.exe",
		});
	});
});

describe("detectFor", () => {
	test("omits the hint entirely when Playnite knew nothing", () => {
		expect(
			detectFor(game({ installDir: null, exe: null, processName: null })),
		).toBeUndefined();
	});

	// Not `{}`. `detect` is an optionalKey and an empty hint is a different claim from no hint —
	// and a blank string reaching `install_dir` would match every process on the box.
	test("blank strings are nothing, not an empty hint", () => {
		expect(
			detectFor(game({ installDir: "   ", exe: "", processName: "  " })),
		).toBeUndefined();
	});

	test("trims each signal it does send", () => {
		expect(
			detectFor(game({ installDir: "  D:\\G  ", processName: "  a.exe " })),
		).toEqual({ install_dir: "D:\\G", process_name: "a.exe" });
	});
});

describe("the launcher tile", () => {
	// Deliberately `resolveConfig`, not `cfg` — these tests are about the DEFAULT, which is on.
	const withLauncher = (over: Record<string, unknown> = {}) =>
		computeEntries({
			exp: exp([game({ id: G1, name: "A Game" })]),
			config: resolveConfig(over),
			artFor: noArt,
		});

	test("is published by default and opens Playnite's own UI", () => {
		const { entries } = withLauncher();
		const tile = entries.find((e) => e.role === "launcher");
		expect(tile).toBeDefined();
		expect(tile?.external_id).toBe("launcher");
		expect(tile?.title).toBe("Playnite");
		// Valued by store id — the host resolves it to Playnite.FullscreenApp.exe. The games'
		// `playnite://` URI cannot do this: that handler is registered to the DESKTOP app.
		expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "playnite" });
	});

	test("does not count as a synced title, and games keep their order", () => {
		const { entries, report } = withLauncher();
		// One game in, one game reported — the tile is not a title.
		expect(report.included).toBe(1);
		expect(entries.filter((e) => e.role !== "launcher")).toHaveLength(1);
		// Appended last, so it never perturbs the by-title sort the fingerprint depends on.
		expect(entries[entries.length - 1]?.role).toBe("launcher");
	});

	test("an operator can turn it off", () => {
		const { entries } = withLauncher({ launcher: false });
		expect(entries.some((e) => e.role === "launcher")).toBe(false);
	});
});
