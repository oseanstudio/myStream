// Fixture data for the zero-host dev loop + Storybook. Typed AGAINST THE CONTRACT —
// if the contract moves, this file fails typecheck, exactly like the real server would.
// Never imported by production app code (see mocks/register.ts for the seam).
import type {
	DetectedEmulator,
	EmulatorsPayload,
	EngineStatus,
	Platform,
	PreviewResult,
	RawConfig,
	SyncReport,
} from "@rom-manager/contract";
import type { Scenario } from "./scenario";

type ProviderEntry = PreviewResult["entries"][number];

// ── Games ──────────────────────────────────────────────────────────────────────

const xmlEscape = (s: string): string =>
	s.replace(
		/[&<>"]/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
	);

/** Greedy wrap so a long title stays inside a 2:3 cover instead of running off it. */
const wrap = (title: string, perLine = 14): ReadonlyArray<string> => {
	const lines: Array<string> = [];
	let line = "";
	for (const word of title.split(" ")) {
		if (line.length === 0) line = word;
		else if (`${line} ${word}`.length <= perLine) line = `${line} ${word}`;
		else {
			lines.push(line);
			line = word;
		}
	}
	if (line.length > 0) lines.push(line);
	return lines.slice(0, 6);
};

/**
 * A cover placeholder as an inline SVG data URI.
 *
 * Deliberately NOT a network placeholder service. Storybook screenshots are the
 * before/after baseline for UI work, and a fixture that cannot be fetched degrades every
 * GameCard to its fallback icon — a diff that reads as a regression and is only a missing
 * network. Same reason the zero-host dev loop should stay usable on a plane.
 */
const portraitWith = (title: string, from: string, to: string): string => {
	const lines = wrap(title);
	const first = 450 - (lines.length - 1) * 26;
	const text = lines
		.map(
			(line, i) =>
				`<tspan x="300" y="${first + i * 52}">${xmlEscape(line)}</tspan>`,
		)
		.join("");
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">` +
		`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
		`<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
		`</linearGradient></defs>` +
		`<rect width="600" height="900" fill="url(#g)"/>` +
		`<text fill="#a79ff8" font-family="sans-serif" font-size="44" font-weight="600" text-anchor="middle">${text}</text>` +
		`</svg>`;
	return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const portrait = (title: string): string =>
	portraitWith(title, "#1c1530", "#2b2150");

/** Distinct per-candidate covers for the picker — the point of the row is telling them apart. */
const CANDIDATE_TINTS: ReadonlyArray<readonly [string, string]> = [
	["#1c1530", "#3a2170"],
	["#102a2a", "#1c5a4e"],
	["#2c1520", "#6a2340"],
];

export const candidateThumb = (title: string, index: number): string => {
	const [from, to] = CANDIDATE_TINTS[index % CANDIDATE_TINTS.length] ?? [
		"#1c1530",
		"#2b2150",
	];
	return portraitWith(title, from, to);
};

const game = (
	platform: string,
	file: string,
	title: string,
	launch: string,
): ProviderEntry => ({
	external_id: `${platform}/${file}`,
	title,
	art: { portrait: portrait(title) },
	launch: { kind: "command", value: launch },
});

const retroarch = (core: string, platform: string, file: string): string =>
	`/usr/bin/retroarch -f -L ${core} '/roms/${platform}/${file}'`;

/** Every game the mock scan finds (13 — one is excluded via config by default). */
export const GAMES: ReadonlyArray<ProviderEntry> = [
	game(
		"snes",
		"Chrono Trigger (USA).sfc",
		"Chrono Trigger",
		retroarch("snes9x", "snes", "Chrono Trigger (USA).sfc"),
	),
	game(
		"snes",
		"Super Metroid (USA).sfc",
		"Super Metroid",
		retroarch("snes9x", "snes", "Super Metroid (USA).sfc"),
	),
	game(
		"snes",
		"The Legend of Zelda - A Link to the Past (USA).sfc",
		"The Legend of Zelda: A Link to the Past",
		retroarch(
			"snes9x",
			"snes",
			"The Legend of Zelda - A Link to the Past (USA).sfc",
		),
	),
	game(
		"snes",
		"EarthBound (USA).sfc",
		"EarthBound",
		retroarch("snes9x", "snes", "EarthBound (USA).sfc"),
	),
	game(
		"snes",
		"Super Mario World (USA).sfc",
		"Super Mario World",
		retroarch("snes9x", "snes", "Super Mario World (USA).sfc"),
	),
	game(
		"n64",
		"Super Mario 64 (USA).z64",
		"Super Mario 64",
		retroarch("mupen64plus_next", "n64", "Super Mario 64 (USA).z64"),
	),
	game(
		"n64",
		"The Legend of Zelda - Ocarina of Time (USA).z64",
		"The Legend of Zelda: Ocarina of Time",
		retroarch(
			"mupen64plus_next",
			"n64",
			"The Legend of Zelda - Ocarina of Time (USA).z64",
		),
	),
	game(
		"n64",
		"Mario Kart 64 (USA).z64",
		"Mario Kart 64",
		retroarch("mupen64plus_next", "n64", "Mario Kart 64 (USA).z64"),
	),
	game(
		"n64",
		"GoldenEye 007 (USA).z64",
		"GoldenEye 007",
		retroarch("mupen64plus_next", "n64", "GoldenEye 007 (USA).z64"),
	),
	game(
		"ps1",
		"Final Fantasy VII (USA).chd",
		"Final Fantasy VII",
		"/usr/bin/duckstation-qt -batch -fullscreen '/roms/ps1/Final Fantasy VII (USA).chd'",
	),
	game(
		"ps1",
		"Castlevania - Symphony of the Night (USA).chd",
		"Castlevania: Symphony of the Night",
		"/usr/bin/duckstation-qt -batch -fullscreen '/roms/ps1/Castlevania - Symphony of the Night (USA).chd'",
	),
	game(
		"ps1",
		"Metal Gear Solid (USA).chd",
		"Metal Gear Solid",
		"/usr/bin/duckstation-qt -batch -fullscreen '/roms/ps1/Metal Gear Solid (USA).chd'",
	),
	game(
		"ps1",
		"Vagrant Story (USA).chd",
		"Vagrant Story",
		"/usr/bin/duckstation-qt -batch -fullscreen '/roms/ps1/Vagrant Story (USA).chd'",
	),
];

// ── Catalog ────────────────────────────────────────────────────────────────────

export const PLATFORMS: ReadonlyArray<Platform> = [
	{
		id: "snes",
		name: "Super Nintendo",
		extensions: ["sfc", "smc", "zip"],
		libretroSystem: "Nintendo - Super Nintendo Entertainment System",
		defaultLaunch: { emulator: "retroarch", core: "snes9x" },
	},
	{
		id: "n64",
		name: "Nintendo 64",
		extensions: ["z64", "n64", "v64", "zip"],
		libretroSystem: "Nintendo - Nintendo 64",
		defaultLaunch: { emulator: "retroarch", core: "mupen64plus_next" },
	},
	{
		id: "ps1",
		name: "PlayStation",
		extensions: ["chd", "cue", "pbp", "m3u"],
		libretroSystem: "Sony - PlayStation",
		defaultLaunch: { emulator: "duckstation" },
		disc: true,
	},
	{
		id: "gamecube",
		name: "GameCube",
		extensions: ["iso", "rvz", "gcz"],
		libretroSystem: "Nintendo - GameCube",
		defaultLaunch: { emulator: "dolphin" },
		disc: true,
	},
];

export const DETECTED_EMULATORS: ReadonlyArray<DetectedEmulator> = [
	{
		id: "retroarch",
		name: "RetroArch",
		template: "{exe} -f -L {core} {rom}",
		supportsArchives: true,
		exeToken: "retroarch",
		exePath: "/usr/bin/retroarch",
		via: "path",
		coresDir: "/home/deck/.config/retroarch/cores",
		cores: ["snes9x", "mupen64plus_next", "mesen", "gambatte", "mgba"],
	},
	{
		id: "duckstation",
		name: "DuckStation",
		template: "{exe} -batch -fullscreen {rom}",
		supportsArchives: false,
		exeToken: "duckstation-qt",
		exePath: "/usr/bin/duckstation-qt",
		via: "path",
	},
];

const DETECTED_AT = Date.now() - 2 * 60 * 60 * 1000;

/**
 * Installed but unreadable — the Windows shape, where the plugin runner is `LocalService` and an
 * emulator under a user profile is invisible to it until its directory is granted.
 */
const BLOCKED_PATHS = [
	{
		path: "C:\\Users\\e\\AppData\\Roaming\\Ryujinx\\Ryujinx.exe",
		grant:
			'icacls "C:\\Users\\e\\AppData\\Roaming\\Ryujinx" /grant "*S-1-5-19:(OI)(CI)(RX)"',
	},
];

export const emulatorsFor = (scenario: Scenario): EmulatorsPayload =>
	scenario === "firstRun"
		? { detected: [], detectedAt: null, blocked: [] }
		: {
				detected: [...DETECTED_EMULATORS],
				detectedAt: DETECTED_AT,
				blocked: scenario === "errors" ? BLOCKED_PATHS : [],
			};

// ── Config ─────────────────────────────────────────────────────────────────────

const HEALTHY_CONFIG: RawConfig = {
	roots: [
		{ dir: "/roms/snes", platform: "snes" },
		{ dir: "/roms/n64", platform: "n64" },
		{ dir: "/roms/ps1", platform: "ps1", excludes: ["**/*.bak"] },
	],
	gameOverrides: {
		"snes/Super Mario World (USA).sfc": { exclude: true },
	},
	art: { enabled: true, provider: "steamgriddb", steamGridDbKey: "sgdb-demo" },
};

export const configFor = (scenario: Scenario): RawConfig =>
	scenario === "firstRun" ? {} : HEALTHY_CONFIG;

// ── Preview + report (derived from the current raw config, so toggles round-trip) ──

const platformOf = (externalId: string): string =>
	externalId.split("/")[0] ?? "unknown";

const SKIPPED = [
	{
		external_id: "n64/GoldenEye 007 (Europe).z64",
		title: "GoldenEye 007 (Europe)",
		reason: "region duplicate of GoldenEye 007 (USA)",
	},
	{
		external_id: "ps1/Final Fantasy VII (USA) (Disc 2).chd",
		title: "Final Fantasy VII (Disc 2)",
		reason: "multi-disc: only disc 1 is listed",
	},
];

export const previewFor = (
	scenario: Scenario,
	raw: RawConfig,
): PreviewResult => {
	if (scenario === "firstRun") {
		return {
			entries: [],
			report: {
				considered: 0,
				included: 0,
				skipped: [],
				excluded: [],
				warnings: [],
				truncated: 0,
				perPlatform: {},
				overWarn: false,
			},
		};
	}
	const overrides = raw.gameOverrides ?? {};
	const excludedIds = new Set(
		Object.entries(overrides)
			.filter(([, o]) => o.exclude === true)
			.map(([id]) => id),
	);
	const entries = GAMES.filter((g) => !excludedIds.has(g.external_id));
	const excluded = GAMES.filter((g) => excludedIds.has(g.external_id)).map(
		(g) => ({ external_id: g.external_id, title: g.title }),
	);
	const perPlatform: Record<string, number> = {};
	for (const entry of entries) {
		const p = platformOf(entry.external_id);
		perPlatform[p] = (perPlatform[p] ?? 0) + 1;
	}
	const warnings =
		scenario === "errors"
			? [
					"steamgriddb: 401 unauthorized — check the API key",
					"/roms/n64: 3 files with unknown extensions ignored",
				]
			: [];
	const report: SyncReport = {
		considered: GAMES.length + SKIPPED.length,
		included: entries.length,
		skipped: SKIPPED,
		excluded,
		warnings,
		truncated: 0,
		perPlatform,
		overWarn: scenario === "errors",
	};
	return { entries, report };
};

export const reportFor = (scenario: Scenario, raw: RawConfig): SyncReport =>
	previewFor(scenario, raw).report;

// ── Engine status + the SSE stand-in ticker ────────────────────────────────────

const PATHS = {
	dir: "/home/deck/.local/share/punktfunk/plugin-state/rom-manager",
	config:
		"/home/deck/.local/share/punktfunk/plugin-state/rom-manager/config.json",
	cache:
		"/home/deck/.local/share/punktfunk/plugin-state/rom-manager/cache.json",
} as const;

export const statusFor = (scenario: Scenario): EngineStatus => {
	const report = reportFor(scenario, configFor(scenario));
	switch (scenario) {
		case "firstRun":
			// Explicit nulls, exactly as the server sends them — a fixture that omitted
			// these would no longer resemble the real wire shape.
			return {
				rootsConfigured: 0,
				os: "linux",
				artProvider: null,
				syncing: false,
				lastSync: null,
				lastReport: null,
				detectedAt: null,
				paths: PATHS,
			};
		case "syncing":
			return {
				rootsConfigured: 3,
				os: "linux",
				artProvider: "steamgriddb",
				syncing: true,
				lastSync: {
					fingerprint: "b3c1a94efd02",
					count: report.included,
					at: Date.now() - 8 * 60 * 1000,
				},
				lastReport: report,
				detectedAt: DETECTED_AT,
				paths: PATHS,
			};
		case "errors":
			return {
				rootsConfigured: 3,
				os: "linux",
				artProvider: null,
				syncing: false,
				lastSync: {
					fingerprint: "b3c1a94efd02",
					count: report.included,
					at: Date.now() - 45 * 60 * 1000,
				},
				lastReport: report,
				detectedAt: DETECTED_AT,
				paths: PATHS,
			};
		default:
			return {
				rootsConfigured: 3,
				os: "linux",
				artProvider: "steamgriddb",
				syncing: false,
				lastSync: {
					fingerprint: "b3c1a94efd02",
					count: report.included,
					at: Date.now() - 8 * 60 * 1000,
				},
				lastReport: report,
				detectedAt: DETECTED_AT,
				paths: PATHS,
			};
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
			return [base];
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
