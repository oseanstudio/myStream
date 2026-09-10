// The GOG library source: your installed GOG games, in the host's library.
//
// Everything below `scan` is GOG-specific parsing. Everything else — claiming the `gog` store so
// these entries keep the ids the host's own scanner gave them, the sync engine, the `__config`
// surface the console renders settings from, the console registration, and the `detect` / `scan` /
// `parity` / `uninstall` CLI verbs — comes from `defineLibraryPlugin`.
//
// Ported from the host's in-tree scanner (crates/punktfunk-host/src/library/gog.rs). GOG launches
// the game's exe DIRECTLY — Galaxy is never involved — so the launch value stays the host's
// tab-separated `<exe>\t<args>\t<workdir>` spawn triple under the `gog` kind, and the host still
// owns turning that into a process (D1).
//
// Runs under the plugin runner's principal, which on Windows is NT AUTHORITY\LocalService. Verified
// on hardware 2026-08-06: HKLM is readable there (`HKLM\...\Valve\Steam` answered), so the registry
// walk below works de-privileged. `HKCU` and user profiles are NOT readable, which is why nothing
// here reaches for either.
import {
	confinedJoin,
	defineLibraryPlugin,
	isDir,
	readJsonCapped,
	regQueryValue,
	regSubKeys,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

/**
 * 32-bit GOG writes under `WOW6432Node`; a 64-bit reader takes the explicit path. This is the same
 * key the host's scanner read, so the product ids — and therefore the entry ids — are identical.
 */
const GAMES_KEY = "HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games";

const GogConfig = Schema.Struct({
	/**
	 * Publish a tile that opens GOG Galaxy itself (design D4). OFF by default, and refused by the
	 * host today: `launcher_ui` has no verified `"gog"` activation yet, so a tile would be a card
	 * that does nothing. The switch exists so turning it on is a one-line change once the host
	 * learns to open Galaxy.
	 */
	launcher: Schema.Boolean.annotate({
		title: "Show a GOG Galaxy tile",
		description:
			"Add a tile that opens GOG Galaxy itself. Not supported by the host yet.",
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(false), {
			encodingStrategy: "omit",
		}),
	),
});

/** One `playTasks` entry from a `goggame-<id>.info` manifest. */
interface PlayTask {
	readonly type?: string;
	readonly isPrimary?: boolean;
	readonly path?: string;
	readonly arguments?: string;
	readonly workingDir?: string;
}

/**
 * The primary play task from `<install>\goggame-<id>.info`, as the host's spawn triple
 * `(absolute exe, args, working dir)`. Prefers `isPrimary` + `FileTask`, else the first `FileTask`.
 *
 * Paths are resolved against `install` and **confined to it**. A crafted manifest could otherwise
 * point the exe (or the working dir) at an arbitrary program: on Windows a drive prefix, a root, or
 * a `..` component all let a join REPLACE or climb out of the base. That guard is the reason this
 * function refuses rather than falls back — it is carried over verbatim from the Rust scanner
 * (security-review 2026-07-17), and `confinedJoin` is the kit's implementation of the same rule.
 */
export const playTask = (
	install: string,
	id: string,
): { exe: string; args: string; workdir: string } | undefined => {
	const manifest = confinedJoin(install, `goggame-${id}.info`);
	if (!manifest) return undefined;
	const v = readJsonCapped<{ playTasks?: PlayTask[] }>(manifest);
	const tasks = v?.playTasks;
	if (!Array.isArray(tasks)) return undefined;

	const isFileTask = (t: PlayTask) => t.type === "FileTask";
	const pick =
		tasks.find((t) => t.isPrimary === true && isFileTask(t)) ??
		tasks.find(isFileTask);
	if (!pick?.path) return undefined;

	// The exe escaping the install dir refuses the whole entry — never a partial launch.
	const exe = confinedJoin(install, pick.path);
	if (!exe) return undefined;

	// A working dir that escapes falls back to the install root (safe) rather than failing: it is
	// not the thing being executed, so refusing the title over it would cost more than it buys.
	const workdir = pick.workingDir
		? (confinedJoin(install, pick.workingDir) ?? install)
		: install;

	return { exe, args: pick.arguments ?? "", workdir };
};

/**
 * The tile that opens GOG Galaxy itself (design D4) — see the `launcher` config field. Empty until
 * the host has a verified `launcher_ui` activation for Galaxy; emitting one now would be refused
 * with a 400, which is the host telling us exactly this.
 *
 * Its brand mark is already shipped by every client under the token `"gog"`
 * (punktfunk/assets/launcher-icons), so the entry this returns one day carries `icon: "gog"` and
 * needs no client release to look right.
 */
export const launcherEntries = (_cfg: {
	launcher?: boolean;
}): ProviderEntry[] => [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id, store claim, and the id of the built-in scanner this
	// replaces — matching the package and repo names too. That identity chain is what keeps entry
	// ids, GameStream app ids and the operator's enable/disable state intact across the migration.
	name: "gog",
	title: "GOG Galaxy",
	configSchema: GogConfig,

	detect: (_cfg) => Effect.sync(() => regSubKeys(GAMES_KEY).length > 0),

	scan: (_cfg) =>
		Effect.sync(() => {
			const out: ProviderEntry[] = [];
			// The subkey name IS the GOG product id — and therefore the external_id, so the host
			// composes `gog:<id>` byte-identically to the built-in scanner.
			for (const id of regSubKeys(GAMES_KEY)) {
				const key = `${GAMES_KEY}\\${id}`;
				const install = regQueryValue(key, "PATH");
				if (!install || !isDir(install)) continue;

				const task = playTask(install, id);
				// No resolvable play task = nothing to launch. The built-in scanner skipped these
				// too, so the parity gate depends on skipping them here.
				if (!task) continue;

				out.push({
					external_id: id,
					title: regQueryValue(key, "GAMENAME") ?? id,
					launch: {
						kind: "gog",
						value: `${task.exe}\t${task.args}\t${task.workdir}`,
					},
					// GOG runs the game's own exe, so the host owns the process and both detect
					// signals are exact — no launcher hands off here.
					detect: { exe: task.exe, install_dir: install },
					platform: "PC",
				});
			}
			return out;
		}),

	launchers: launcherEntries,

	// Art is NOT emitted here. GOG covers come from the public api.gog.com, which the host's
	// background warmer already resolves and caches by entry id — keeping it there means this
	// plugin makes no network calls at all, and the reconcile payload stays tiny.

	// A game is installed or removed by Galaxy writing the registry, which no filesystem watch can
	// see; the kit's poll is the only trigger. Watch the install roots we know about so a manifest
	// rewrite (an update changing the play task) still lands promptly.
	watchDirs: (_cfg) =>
		regSubKeys(GAMES_KEY)
			.map((id) => regQueryValue(`${GAMES_KEY}\\${id}`, "PATH"))
			.filter((p): p is string => !!p && isDir(p)),
});
