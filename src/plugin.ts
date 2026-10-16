// The Ubisoft Connect library source: your installed Ubisoft games, in the host's library.
// Connect registers each install as a numeric subkey of `SOFTWARE\Ubisoft\Launcher\Installs`:
// machine-wide under HKLM `WOW6432Node`, per-user in the user's own hive. Launching goes through
// `uplay://launch/<id>/0`, so Connect owns the process and `detect` shows the exit.
//
// Covers and the publisher come from Connect's own `configurations` cache, which names each
// game's images on Ubisoft's asset CDN. The scan reads it offline; the client fetches the images.
//
// Windows only: no Linux client exists (Heroic and Lutris cover it there), and `reg.exe` never
// runs elsewhere, so `detect` is false and `scan` is `[]` with no platform branch.
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import {
	confinedJoin,
	defineLibraryPlugin,
	dirAccess,
	fileAccess,
	isDir,
	listDir,
	parseRegQuery,
	parseRegSubKeys,
	type RegValue,
	readBytesCapped,
	spawnAgainIfKilled,
} from "@punktfunk/plugin-kit/library";
import type { Artwork, ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { parse as parseYaml } from "yaml";

const INSTALLS = "SOFTWARE\\Ubisoft\\Launcher\\Installs";
/** 32-bit Ubisoft Connect writes under `WOW6432Node`; a 64-bit reader takes the explicit path. */
const HKLM_LAUNCHER =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher";
const HKLM_INSTALLS = `${HKLM_LAUNCHER}\\Installs`;
const UNINSTALL_KEY =
	"HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall";

/** Where Connect's images live; `configurations` names the files. Playnite uses the same base. */
const ASSETS =
	"https://ubistatic3-a.akamaihd.net/orbit/uplay_launcher_3_0/assets/";
const CONFIGURATIONS = path.join("cache", "configuration", "configurations");
/** A few hundred KB on a real box; the cap keeps a planted giant from exhausting the scan. */
const MAX_CONFIGURATIONS_BYTES = 32 * 1024 * 1024;
/** `%SystemDrive%`, not a literal `C:` — Windows is not always installed on C. */
const USERS_ROOT = `${process.env.SystemDrive ?? "C:"}\\Users`;

/** Nothing to configure: the registry is the only source, and its location never changes. */
const UbisoftConfig = Schema.Struct({
	/** Publish a tile that opens Ubisoft Connect itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show a Ubisoft Connect tile",
		description: "Add a tile that opens Ubisoft Connect itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** An entry whose install dir is known — `scan` checks it exists before publishing. */
export type UbisoftEntry = ProviderEntry & {
	readonly detect: { readonly install_dir: string; readonly exe?: string };
};

/** Digits only — the host refuses anything else as a `uplay` launch value. */
export const validGameId = (id: string): boolean => /^\d+$/.test(id);

/**
 * Is this `HKEY_USERS` subkey a signed-in user's own hive? Service accounts (`S-1-5-18`…),
 * `.DEFAULT` and the `<SID>_Classes` twins never hold a Ubisoft install.
 */
export const userSid = (name: string): boolean =>
	/^S-1-(5-21|12-1)(-\d+)+$/.test(name);

/**
 * `InstallDir` as Ubisoft writes it (`D:/Games/Far Cry 6/`) into the shape the host compares
 * process paths against: backslashes, no trailing separator. A drive root keeps its separator —
 * `D:` alone would be drive-relative. Empty in, `undefined` out.
 */
export const normalizeInstallDir = (raw: string): string | undefined => {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	const p = path.win32.normalize(trimmed);
	return p.length > 3 && p.endsWith("\\") ? p.slice(0, -1) : p;
};

/** The uninstall entry's `DisplayName`, else the install dir's leaf folder, else the bare id. */
export const titleFor = (
	id: string,
	installDir: string,
	displayName?: string,
): string =>
	displayName?.trim() || path.win32.basename(installDir).trim() || id;

const value = (
	values: ReadonlyArray<RegValue>,
	name: string,
): string | undefined =>
	values.find((v) => v.name.toLowerCase() === name.toLowerCase())?.data;

/**
 * One entry from what the registry says about `id`: the `Installs\<id>` values and the matching
 * `Uplay Install <id>` uninstall entry's values (empty when Ubisoft wrote none). `undefined` for a
 * non-numeric id or a missing `InstallDir` — a record carrying only `InstallState` is a residual,
 * not an install. Pure — whether the dir exists is `scan`'s check.
 */
export const toEntry = (
	id: string,
	install: ReadonlyArray<RegValue>,
	uninstall: ReadonlyArray<RegValue>,
): UbisoftEntry | undefined => {
	if (!validGameId(id)) return undefined;
	const dir = normalizeInstallDir(value(install, "InstallDir") ?? "");
	if (!dir) return undefined;
	return {
		external_id: id,
		title: titleFor(id, dir, value(uninstall, "DisplayName")),
		// The host composes the `uplay://launch/<id>/0` URI itself; the value stays the bare id.
		launch: { kind: "uplay", value: id },
		detect: { install_dir: dir },
		platform: "PC",
	};
};

/** First record per id wins: the roots are walked most authoritative first. */
export const dedupeById = (
	entries: ReadonlyArray<UbisoftEntry>,
): UbisoftEntry[] => {
	const seen = new Set<string>();
	return entries.filter((e) => {
		if (seen.has(e.external_id)) return false;
		seen.add(e.external_id);
		return true;
	});
};

/**
 * `configurations` → Ubisoft game id → that product's YAML. The file is a protobuf collection:
 * field 1 repeated `{1: game id, 2: install id, 3: YAML}` (Playnite's `UplayCacheGame`). The walk
 * stops at the first malformed record and keeps what it read.
 */
export const parseConfigurations = (buf: Uint8Array): Map<string, string> => {
	const out = new Map<string, string>();
	let i = 0;
	const varint = (end: number): number | undefined => {
		let v = 0;
		let shift = 0;
		while (i < end && shift < 49) {
			const b = buf[i++]!;
			v += (b & 0x7f) * 2 ** shift;
			shift += 7;
			if (b < 0x80) return v;
		}
		return undefined;
	};
	while (i < buf.length && buf[i] === 0x0a) {
		i += 1;
		const len = varint(buf.length);
		if (len === undefined || i + len > buf.length) break;
		const end = i + len;
		let id: number | undefined;
		let yaml: string | undefined;
		while (i < end) {
			const key = varint(end);
			if (key === 0x08) id = varint(end);
			else if (key === 0x10) varint(end);
			else if (key === 0x1a) {
				const l = varint(end);
				if (l === undefined || i + l > end) break;
				yaml = new TextDecoder().decode(buf.subarray(i, i + l));
				i += l;
			} else break;
		}
		if (id !== undefined && yaml !== undefined) out.set(String(id), yaml);
		i = end;
	}
	return out;
};

/** What one product's YAML adds to its entry. */
export interface UbiProduct {
	readonly art?: Artwork;
	readonly publisher?: string;
	/** The first launch executable, relative to the install dir. */
	readonly exe?: string;
}

const at = (x: unknown, ...keys: (string | number)[]): unknown =>
	keys.reduce<unknown>(
		(o, k) =>
			o !== null && typeof o === "object"
				? (o as Record<string | number, unknown>)[k]
				: undefined,
		x,
	);
const str = (x: unknown): string | undefined =>
	typeof x === "string" && x.trim() !== "" ? x.trim() : undefined;

/**
 * One product's YAML → art on Ubisoft's CDN, the publisher and the launch exe. `root` values are
 * often placeholders (`THUMBIMAGE`) that `localizations.default` resolves to a file name. Only a
 * hash-named jpg/png becomes a URL. The thumb (≈240×280) is the cover Connect shows.
 */
export const productFromYaml = (yaml: string): UbiProduct => {
	let doc: unknown;
	try {
		doc = parseYaml(yaml);
	} catch {
		return {};
	}
	const loc = at(doc, "localizations", "default");
	const resolve = (v: unknown) => {
		const s = str(v);
		return s === undefined ? undefined : (str(at(loc, s)) ?? s);
	};
	const asset = (v: unknown) => {
		const name = resolve(v);
		return name && /^[0-9a-f]{32}\.(jpg|png)$/i.test(name)
			? ASSETS + name
			: undefined;
	};
	const portrait = asset(at(doc, "root", "thumb_image"));
	const hero = asset(at(doc, "root", "background_image"));
	const logo = asset(at(doc, "root", "logo_image"));
	const art: Artwork = {
		...(portrait ? { portrait } : {}),
		...(hero ? { hero, header: hero } : {}),
		...(logo ? { logo } : {}),
	};
	const publisher = resolve(at(doc, "root", "installer", "publisher"));
	const exe =
		str(
			at(
				doc,
				"root",
				"start_game",
				"offline",
				"executables",
				0,
				"path",
				"relative",
			),
		) ??
		str(
			at(
				doc,
				"root",
				"start_game",
				"online",
				"executables",
				0,
				"path",
				"relative",
			),
		);
	return {
		...(Object.keys(art).length > 0 ? { art } : {}),
		...(publisher ? { publisher } : {}),
		...(exe ? { exe } : {}),
	};
};

/**
 * Lay a product over its registry entry. The exe is confined to the install dir: the cache is
 * user-writable, and an escaping path would name an arbitrary process as the game.
 */
export const withProduct = (
	e: UbisoftEntry,
	yaml: string | undefined,
): UbisoftEntry => {
	if (!yaml) return e;
	const p = productFromYaml(yaml);
	const exe = p.exe ? confinedJoin(e.detect.install_dir, p.exe) : undefined;
	return {
		...e,
		...(p.art ? { art: p.art } : {}),
		...(p.publisher ? { publisher: p.publisher } : {}),
		...(exe ? { detect: { ...e.detect, exe } } : {}),
	};
};

/**
 * `reg.exe query <key>` stdout, or `undefined` off Windows and for a key the caller cannot read.
 * The kit's reader is HKLM-only by design; the user hives need the same spawn with full hive
 * names, which is what `parseRegSubKeys` matches output rows against.
 */
const reg = (key: string): string | undefined => {
	if (process.platform !== "win32") return undefined;
	// Bun on Windows kills the first timed spawn after an idle loop; that must not read as
	// "no installs", which would reconcile the store empty.
	const r = spawnAgainIfKilled(() =>
		spawnSync("reg.exe", ["query", key], {
			encoding: "utf8",
			windowsHide: true,
			timeout: 10_000,
			maxBuffer: 4 * 1024 * 1024,
		}),
	);
	return r.status === 0 && typeof r.stdout === "string" ? r.stdout : undefined;
};
const subKeys = (key: string): string[] => parseRegSubKeys(reg(key) ?? "", key);
const values = (key: string): RegValue[] => parseRegQuery(reg(key) ?? "");

/**
 * Every `Installs` key that can hold a record, machine hive first. `HKEY_CURRENT_USER` is the
 * operator's hive only when the CLI runs as the operator; under the runner's LocalService it is
 * an empty service hive, and the signed-in user's records are reached through `HKEY_USERS\<SID>`
 * once that key is granted to LocalService (README).
 */
const installRoots = (): string[] => [
	HKLM_INSTALLS,
	`HKEY_CURRENT_USER\\${INSTALLS}`,
	...subKeys("HKEY_USERS")
		.filter(userSid)
		.map((sid) => `HKEY_USERS\\${sid}\\${INSTALLS}`),
];

/**
 * Every install any hive lists whose directory still exists, one entry per game id. A directory
 * this sandbox may not read still exists: the host launches the game and watches it itself.
 */
const installed = (): UbisoftEntry[] =>
	dedupeById(
		installRoots().flatMap((root) =>
			subKeys(root)
				.filter(validGameId)
				.flatMap((id) => {
					const entry = toEntry(
						id,
						values(`${root}\\${id}`),
						values(`${UNINSTALL_KEY}\\Uplay Install ${id}`),
					);
					return entry && dirAccess(entry.detect.install_dir) !== "missing"
						? [entry]
						: [];
				}),
		),
	);

/** `configurations` under Connect's install dir, then in each profile's `%LocalAppData%`. */
const configurationFiles = (): string[] => {
	const dir = value(values(HKLM_LAUNCHER), "InstallDir");
	return [
		...(dir ? [path.join(dir, CONFIGURATIONS)] : []),
		...listDir(USERS_ROOT).map((user) =>
			path.join(
				USERS_ROOT,
				user,
				"AppData",
				"Local",
				"Ubisoft Game Launcher",
				CONFIGURATIONS,
			),
		),
	];
};

/** The tile that opens Ubisoft Connect itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:ubisoft",
					title: "Ubisoft Connect",
					role: "launcher",
					icon: "ubisoft",
					launch: { kind: "launcher_ui", value: "ubisoft" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "ubisoft",
	title: "Ubisoft Connect",
	configSchema: UbisoftConfig,
	launchers: launcherEntries,

	// The client key alone counts: a fresh Connect install with no games is present, not absent.
	detect: () =>
		Effect.sync(
			() =>
				value(values(HKLM_LAUNCHER), "InstallDir") !== undefined ||
				installRoots().some((root) => subKeys(root).length > 0),
		),

	scan: () =>
		Effect.gen(function* () {
			const games = installed();
			if (games.length === 0) return games;
			const files = configurationFiles();
			const file = files.find((f) => fileAccess(f) === "ok");
			if (!file) {
				// Connect usually keeps the cache in the user's profile, which this plugin cannot
				// read. The games still sync; only their covers wait for the grant.
				const denied = files.find((f) => fileAccess(f) === "denied");
				if (denied) {
					yield* Effect.logWarning(
						`Ubisoft covers need read access to ${denied}. Grant it once, from an ` +
							`elevated prompt: punktfunk-host plugins grant ubisoft "${path.win32.dirname(denied)}"`,
					);
				}
				return games;
			}
			const products = parseConfigurations(
				readBytesCapped(file, MAX_CONFIGURATIONS_BYTES) ?? new Uint8Array(),
			);
			return games.map((g) => withProduct(g, products.get(g.external_id)));
		}),

	// Installs and removals happen in the registry, which no filesystem watch sees; the kit's poll
	// covers those. Watching the readable install dirs makes an update or a delete land promptly.
	watchDirs: () =>
		installed()
			.map((e) => e.detect.install_dir)
			.filter(isDir),
});
