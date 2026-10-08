// Fixture data for the zero-host dev loop + Storybook. Typed AGAINST THE CONTRACT — if
// the contract moves, this file fails typecheck, exactly like the real server would.
// Never imported by production app code (see mocks/register.ts for the seam).
//
// Covers are `https://` URLs on purpose: Playnite passes a remote art reference through
// verbatim, so this is a shape the real exporter genuinely produces — and it keeps the
// fixtures loadable without the plugin's local-file art proxy.
import type {
	EngineStatus,
	PreviewResult,
	RawConfig,
	SyncReport,
} from "@playnite/contract";
import { EXPORTER_VERSION } from "@playnite/contract";
import type { Scenario } from "./scenario";

type ProviderEntry = PreviewResult["entries"][number];

// ── Games ──────────────────────────────────────────────────────────────────────

const portrait = (title: string): string =>
	`https://placehold.co/600x900/1c1530/a79ff8?text=${encodeURIComponent(title).replace(/%20/g, "+")}`;

const guid = (n: number): string =>
	`${n.toString(16).padStart(8, "0")}-1111-4111-8111-111111111111`;

type Fixture = {
	readonly id: string;
	readonly title: string;
	readonly source: string;
};

const FIXTURES: ReadonlyArray<Fixture> = [
	{ id: guid(1), title: "Hollow Knight", source: "Steam" },
	{ id: guid(2), title: "Disco Elysium", source: "GOG" },
	{ id: guid(3), title: "Hades", source: "Steam" },
	{ id: guid(4), title: "Outer Wilds", source: "Epic" },
	{ id: guid(5), title: "Return of the Obra Dinn", source: "Steam" },
	{ id: guid(6), title: "Baldur's Gate 3", source: "GOG" },
	{ id: guid(7), title: "Slay the Spire", source: "Steam" },
	{ id: guid(8), title: "Forza Horizon 5", source: "Xbox" },
	{ id: guid(9), title: "Tunic", source: "Epic" },
	{ id: guid(10), title: "Celeste", source: "itch.io" },
	{ id: guid(11), title: "Super Metroid", source: "RetroArch" },
	{ id: guid(12), title: "Chrono Trigger", source: "RetroArch" },
];

const entryOf = (f: Fixture): ProviderEntry => ({
	external_id: f.id,
	title: f.title,
	art: { portrait: portrait(f.title) },
	launch: {
		kind: "command",
		value: `start "" "playnite://playnite/start/${f.id}"`,
	},
});

/** The source each fixture game belongs to, for the report's per-source counts. */
const SOURCE_OF = new Map(FIXTURES.map((f) => [f.id, f.source]));

// ── Config ─────────────────────────────────────────────────────────────────────

const HEALTHY_CONFIG: RawConfig = {
	filter: { excludeSources: ["Xbox"] },
	art: { mode: "host" },
};

export const configFor = (scenario: Scenario): RawConfig =>
	scenario === "firstRun" ? {} : HEALTHY_CONFIG;

// ── Preview + report (derived from the current raw config, so toggles round-trip) ──

const SKIPPED = [
	{
		id: guid(8),
		title: "Forza Horizon 5",
		reason: 'source "Xbox" excluded',
	},
	{
		id: guid(20),
		title: "Cyberpunk 2077",
		reason: "not installed",
	},
	{
		id: guid(21),
		title: "A Hidden Thing",
		reason: "hidden in Playnite",
	},
];

const GENERATED_AT = "2026-07-20T09:14:00Z";

export const previewFor = (
	scenario: Scenario,
	raw: RawConfig,
): PreviewResult => {
	if (scenario === "firstRun") {
		return {
			entries: [],
			report: {
				generatedAt: "",
				schemaVersion: 1,
				considered: 0,
				included: 0,
				skipped: [],
				excluded: [],
				warnings: [],
				perSource: {},
			},
		};
	}
	const overrides = raw.gameOverrides ?? {};
	const excludedIds = new Set(
		Object.entries(overrides)
			.filter(([, o]) => o.exclude === true)
			.map(([id]) => id),
	);
	const skippedIds = new Set(SKIPPED.map((s) => s.id));
	const candidates = FIXTURES.filter((f) => !skippedIds.has(f.id));
	const kept = candidates.filter((f) => !excludedIds.has(f.id));
	const excluded = candidates
		.filter((f) => excludedIds.has(f.id))
		.map((f) => ({ id: f.id, title: f.title }));

	const perSource: Record<string, number> = {};
	for (const f of kept) {
		const source = SOURCE_OF.get(f.id) ?? "(none)";
		perSource[source] = (perSource[source] ?? 0) + 1;
	}

	const report: SyncReport = {
		generatedAt: GENERATED_AT,
		schemaVersion: 1,
		considered: FIXTURES.length + 2,
		included: kept.length,
		skipped: SKIPPED,
		excluded,
		warnings:
			scenario === "errors"
				? [
						'3001 entries with art.mode "dataurl" — inlined covers will exceed the host\'s reconcile body limit. Switch to art.mode "host" (the default), which serves covers by path.',
					]
				: [],
		perSource,
	};
	return { entries: kept.map(entryOf), report };
};

export const reportFor = (scenario: Scenario, raw: RawConfig): SyncReport =>
	previewFor(scenario, raw).report;

// ── Engine status + the SSE stand-in ticker ────────────────────────────────────

const INGEST_DIR = "C:\\ProgramData\\punktfunk\\ingest\\playnite";
const APPDATA_DIR = "C:\\Users\\enrico\\AppData\\Roaming\\Playnite";

const PATHS = {
	dir: "C:\\ProgramData\\punktfunk\\plugin-state\\playnite",
	config: "C:\\ProgramData\\punktfunk\\plugin-state\\playnite\\config.json",
	cache: "C:\\ProgramData\\punktfunk\\plugin-state\\playnite\\cache.json",
	ingest: `${INGEST_DIR}\\punktfunk-library.json`,
} as const;

const CONNECTED_LOCATION: EngineStatus["location"] = {
	dir: INGEST_DIR,
	candidates: [INGEST_DIR, APPDATA_DIR],
	file: `${INGEST_DIR}\\punktfunk-library.json`,
	mtime: Date.parse(GENERATED_AT),
	viaIngest: true,
	deniedDir: null,
};

const NO_EXPORT_LOCATION: EngineStatus["location"] = {
	dir: APPDATA_DIR,
	candidates: [INGEST_DIR, APPDATA_DIR],
	file: null,
	mtime: null,
	viaIngest: false,
	deniedDir: null,
};

/** Playnite is installed, but this account cannot read its data dir — the LocalService case. */
const DENIED_LOCATION: EngineStatus["location"] = {
	dir: null,
	candidates: [INGEST_DIR, APPDATA_DIR],
	file: null,
	mtime: null,
	viaIngest: false,
	deniedDir: APPDATA_DIR,
};

export const statusFor = (scenario: Scenario): EngineStatus => {
	const report = reportFor(scenario, configFor(scenario));
	const base: EngineStatus = {
		platform: "win32",
		location: CONNECTED_LOCATION,
		exportError: null,
		playnite: {
			version: "10.36",
			mode: "Desktop",
			exporterVersion: EXPORTER_VERSION,
		},
		artMode: "host",
		syncing: false,
		lastSync: {
			fingerprint: "b3c1a94efd02",
			count: report.included,
			at: Date.now() - 8 * 60 * 1000,
		},
		lastReport: report,
		paths: PATHS,
	};
	switch (scenario) {
		case "firstRun":
			return {
				...base,
				location: NO_EXPORT_LOCATION,
				exportError:
					"no exporter output under C:\\Users\\enrico\\AppData\\Roaming\\Playnite — is the Punktfunk Sync extension installed in Playnite?",
				playnite: null,
				lastSync: null,
				lastReport: null,
			};
		case "syncing":
			return { ...base, syncing: true };
		case "errors":
			// Carries the unreadable-dir and outdated-exporter banners too, so their layout is
			// reviewable in Storybook.
			return {
				...base,
				location: DENIED_LOCATION,
				playnite: { version: "10.36", mode: "Desktop", exporterVersion: null },
				exportError:
					'C:\\ProgramData\\punktfunk\\ingest\\playnite\\punktfunk-library.json is not a usable Punktfunk library export: SchemaError(Expected a punktfunk-library.json schema this plugin understands (≤ 1), got 2 at ["schema"])',
				lastSync: {
					fingerprint: "b3c1a94efd02",
					count: report.included,
					at: Date.now() - 45 * 60 * 1000,
				},
			};
		default:
			return base;
	}
};

/**
 * Frames for the mock status ticker (~2s steps). Multi-frame scenarios loop
 * idle → syncing → done so the Overview feed and sync button stay alive without a host.
 */
export const tickerFrames = (
	scenario: Scenario,
): ReadonlyArray<EngineStatus> => {
	const base = statusFor(scenario);
	switch (scenario) {
		case "firstRun":
		case "syncing":
			return [base];
		case "errors":
			return [base, { ...base, syncing: true }, { ...base, syncing: false }];
		default:
			return [
				base,
				{ ...base, syncing: true },
				{
					...base,
					syncing: false,
					lastSync: {
						fingerprint: "c4d2ba50fe13",
						count: base.lastReport?.included ?? 0,
						at: Date.now(),
					},
				},
			];
	}
};
