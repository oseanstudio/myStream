// The Battle.net library source, Windows only. The one input is the Agent's `product.db` under
// `%ProgramData%`, readable as LocalService. It carries codes, not titles, so a table below
// supplies the title and the code the client takes in `--exec="launch <code>"`; the host spawns
// that itself under the `battlenet` launch kind.
import * as path from "node:path";
import {
	defineLibraryPlugin,
	dirAccess,
	fileAccess,
	isDir,
	MAX_MANIFEST_BYTES,
	readBytesCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const BattlenetConfig = Schema.Struct({
	productDb: Schema.optionalKey(
		Schema.String.annotate({
			title: "product.db path",
			description:
				"Absolute path to Battle.net's Agent product.db. Leave empty to use %ProgramData%\\Battle.net\\Agent\\product.db.",
		}),
	),
	/** Publish a tile that opens Battle.net itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show a Battle.net tile",
		description: "Add a tile that opens Battle.net itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

const agentDir = (): string =>
	path.join(
		process.env.ProgramData ?? "C:\\ProgramData",
		"Battle.net",
		"Agent",
	);

const productDbPath = (cfg: { productDb?: string }): string =>
	cfg.productDb?.trim() ? cfg.productDb : path.join(agentDir(), "product.db");

const clientExe = (): string =>
	path.join(
		process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
		"Battle.net",
		"Battle.net.exe",
	);

/** One decoded field: a varint value, or the bytes of a length-delimited value. */
interface Field {
	readonly n: number;
	readonly v: number;
	readonly b?: Uint8Array;
}

/**
 * Split one message into its fields. `undefined` on any malformed input — a truncated varint, a
 * length past the end, an unknown wire type, an unbalanced group — so a garbage file yields no
 * games rather than a throw. Fixed32/fixed64 values and groups are skipped, not decoded.
 */
export const fields = (buf: Uint8Array): Field[] | undefined => {
	const out: Field[] = [];
	let i = 0;
	let depth = 0;
	const varint = (): number | undefined => {
		let v = 0;
		let shift = 0;
		while (i < buf.length && shift < 64) {
			const b = buf[i++]!;
			v += (b & 0x7f) * 2 ** shift;
			shift += 7;
			if (b < 0x80) return v;
		}
		return undefined;
	};
	while (i < buf.length) {
		const key = varint();
		if (key === undefined) return undefined;
		const n = Math.floor(key / 8);
		switch (key % 8) {
			case 0: {
				const v = varint();
				if (v === undefined) return undefined;
				if (depth === 0) out.push({ n, v });
				break;
			}
			case 1:
				i += 8;
				break;
			case 2: {
				const len = varint();
				if (len === undefined || i + len > buf.length) return undefined;
				if (depth === 0) out.push({ n, v: 0, b: buf.subarray(i, i + len) });
				i += len;
				break;
			}
			case 3:
				depth += 1;
				break;
			case 4:
				depth -= 1;
				if (depth < 0) return undefined;
				break;
			case 5:
				i += 4;
				break;
			default:
				return undefined;
		}
		if (i > buf.length) return undefined;
	}
	return depth === 0 ? out : undefined;
};

const sub = (fs: ReadonlyArray<Field>, n: number): Field[] => {
	const f = fs.find((f) => f.n === n && f.b);
	return (f?.b && fields(f.b)) || [];
};
const text = (fs: ReadonlyArray<Field>, n: number): string => {
	const f = fs.find((f) => f.n === n && f.b);
	return f?.b ? new TextDecoder().decode(f.b) : "";
};
const flag = (fs: ReadonlyArray<Field>, n: number): boolean =>
	(fs.find((f) => f.n === n && !f.b)?.v ?? 0) !== 0;

/** One `product_installs` record, in the fields this plugin reads. */
export interface ProductInstall {
	readonly uid: string;
	readonly productCode: string;
	readonly installPath: string;
	readonly installed: boolean;
	readonly playable: boolean;
}

/**
 * Decode a `product.db`. Field numbers pinned from Lutris's lutris/util/battlenet/product_db.py:
 * ProductDb.product_installs = 1; ProductInstall.uid = 1, .product_code = 2, .settings = 3,
 * .cached_product_state = 4; UserSettings.install_path = 1;
 * CachedProductState.base_product_state = 1; BaseProductState.installed = 1, .playable = 2.
 * A record that fails to decode is dropped; a broken file yields `[]`.
 */
export const parseProductDb = (
	bytes: Uint8Array | undefined,
): ProductInstall[] => {
	const db = bytes && fields(bytes);
	if (!db) return [];
	const out: ProductInstall[] = [];
	for (const f of db) {
		if (f.n !== 1 || !f.b) continue;
		const p = fields(f.b);
		if (!p) continue;
		const state = sub(sub(p, 4), 1);
		out.push({
			uid: text(p, 1),
			productCode: text(p, 2),
			installPath: text(sub(p, 3), 1),
			installed: flag(state, 1),
			playable: flag(state, 2),
		});
	}
	return out;
};

/** `product.db` is a few kilobytes; the manifest cap is generous. */
export const readProductDb = (file: string): ProductInstall[] =>
	parseProductDb(readBytesCapped(file, MAX_MANIFEST_BYTES));

/**
 * The client's own records in product.db: `bna` (uid `battle.net`) and `agent` are what Lutris
 * skips (`NOT_GAMES`); `bts` is the Battle.net tools bundle, kept out on the same grounds.
 */
const CLIENT_PRODUCTS = new Set(["battle.net", "agent", "bna", "bts"]);

/**
 * `codes` are what product.db carries as `product_code` (Lutris's `GAME_IDS` keys) or `uid`
 * (Lutris's `definitions.py`, Playnite's `InternalId`); `launch` is what `--exec="launch …"`
 * takes (Lutris's `PRODUCT_CODES` values, Playnite's `ProductId`). Both sources agree except
 * where noted.
 */
const GAMES: ReadonlyArray<{
	readonly codes: ReadonlyArray<string>;
	readonly launch: string;
	readonly title: string;
}> = [
	{ codes: ["s1"], launch: "S1", title: "StarCraft" },
	{ codes: ["s2"], launch: "S2", title: "StarCraft II" },
	{ codes: ["wow"], launch: "WoW", title: "World of Warcraft" },
	{
		codes: ["wow_classic"],
		launch: "WoW_wow_classic",
		title: "World of Warcraft Classic",
	},
	{
		codes: ["wow_classic_era"],
		launch: "WoW_wow_classic_era",
		title: "World of Warcraft Classic Era",
	},
	{ codes: ["pro", "prometheus"], launch: "Pro", title: "Overwatch 2" },
	{ codes: ["hsb", "hs_beta"], launch: "WTCG", title: "Hearthstone" },
	{ codes: ["hero", "heroes"], launch: "Hero", title: "Heroes of the Storm" },
	{ codes: ["d3", "diablo3"], launch: "D3", title: "Diablo III" },
	{ codes: ["d3cn"], launch: "D3CN", title: "Diablo III (China)" },
	{ codes: ["fenris", "fen"], launch: "Fen", title: "Diablo IV" },
	{ codes: ["osi"], launch: "OSI", title: "Diablo II: Resurrected" },
	{ codes: ["anbs"], launch: "ANBS", title: "Diablo Immortal" },
	{ codes: ["d1"], launch: "D1", title: "Diablo" },
	{ codes: ["w1"], launch: "W1", title: "Warcraft: Orcs & Humans" },
	{ codes: ["w1r"], launch: "W1R", title: "Warcraft I: Remastered" },
	// Lutris says w2bn/W2BN, Playnite w2/W2; the db code decides which row matches.
	{ codes: ["w2bn"], launch: "W2BN", title: "Warcraft II: Battle.net Edition" },
	{ codes: ["w2"], launch: "W2", title: "Warcraft II: Battle.net Edition" },
	{ codes: ["w2r"], launch: "W2R", title: "Warcraft II: Remastered" },
	{ codes: ["w3"], launch: "W3", title: "Warcraft III: Reforged" },
	{ codes: ["gryphon"], launch: "GRY", title: "Warcraft Rumble" },
	{ codes: ["viper"], launch: "VIPR", title: "Call of Duty: Black Ops 4" },
	{ codes: ["odin"], launch: "ODIN", title: "Call of Duty: Modern Warfare" },
	{
		codes: ["lazarus"],
		launch: "LAZR",
		title: "Call of Duty: Modern Warfare 2 Campaign Remastered",
	},
	{
		codes: ["zeus"],
		launch: "ZEUS",
		title: "Call of Duty: Black Ops Cold War",
	},
	{ codes: ["fore"], launch: "FORE", title: "Call of Duty: Vanguard" },
	{ codes: ["auks"], launch: "AUKS", title: "Call of Duty: Modern Warfare II" },
	{
		codes: ["pinta"],
		launch: "PNTA",
		title: "Call of Duty: Modern Warfare III",
	},
	{ codes: ["codhq"], launch: "CODHQ", title: "Call of Duty HQ" },
	{ codes: ["rtro"], launch: "RTRO", title: "Blizzard Arcade Collection" },
	{
		codes: ["wlby"],
		launch: "WLBY",
		title: "Crash Bandicoot 4: It's About Time",
	},
	{ codes: ["aris"], launch: "ARIS", title: "Doom: The Dark Ages" },
	{ codes: ["scorpio"], launch: "SCOR", title: "Sea of Thieves" },
	{ codes: ["arkansas"], launch: "ARK", title: "The Outer Worlds 2" },
	{ codes: ["libra"], launch: "LBRA", title: "Tony Hawk's Pro Skater 3 + 4" },
	{ codes: ["aqua"], launch: "AQUA", title: "Avowed" },
];

const BY_CODE = new Map(
	GAMES.flatMap((g) => g.codes.map((c) => [c, g] as const)),
);

const BLIZZARD = {
	developer: "Blizzard Entertainment",
	publisher: "Blizzard Entertainment",
};
const ACTIVISION = { publisher: "Activision" };
const XBOX = { publisher: "Xbox Game Studios" };

/**
 * What product.db cannot say, by launch code. A field left out was not settled enough to state
 * (co-developed titles, a regional re-release's year, the Call of Duty HQ hub).
 */
const META: Readonly<
	Record<
		string,
		Pick<ProviderEntry, "developer" | "publisher" | "release_year">
	>
> = {
	S1: { ...BLIZZARD, release_year: 1998 },
	S2: { ...BLIZZARD, release_year: 2010 },
	WoW: { ...BLIZZARD, release_year: 2004 },
	WoW_wow_classic: { ...BLIZZARD, release_year: 2019 },
	WoW_wow_classic_era: BLIZZARD,
	Pro: { ...BLIZZARD, release_year: 2022 },
	WTCG: { ...BLIZZARD, release_year: 2014 },
	Hero: { ...BLIZZARD, release_year: 2015 },
	D3: { ...BLIZZARD, release_year: 2012 },
	D3CN: BLIZZARD,
	Fen: { ...BLIZZARD, release_year: 2023 },
	OSI: { publisher: BLIZZARD.publisher, release_year: 2021 },
	ANBS: { publisher: BLIZZARD.publisher, release_year: 2022 },
	D1: {
		developer: "Blizzard North",
		publisher: BLIZZARD.publisher,
		release_year: 1996,
	},
	W1: { ...BLIZZARD, release_year: 1994 },
	W1R: { ...BLIZZARD, release_year: 2024 },
	W2BN: { ...BLIZZARD, release_year: 1999 },
	W2: { ...BLIZZARD, release_year: 1999 },
	W2R: { ...BLIZZARD, release_year: 2024 },
	W3: { ...BLIZZARD, release_year: 2020 },
	GRY: { ...BLIZZARD, release_year: 2023 },
	RTRO: { ...BLIZZARD, release_year: 2021 },
	VIPR: { ...ACTIVISION, developer: "Treyarch", release_year: 2018 },
	ODIN: { ...ACTIVISION, developer: "Infinity Ward", release_year: 2019 },
	LAZR: { ...ACTIVISION, developer: "Beenox", release_year: 2020 },
	ZEUS: {
		...ACTIVISION,
		developer: "Treyarch, Raven Software",
		release_year: 2020,
	},
	FORE: { ...ACTIVISION, developer: "Sledgehammer Games", release_year: 2021 },
	AUKS: { ...ACTIVISION, developer: "Infinity Ward", release_year: 2022 },
	PNTA: { ...ACTIVISION, developer: "Sledgehammer Games", release_year: 2023 },
	CODHQ: ACTIVISION,
	WLBY: { ...ACTIVISION, developer: "Toys for Bob", release_year: 2020 },
	ARIS: {
		developer: "id Software",
		publisher: "Bethesda Softworks",
		release_year: 2025,
	},
	SCOR: { ...XBOX, developer: "Rare", release_year: 2018 },
	ARK: { ...XBOX, developer: "Obsidian Entertainment", release_year: 2025 },
	LBRA: { ...ACTIVISION, developer: "Iron Galaxy", release_year: 2025 },
	AQUA: { ...XBOX, developer: "Obsidian Entertainment", release_year: 2025 },
};

/** The table row for a product: `product_code` first, then `uid`, case-insensitively. */
export const gameFor = (p: {
	readonly uid: string;
	readonly productCode: string;
}): { readonly launch: string; readonly title: string } | undefined =>
	BY_CODE.get(p.productCode.toLowerCase()) ?? BY_CODE.get(p.uid.toLowerCase());

/** What the host's `valid_battlenet_code` accepts; one bad value would fail the whole reconcile. */
const LAUNCH_CODE = /^[A-Za-z0-9_]{1,32}$/;

/**
 * `install_path` as the Agent writes it (`C:/Program Files (x86)/Game`) into the shape the host
 * compares process image paths against: backslashes, no trailing separator. A drive root keeps
 * its separator — `C:` alone would be drive-relative. Empty in, `undefined` out.
 */
export const normalizeInstallDir = (raw: string): string | undefined => {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	const p = path.win32.normalize(trimmed);
	return p.length > 3 && p.endsWith("\\") ? p.slice(0, -1) : p;
};

/**
 * The entry for one record, or `undefined` for anything not worth a tile: the client's own
 * records, or a product that is neither installed nor playable. An unknown product is still
 * emitted — its db code is the best available launch code — with the install folder's name as
 * its title and no metadata. Whether the install dir exists is the scan's check, so this stays
 * pure.
 */
export const toEntry = (
	p: ProductInstall,
): (ProviderEntry & { detect: { install_dir: string } }) | undefined => {
	const id = p.productCode || p.uid;
	if (
		!id ||
		CLIENT_PRODUCTS.has(p.productCode.toLowerCase()) ||
		CLIENT_PRODUCTS.has(p.uid.toLowerCase())
	) {
		return undefined;
	}
	const dir = normalizeInstallDir(p.installPath);
	if (!(p.installed || p.playable) || !dir) return undefined;
	const game = gameFor(p);
	const launch = game?.launch ?? id;
	if (!LAUNCH_CODE.test(launch)) return undefined;
	return {
		external_id: id,
		title: game?.title ?? path.win32.basename(dir),
		launch: { kind: "battlenet", value: launch },
		// The host spawns the Battle.net client, which hands off: the install dir is how it tells
		// when the game itself exits.
		detect: { install_dir: dir },
		platform: "PC",
		...(game ? META[game.launch] : {}),
	};
};

/** The tile that opens Battle.net itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:battlenet",
					title: "Battle.net",
					role: "launcher",
					icon: "battlenet",
					launch: { kind: "launcher_ui", value: "battlenet" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	name: "battlenet",
	title: "Battle.net",
	configSchema: BattlenetConfig,
	launchers: launcherEntries,

	// A product.db this sandbox may not read still means Battle.net is here: `wants` asks for
	// its folder, and reporting absent would hide the prompt behind "0 entries".
	detect: (cfg) =>
		Effect.sync(
			() =>
				process.platform === "win32" &&
				(fileAccess(productDbPath(cfg)) !== "missing" ||
					fileAccess(clientExe()) !== "missing"),
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			const out: ProviderEntry[] = [];
			if (process.platform !== "win32") return out;
			for (const p of readProductDb(productDbPath(cfg))) {
				const entry = toEntry(p);
				// A product whose folder is gone (moved drive, manual delete) gets no tile. One this
				// sandbox may not read stays: the host launches it and watches its folder itself.
				if (!entry || dirAccess(entry.detect.install_dir) === "missing")
					continue;
				if (!gameFor(p)) {
					yield* Effect.logDebug(
						`unknown Battle.net product ${entry.external_id}: launching with the db code as-is`,
					);
				}
				out.push(entry);
			}
			return out;
		}),

	// The Agent folder holds product.db and nothing else this reads, so its own files are enough;
	// a host that does not know `files` asks for the folder.
	wants: (cfg) => [{ path: path.dirname(productDbPath(cfg)), files: true }],

	// The Agent rewrites product.db on every install, update and removal.
	watchDirs: (cfg) => {
		const dir = path.dirname(productDbPath(cfg));
		return isDir(dir) ? [dir] : [];
	},
});
