// The fixture worlds: one library a person could own, bent per scenario. Views that the plugin
// derives (Home's problems, a game's sheet) are derived here the same way, so an action in the
// mock changes every screen it would change on a real host.
import type {
	ActivityLine,
	CollectionView,
	GameRow,
	GameView,
	Problem,
	SettingsView,
	SourceView,
	SystemView,
} from "@rom-manager/contract";
import type { Scenario } from "./scenario";

const NOW = Date.UTC(2026, 9, 6, 14, 0);
const min = (n: number) => NOW - n * 60_000;
const GB = 1e9;

/** A flat cover so the grid reads like a library without network art. */
const cover = (title: string, hue: number) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 42%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 18%)"/></linearGradient></defs><rect width="300" height="400" fill="url(#g)"/><text x="20" y="360" font-family="sans-serif" font-size="26" font-weight="600" fill="white">${title.replace(/&/g, "&amp;").slice(0, 18)}</text></svg>`,
	)}`;

type Mut<T> = { -readonly [K in keyof T]: T[K] };

export interface World {
	scenario: Scenario;
	sources: Mut<SourceView>[];
	games: Mut<GameRow>[];
	systems: Mut<SystemView>[];
	activity: ActivityLine[];
	settings: SettingsView;
	choices: Record<string, { emulator?: string; extraArgs?: string }>;
	saves: Record<string, GameView["saves"]>;
	lastSync: number | null;
	/** What the server has to choose from. */
	collections: CollectionView[];
	/** What keeps titles out of the library, on Home and above the games. */
	notices: Problem[];
}

const source = (
	p: Partial<SourceView> & Pick<SourceView, "id" | "kind" | "name">,
): SourceView => ({
	enabled: true,
	games: 0,
	systems: 0,
	platform: null,
	version: null,
	signedIn: true,
	user: null,
	downloadFolder: null,
	libraryFolder: null,
	saves: false,
	allVersions: false,
	collections: [],
	onHost: 0,
	onHostBytes: 0,
	freeBytes: null,
	listedAt: min(2),
	error: null,
	signIn: null,
	accounts: [],
	...p,
});

const SYSTEM_NAMES: Record<string, string> = {
	snes: "Super Nintendo",
	gba: "Game Boy Advance",
	psx: "PlayStation",
	ps2: "PlayStation 2",
	ps3: "PlayStation 3",
	switch: "Nintendo Switch",
	nds: "Nintendo DS",
	n64: "Nintendo 64",
};

const HUE: Record<string, number> = {
	snes: 260,
	gba: 300,
	psx: 210,
	ps2: 230,
	ps3: 190,
	switch: 0,
	nds: 30,
	n64: 120,
};

const game = (
	system: string,
	title: string,
	src: string,
	p: Partial<GameRow> = {},
): GameRow => ({
	id: `${system}/${title}`,
	title,
	system,
	systemName: SYSTEM_NAMES[system] ?? system,
	source: src,
	state: "ready",
	reason: null,
	bytes: null,
	cover: cover(title, HUE[system] ?? 200),
	conflicts: 0,
	...p,
});

const F = "folder:0";
const S = "server:0";

const GAMES: GameRow[] = [
	game("snes", "Chrono Trigger", F, { bytes: 4e6 }),
	game("snes", "Super Metroid", F, { bytes: 3e6 }),
	game("snes", "EarthBound", F, { bytes: 3e6 }),
	game("gba", "Metroid Fusion", F, { bytes: 8e6 }),
	game("gba", "Golden Sun", F, { bytes: 8e6 }),
	game("n64", "Banjo-Kazooie", F, { bytes: 16e6 }),
	game("psx", "Spyro the Dragon", F, { bytes: 0.6 * GB }),
	game("psx", "Vagrant Story", F, { bytes: 0.7 * GB }),
	game("nds", "Advance Wars: Dual Strike", F, {
		state: "skipped",
		reason: "no copy of melonDS on this host",
	}),
	game("nds", "Professor Layton", F, {
		state: "skipped",
		reason: "no copy of melonDS on this host",
	}),
	game("ps2", "Gran Turismo 4", S, {
		id: "romm/romm.lan/101",
		bytes: 4.1 * GB,
	}),
	game("ps2", "Okami", S, {
		id: "romm/romm.lan/102",
		bytes: 3.9 * GB,
		state: "missing",
	}),
	game("ps2", "Shadow of the Colossus", S, {
		id: "romm/romm.lan/103",
		bytes: 2.9 * GB,
	}),
	game("ps3", "Demon's Souls", S, {
		id: "romm/romm.lan/104",
		bytes: 9.8 * GB,
		state: "missing",
	}),
	game("ps3", "Ratchet & Clank Future", S, {
		id: "romm/romm.lan/105",
		bytes: 12 * GB,
		state: "missing",
	}),
	game("switch", "Mario Kart 8 Deluxe", S, {
		id: "romm/romm.lan/106",
		bytes: 11.3 * GB,
	}),
	game("switch", "Celeste", S, {
		id: "romm/romm.lan/107",
		bytes: 1.2 * GB,
		state: "missing",
	}),
	game("switch", "Hades", S, {
		id: "romm/romm.lan/108",
		bytes: 6.5 * GB,
		state: "hidden",
	}),
];

const emu = (
	id: string,
	name: string,
	copy: string | null,
	offered = true,
): SystemView["emulators"][number] => ({
	id,
	name,
	copy,
	offered,
	request: null,
	noInstall: null,
});

const system = (
	id: string,
	emulators: SystemView["emulators"],
	p: Partial<SystemView> = {},
): SystemView => ({
	id,
	name: SYSTEM_NAMES[id] ?? id,
	games: 0,
	emulator: emulators[0]?.id ?? "",
	chosen: false,
	emulators,
	firmware: "none",
	firmwareNote: null,
	saves: true,
	addons: [],
	core: null,
	extraArgs: null,
	...p,
});

const SYSTEMS: SystemView[] = [
	system("ps2", [emu("pcsx2", "PCSX2", "managed")], {
		firmware: "ok",
		firmwareNote: "a PlayStation 2 BIOS",
	}),
	system(
		"switch",
		[
			emu("eden", "Eden", "native", false),
			emu("ryujinx", "Ryujinx", null, false),
		],
		{
			firmware: "ok",
			firmwareNote: "prod.keys and the system firmware",
			addons: ["update", "dlc"],
		},
	),
	system("ps3", [emu("rpcs3", "RPCS3", "flatpak")], {
		firmware: "ok",
		firmwareNote: "PS3UPDAT.PUP",
		addons: ["update", "dlc"],
	}),
	system(
		"snes",
		[emu("retroarch", "RetroArch", "flatpak"), emu("snes9x", "Snes9x", null)],
		{ core: "snes9x_libretro" },
	),
	system("psx", [emu("duckstation", "DuckStation", "flatpak")], {
		firmware: "ok",
		firmwareNote: "a PlayStation BIOS, like scph5501.bin",
	}),
	system("gba", [emu("mgba", "mGBA", "flatpak")]),
	system("n64", [emu("retroarch", "RetroArch", "flatpak")], {
		core: "mupen64plus_next_libretro",
	}),
	system("nds", [emu("melonds", "melonDS", null)], {
		firmware: "none",
		saves: false,
	}),
];

const ACTIVITY: ActivityLine[] = [
	{
		at: min(4),
		text: "Gran Turismo 4 — save sent to romm.lan",
		level: "info",
		game: null,
	},
	{
		at: min(52),
		text: "Gran Turismo 4 — downloaded 4.1 GB",
		level: "info",
		game: null,
	},
	{ at: min(53), text: "PCSX2 — BIOS placed", level: "info", game: null },
	{
		at: min(180),
		text: "Mario Kart 8 Deluxe — update and 48 DLC installed in Eden",
		level: "info",
		game: null,
	},
	{
		at: min(181),
		text: "Advance Wars: Dual Strike — no copy of melonDS on this host",
		level: "warn",
		game: null,
	},
];

const COLLECTIONS: CollectionView[] = [
	{ kind: "collection", id: 1, name: "Best of PlayStation 2", roms: 42 },
	{ kind: "collection", id: 2, name: "For the living room", roms: 118 },
	{ kind: "collection", id: 4, name: "To finish", roms: 1 },
	{ kind: "smart", id: 1, name: "Rated 85 and up", roms: 604 },
];

const healthy = (): World => {
	const games = GAMES.map((g) => ({ ...g }));
	const count = (src: string) => {
		const mine = games.filter((g) => g.source === src && g.state !== "skipped");
		return {
			games: mine.length,
			systems: new Set(mine.map((g) => g.system)).size,
			onHost: mine.filter((g) => g.state === "ready").length,
			onHostBytes: mine
				.filter((g) => g.state === "ready")
				.reduce((n, g) => n + (g.bytes ?? 0), 0),
		};
	};
	const systems = SYSTEMS.map((s) => ({
		...s,
		games: games.filter((g) => g.system === s.id && g.state !== "hidden")
			.length,
	}));
	const mk = games.find((g) => g.title === "Mario Kart 8 Deluxe");
	const gt = games.find((g) => g.title === "Gran Turismo 4");
	return {
		scenario: "healthy",
		sources: [
			source({ id: F, kind: "folder", name: "/mnt/games/roms", ...count(F) }),
			source({
				id: S,
				kind: "server",
				name: "https://romm.lan",
				version: "5.3.1",
				user: "player",
				downloadFolder: "/mnt/games/romm",
				saves: true,
				freeBytes: 212 * GB,
				accounts: [
					{
						profile: "a1b2c3d4e5f6",
						name: "Anna",
						signedIn: true,
						user: "anna",
						signIn: null,
						shared: false,
						gone: false,
					},
					{
						profile: "0f9e8d7c6b5a",
						name: "Ben",
						signedIn: false,
						user: null,
						signIn: null,
						shared: false,
						gone: false,
					},
					{
						profile: "7d6c5b4a3f2e",
						name: "Cleo",
						signedIn: false,
						user: null,
						signIn: null,
						shared: true,
						gone: false,
					},
				],
				...count(S),
			}),
		],
		games,
		systems,
		activity: ACTIVITY,
		settings: {
			watch: true,
			custom: [],
			paths: {
				config: "~/.local/share/punktfunk/plugin-state/rom-manager/config.json",
				cache: "~/.local/share/punktfunk/plugin-state/rom-manager/cache.json",
			},
		},
		choices: {},
		saves: {
			...(gt
				? {
						[gt.id]: [
							{
								name: "Mcd001.ps2",
								kind: "memcard",
								shared: true,
								bytes: 8.4e6,
								changed: min(5),
								synced: min(4),
								conflict: null,
							},
						],
					}
				: {}),
			...(mk
				? {
						[mk.id]: [
							{
								name: "0100152000022000.account.player",
								kind: "save",
								shared: false,
								bytes: 1.1e6,
								changed: min(200),
								synced: min(181),
								conflict: null,
							},
						],
					}
				: {}),
		},
		lastSync: min(2),
		collections: COLLECTIONS,
		notices: [],
	};
};

export const worldFor = (scenario: Scenario): World => {
	const w = healthy();
	w.scenario = scenario;
	switch (scenario) {
		case "firstRun":
			return {
				...w,
				sources: [],
				games: [],
				systems: [],
				activity: [],
				collections: [],
				saves: {},
				lastSync: null,
			};
		case "serverAway": {
			const server = w.sources[1];
			if (server) {
				server.error =
					"RomM didn't answer at https://romm.lan. Check that the server is running.";
				server.listedAt = min(26 * 60);
			}
			return w;
		}
		case "conflict": {
			const gt = w.games.find((g) => g.title === "Gran Turismo 4");
			const card = gt ? w.saves[gt.id]?.[0] : undefined;
			if (gt && card) {
				gt.conflicts = 1;
				w.saves[gt.id] = [{ ...card, conflict: "c1", synced: min(3000) }];
			}
			return w;
		}
		case "firmware":
			w.systems = w.systems.map((s) =>
				s.id === "ps3"
					? { ...s, firmware: "missing" }
					: s.id === "psx"
						? {
								...s,
								firmware: "wrong",
								firmwareNote:
									"The firmware file there isn't a known good dump.",
							}
						: s,
			);
			return w;
		case "downloading":
			w.games = w.games.map((g) =>
				g.title === "Okami" || g.title === "Demon's Souls"
					? { ...g, state: "downloading" }
					: g,
			);
			return w;
		case "overLimit":
			w.notices = [
				{
					id: "sync",
					kind: "sync",
					text: "The library didn't sync — 20000 games are more than this host takes at once. Update Punktfunk on the host, or lower sync.maxEntries in the config file.",
					action: null,
					target: null,
				},
				{
					id: "limit",
					kind: "limit",
					text: "3482 games aren't listed — ROM Manager stops at 20000. Choose collections of a RomM server under Sources, or raise sync.maxEntries in the config file.",
					action: "Sources",
					target: "source:",
				},
			];
			return w;
		case "collections": {
			const server = w.sources[1];
			if (server)
				server.collections = [
					{ kind: "collection", id: 1, name: "Best of PlayStation 2" },
					{ kind: "smart", id: 1, name: "Rated 85 and up" },
					{ kind: "collection", id: 3, name: "Couch co-op" },
				];
			const text =
				'https://romm.lan no longer has the collection "Couch co-op" you chose. The others are listed; choose again under Sources.';
			w.notices = [
				{ id: `scan:${text}`, kind: "scan", text, action: null, target: null },
			];
			return w;
		}
		default:
			return w;
	}
};

/** Home's problems, as the plugin derives them. */
export const problemsOf = (w: World): Problem[] => {
	const out: Problem[] = [...w.notices];
	for (const g of w.games) {
		for (const s of w.saves[g.id] ?? []) {
			if (s.conflict)
				out.push({
					id: `conflict:${s.conflict}`,
					kind: "conflict",
					text: `${g.title} — its ${s.kind === "memcard" ? "memory card" : "save"} changed here and on the server`,
					action: "Resolve",
					target: `game:${g.id}`,
				});
		}
	}
	for (const s of w.sources) {
		if (s.kind !== "server" || !s.enabled) continue;
		if (!s.signedIn)
			out.push({
				id: `signin:${s.id}`,
				kind: "signin",
				text: `${s.name} isn't signed in yet`,
				action: "Sign in",
				target: `source:${s.id}`,
			});
		else if (!s.downloadFolder)
			out.push({
				id: `folder:${s.id}`,
				kind: "source",
				text: `${s.name} needs a folder for its downloads`,
				action: "Choose",
				target: `source:${s.id}`,
			});
		else if (s.error)
			out.push({
				id: `error:${s.id}`,
				kind: "source",
				text: `${s.name} didn't answer — ${s.error}`,
				action: "Test",
				target: `source:${s.id}`,
			});
	}
	for (const s of w.systems) {
		const choice = s.emulators.find((e) => e.id === s.emulator);
		if (!choice?.copy) {
			const offered = s.emulators.find((e) => e.offered);
			out.push({
				id: `emulator:${s.id}`,
				kind: "emulator",
				text:
					choice?.request === "pending"
						? `${s.name} — ${choice.name} waits for your OK in the console, under Library → Sources`
						: `${s.name} — ${s.games} game${s.games === 1 ? " has" : "s have"} no emulator`,
				action:
					choice?.request !== "pending" && offered
						? `Ask to install ${offered.name}`
						: null,
				target:
					choice?.request !== "pending" && offered
						? `install:${s.id}:${offered.id}`
						: `system:${s.id}`,
			});
		} else if (s.firmware === "missing" || s.firmware === "wrong") {
			out.push({
				id: `firmware:${s.id}`,
				kind: "firmware",
				text:
					s.firmware === "wrong"
						? `${s.name} — the firmware here isn't a known good dump`
						: `${s.name} needs ${s.firmwareNote ?? "its firmware"}`,
				action: "Details",
				target: `system:${s.id}`,
			});
		}
	}
	return out;
};

/** A game's sheet, as the plugin assembles it. */
export const gameViewOf = (w: World, g: GameRow): GameView => {
	const sys = w.systems.find((s) => s.id === g.system);
	const choice = w.choices[g.id];
	const emulator = choice?.emulator ?? sys?.emulator ?? "";
	const server = g.source.startsWith("server");
	const files: GameView["files"] =
		server && g.system === "switch"
			? [
					{
						kind: "game",
						name: `${g.title}.nsp`,
						bytes: (g.bytes ?? 0) * 0.6,
						here: g.state === "ready",
					},
					{
						kind: "update",
						name: `${g.title} v3.0.3.nsp`,
						bytes: (g.bytes ?? 0) * 0.15,
						here: g.state === "ready",
					},
					{
						kind: "dlc",
						name: `${g.title} Booster Pass.nsp`,
						bytes: (g.bytes ?? 0) * 0.25,
						here: g.state === "ready",
					},
				]
			: server
				? [
						{
							kind: "game",
							name: `${g.title}.chd`,
							bytes: g.bytes ?? 0,
							here: g.state === "ready",
						},
					]
				: [];
	return {
		game: g,
		emulator,
		emulators: (sys?.emulators ?? []).map((e) => ({
			id: e.id,
			name: e.name,
			here: e.copy !== null,
		})),
		chosen: choice?.emulator ?? null,
		extraArgs: choice?.extraArgs ?? null,
		files,
		saves: w.saves[g.id] ?? [],
		savesNote: !server
			? "Saves stay on this host: it isn't on a RomM server."
			: sys?.saves
				? null
				: `${sys?.emulators[0]?.name ?? "Its emulator"} keeps saves hermir can't move yet.`,
		addonsNote: null,
	};
};
