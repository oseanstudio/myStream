// The Xbox / Game Pass library source: your installed GDK titles, in the host's library.
//
// Everything below `scan` is Xbox-specific parsing. Everything else — claiming the `xbox` store so
// these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface, the console registration, and the `detect` / `scan` / `parity` / `uninstall` CLI verbs —
// comes from `defineLibraryPlugin`.
//
// Ported from crates/punktfunk-host/src/library/xbox.rs, with ONE deliberate change, and it is the
// whole reason this plugin has a different launch kind from the scanner it replaces:
//
//   The host's scanner resolved each package's PackageFamilyName by enumerating
//   %ProgramData%\Microsoft\Windows\AppRepository\Packages. Measured on hardware 2026-08-06, that
//   directory is UnauthorizedAccessException for NT AUTHORITY\LocalService — the principal the
//   plugin runner runs as — while the host service (LocalSystem) reads all 348 entries.
//
// So this plugin does NOT resolve the PFN. It emits `<Identity>!<AppId>` under the `xbox` launch
// kind — both read straight out of MicrosoftGame.config, which IS readable de-privileged — and the
// host completes the AUMID at launch time. That keeps D1 (the plugin supplies a validated value,
// the host builds the command) and, unlike caching a PFN at install time, cannot go stale when a
// package update changes the publisher hash.
import * as path from "node:path";
import {
	defineLibraryPlugin,
	fileAccess,
	grantCommand,
	isFile,
	listDir,
	MAX_MANIFEST_BYTES,
	readTextCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { XMLParser } from "fast-xml-parser";

const XboxConfig = Schema.Struct({
	/**
	 * Extra `XboxGames` roots to scan, for an install folder that isn't a drive-root default.
	 * Annotated because the console's generic settings form derives its label and help from these.
	 */
	roots: Schema.Array(Schema.String)
		.annotate({
			title: "Extra game folders",
			description:
				"Absolute paths to additional XboxGames folders. Drive-root defaults are always scanned.",
		})
		.pipe(
			Schema.withDecodingDefaultKey(Effect.succeed([]), {
				encodingStrategy: "omit",
			}),
		),
	/**
	 * Publish a tile that opens the Xbox app itself (design D4). OFF by default, and refused by the
	 * host today: `launcher_ui` has no verified `"xbox"` activation yet, so a tile would be a card
	 * that does nothing. The switch exists so enabling it later is a one-line change.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show an Xbox app tile",
		description:
			"Add a tile that opens the Xbox app itself. Not supported by the host yet.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false), {
			encodingStrategy: "omit",
		}),
	),
});

/**
 * Default GDK install roots: `<drive>:\XboxGames` on every fixed drive C–Z, exactly as the host's
 * scanner did. A custom folder (the undocumented `.GamingRoot`) is not covered — the `roots` config
 * field is the escape hatch. Pure-UWP Store games under the ACL-locked `WindowsApps` are missed the
 * same way they always were.
 */
const defaultRoots = (): string[] => {
	const out: string[] = [];
	for (let c = "C".charCodeAt(0); c <= "Z".charCodeAt(0); c++) {
		out.push(`${String.fromCharCode(c)}:\\XboxGames`);
	}
	return out;
};

/** What one `MicrosoftGame.config` yields, before the entry is assembled. */
export interface GameConfig {
	readonly identity: string;
	readonly appId: string;
	readonly title: string;
	readonly storeId: string;
}

const parser = new XMLParser({
	ignoreAttributes: false,
	attributeNamePrefix: "@",
});

/**
 * Parse a `MicrosoftGame.config`.
 *
 * `identity` is `<Identity Name>`; `appId` is the first `<Executable>`'s `Id` (the AUMID app id,
 * typically "Game"). The title prefers `ShellVisuals@DefaultDisplayName`, but that can be an
 * unresolved `ms-resource:` reference — in which case it falls back to the install folder name, then
 * to the package name. All three fallbacks are carried over from the Rust scanner, because the
 * parity gate compares the resulting titles.
 */
export const parseGameConfig = (
	text: string,
	folder?: string,
): GameConfig | undefined => {
	let doc: Record<string, unknown>;
	try {
		doc = parser.parse(text) as Record<string, unknown>;
	} catch {
		return undefined;
	}
	const root = doc.Game as Record<string, unknown> | undefined;
	if (!root) return undefined;

	const identity = (root.Identity as Record<string, unknown> | undefined)?.[
		"@Name"
	];
	if (typeof identity !== "string" || !identity) return undefined;

	// `ExecutableList` holds one or many `Executable`; the XML parser collapses a single child to
	// an object rather than an array, so both shapes have to be accepted.
	const list = root.ExecutableList as Record<string, unknown> | undefined;
	const execs = list?.Executable;
	const first = Array.isArray(execs) ? execs[0] : execs;
	const appId = (first as Record<string, unknown> | undefined)?.["@Id"];
	if (typeof appId !== "string" || !appId) return undefined;

	const ddn = (root.ShellVisuals as Record<string, unknown> | undefined)?.[
		"@DefaultDisplayName"
	];
	const displayName =
		typeof ddn === "string" && ddn && !ddn.startsWith("ms-resource")
			? ddn
			: undefined;

	const storeIdRaw = root.StoreId;
	const storeId =
		typeof storeIdRaw === "string"
			? storeIdRaw
			: typeof storeIdRaw === "number"
				? String(storeIdRaw)
				: "";

	return {
		identity,
		appId,
		title: displayName ?? folder ?? identity,
		storeId,
	};
};

/**
 * The tile that opens the Xbox app itself (design D4) — see the `launcher` config field. Empty
 * until the host has a verified `launcher_ui` activation for it; emitting one now would be refused
 * with a 400, which is the host saying exactly that.
 *
 * Its brand mark is already shipped by every client under the token `"xbox"`
 * (punktfunk/assets/launcher-icons), so the entry this returns one day carries `icon: "xbox"` and
 * needs no client release to look right.
 */
export const launcherEntries = (_cfg: {
	launcher?: boolean;
}): ProviderEntry[] => [];

/** Every root to scan: the drive-root defaults plus whatever the operator added. */
const roots = (cfg: { roots?: readonly string[] }): string[] => [
	...defaultRoots(),
	...(cfg.roots ?? []),
];

/**
 * Every GDK title under `all`, plus the config files we could SEE but not read. Split out of the
 * plugin body so the walk is testable against a temp tree — the kit wraps `scan`, so calling it
 * directly is not possible.
 */
export const scanRoots = (
	all: readonly string[],
): { entries: ProviderEntry[]; blocked: string[] } => {
	const entries: ProviderEntry[] = [];
	const seen = new Set<string>();
	const blocked: string[] = [];
	for (const root of all) {
		for (const folder of listDir(root)) {
			// The presence of Content\MicrosoftGame.config is the GAME marker — that is what
			// separates a GDK title from an ordinary UWP app.
			const cfgPath = path.join(
				root,
				folder,
				"Content",
				"MicrosoftGame.config",
			);
			// A folder with no config is simply not a game and stays silent; one we may not read
			// IS a game we are dropping, so it is collected and reported.
			const access = fileAccess(cfgPath);
			if (access === "denied") {
				blocked.push(cfgPath);
				continue;
			}
			if (access !== "ok") continue;
			// Capped like every other untrusted on-disk manifest: a planted multi-GB config must
			// not OOM us during enumeration (security-review 2026-07-17). A real one is a few KB.
			const text = readTextCapped(cfgPath, MAX_MANIFEST_BYTES);
			if (!text) continue;

			const g = parseGameConfig(text, folder);
			if (!g) continue;

			// The host keyed entries by StoreId when present, else the PFN. The PFN is exactly what
			// this plugin cannot resolve — so the Identity stands in for it. Both are stable per
			// package, so ids stay stable across syncs.
			const externalId = g.storeId || g.identity;
			if (seen.has(externalId)) continue;
			seen.add(externalId);

			entries.push({
				external_id: externalId,
				title: g.title,
				// `<Identity>!<AppId>` — the host resolves the publisher hash and builds the AUMID
				// at launch (it can read AppRepository; this process cannot).
				launch: { kind: "xbox", value: `${g.identity}!${g.appId}` },
				// The install dir is the only detect signal available: the Xbox app activates the
				// package and exits, so the host never owns the game's process.
				detect: { install_dir: path.join(root, folder) },
				platform: "PC",
			});
		}
	}
	return { entries, blocked };
};

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too.
	name: "xbox",
	title: "Xbox / Game Pass",
	configSchema: XboxConfig,

	detect: (cfg) =>
		Effect.sync(() =>
			roots(cfg).some((r) =>
				listDir(r).some((d) =>
					isFile(path.join(r, d, "Content", "MicrosoftGame.config")),
				),
			),
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			const { entries, blocked } = scanRoots(roots(cfg));
			// Games we can see and cannot read. Silence here reads as "no Xbox games installed",
			// which is the one failure this account's de-privileging makes easy to hit.
			const first = blocked[0];
			if (first !== undefined) {
				const grant = grantCommand(first);
				yield* Effect.logWarning(
					`${blocked.length} Xbox title(s) skipped: the plugin runner cannot read their ` +
						`MicrosoftGame.config. First: ${first}` +
						`${grant ? ` — grant it with: ${grant}` : ""}`,
				);
			}
			return entries;
		}),

	launchers: launcherEntries,

	// Art is NOT emitted here. Xbox covers come from the unofficial displaycatalog keyed by StoreId,
	// which the host's background warmer already resolves and caches by entry id — keeping it there
	// means this plugin makes no network calls at all.

	// Installing or removing a title rewrites its root.
	watchDirs: (cfg) => roots(cfg).filter((r) => listDir(r).length > 0),
});
