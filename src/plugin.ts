// The Bottles library source: the programs you added to your Bottles prefixes, in the host's
// library. `scan` reads each bottle's `bottle.yml` and publishes an `exec` entry naming one of the
// two `bottles-cli` templates in our package manifest — the host builds the command line itself.
// Everything else — store claim, sync engine, `__config`, the CLI verbs — is the kit's.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	confinedJoin,
	defineLibraryPlugin,
	fileUrl,
	isDir,
	isFile,
	listDir,
	readTextCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import { parse as parseYaml } from "yaml";

const BottlesConfig = Schema.Struct({
	/** Where the bottle folders live, when not in one of the standard places. */
	bottlesDir: Schema.optionalKey(
		Schema.String.annotate({
			title: "Bottles directory",
			description:
				"Absolute path to the directory holding your bottle folders. Leave empty to find it automatically.",
		}),
	),
	/** Publish a tile that opens Bottles itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show a Bottles tile",
		description: "Add a tile that opens Bottles itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});

/** The Flatpak build's data dir. A bottle under it is only reachable through the Flatpak's CLI. */
const flatpakData = (): string =>
	path.join(os.homedir(), ".var/app/com.usebottles.bottles/data");

/** Bottle roots before existence filtering: the override, `$XDG_DATA_HOME`, the classic path, Flatpak. */
export const bottleRootCandidates = (cfg: {
	bottlesDir?: string;
}): string[] => {
	const home = os.homedir();
	const xdg = process.env.XDG_DATA_HOME || path.join(home, ".local/share");
	return [
		...new Set([
			...(cfg.bottlesDir ? [cfg.bottlesDir] : []),
			path.join(xdg, "bottles/bottles"),
			path.join(home, ".local/share/bottles/bottles"),
			path.join(flatpakData(), "bottles/bottles"),
		]),
	];
};

/**
 * Bottle roots that exist: the override, `$XDG_DATA_HOME`, the classic path, Flatpak. One folder
 * under two spellings scans once (Fedora Atomic links `/home` to `var/home`).
 */
export const bottleRoots = (cfg: { bottlesDir?: string }): string[] => {
	const out = new Map<string, string>();
	for (const root of bottleRootCandidates(cfg))
		if (isDir(root) && !out.has(real(root))) out.set(real(root), root);
	return [...out.values()];
};

/** `p` resolved, or as written when it does not resolve. Paths compare resolved. */
const real = (p: string): string => {
	try {
		return fs.realpathSync(p);
	} catch {
		return p;
	}
};

/** One stored program: what `bottles-cli run -b <bottle> -p <name>` needs, plus detect hints. */
export interface BottleProgram {
	readonly bottleDir: string;
	/** The program's uuid — its `External_Programs` key. */
	readonly id: string;
	/** `Name` from bottle.yml: what `-b` resolves. */
	readonly bottle: string;
	/** What `-p` matches. */
	readonly name: string;
	readonly exe?: string;
	readonly installDir?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A program's exe as a host path. Bottles stores either the Unix path its file chooser returned
 * or a Windows path inside the prefix; only `C:\` maps (Bottles' own `get_exe_parent_dir` does the
 * same), confined to `drive_c` because the value comes from a user-editable file.
 */
const exePath = (bottleDir: string, p: unknown): string | undefined => {
	if (typeof p !== "string") return undefined;
	if (p.startsWith("/")) return p;
	const win = /^[Cc]:\\(.+)$/.exec(p);
	return win?.[1]
		? confinedJoin(path.join(bottleDir, "drive_c"), win[1])
		: undefined;
};

interface ParsedBottle {
	readonly programs: BottleProgram[];
	/** Folders the metadata names, before the current sandbox's existence check. */
	readonly wanted: string[];
}

/** Programs and named folders in `<dir>/bottle.yml`; empty on missing or unparsable state. */
const parseBottleDetail = (dir: string): ParsedBottle => {
	const text = readTextCapped(path.join(dir, "bottle.yml"));
	if (text === undefined) return { programs: [], wanted: [] };
	let doc: unknown;
	try {
		doc = parseYaml(text);
	} catch {
		return { programs: [], wanted: [] };
	}
	if (!isRecord(doc)) return { programs: [], wanted: [] };
	const bottle =
		typeof doc.Name === "string" && doc.Name !== ""
			? doc.Name
			: path.basename(dir);
	const programs = isRecord(doc.External_Programs) ? doc.External_Programs : {};
	const out: BottleProgram[] = [];
	const wanted = new Set<string>();
	for (const [id, p] of Object.entries(programs)) {
		// `removed: true` is how Bottles hides a program without forgetting its settings.
		if (!isRecord(p) || p.removed === true) continue;
		if (typeof p.name !== "string" || p.name === "") continue;
		const exe = exePath(dir, p.path);
		const folder =
			typeof p.folder === "string" && p.folder.startsWith("/")
				? p.folder
				: exe && path.dirname(exe);
		if (exe) wanted.add(path.dirname(exe));
		if (folder) wanted.add(folder);
		out.push({
			bottleDir: dir,
			id,
			bottle,
			name: p.name,
			...(exe && isFile(exe) ? { exe } : {}),
			...(folder && isDir(folder) ? { installDir: folder } : {}),
		});
	}
	return { programs: out, wanted: [...wanted] };
};

/** Programs stored in `<dir>/bottle.yml`. Empty for a missing, oversized or unparsable file. */
export const parseBottle = (dir: string): BottleProgram[] =>
	parseBottleDetail(dir).programs;

/** Every stored program under a bottles root, bottles in name order. */
export const scanRoot = (root: string): BottleProgram[] =>
	listDir(root)
		.sort()
		.flatMap((name) => parseBottle(path.join(root, name)));

/**
 * Bottle roots, their parents (`library.yml` and `umu/covers` live there), and any program
 * paths outside the root. Candidate roots stay unfiltered so the host can classify them.
 */
export const wantedDirs = (cfg: { bottlesDir?: string }): string[] => {
	const roots = bottleRootCandidates(cfg);
	return [
		...new Set([
			...roots,
			...roots.map(path.dirname),
			...roots.flatMap((root) =>
				listDir(root)
					.sort()
					.flatMap((name) => parseBottleDetail(path.join(root, name)).wanted),
			),
		]),
	];
};

/**
 * Covers from `library.yml`, the Library view's list beside the bottles dir, keyed like launch
 * keys (`<bottleDir>/<programId>`). `grid:<file>` lives in the bottle's `grids/`, `umu-grid:<file>`
 * in `umu/covers/` — Bottles' own `ThumbnailManager` rules. Only a bare file name that exists counts:
 * the file is user-editable, and its value becomes a path the host serves.
 */
export const libraryCovers = (root: string): Map<string, string> => {
	const base = path.dirname(root);
	const out = new Map<string, string>();
	const text = readTextCapped(path.join(base, "library.yml"));
	if (text === undefined) return out;
	let doc: unknown;
	try {
		doc = parseYaml(text);
	} catch {
		return out;
	}
	if (!isRecord(doc)) return out;
	for (const e of Object.values(doc)) {
		if (!isRecord(e) || typeof e.id !== "string") continue;
		if (typeof e.thumbnail !== "string") continue;
		const [scheme, file] = e.thumbnail.split(/:(.*)/s, 2);
		if (!file || path.basename(file) !== file) continue;
		const where = isRecord(e.bottle) ? e.bottle.path : undefined;
		if (typeof where !== "string" || where === "") continue;
		const bottleDir = path.isAbsolute(where) ? where : path.join(root, where);
		const cover =
			scheme === "grid"
				? path.join(bottleDir, "grids", file)
				: scheme === "umu-grid"
					? path.join(base, "umu", "covers", file)
					: undefined;
		if (cover && isFile(cover)) out.set(`${real(bottleDir)}/${e.id}`, cover);
	}
	return out;
};

export const toEntry = (p: BottleProgram, cover?: string): ProviderEntry => ({
	external_id: `${path.basename(p.bottleDir)}/${p.id}`,
	title: p.name,
	// The host runs one of the two `exec` templates in our package manifest; we supply the bottle
	// and program NAMES, which is all bottles-cli matches on. A bottle under the Flatpak data dir
	// is invisible to a native `bottles-cli` and vice versa, so its location picks the template;
	// PATH only breaks the tie for a custom directory.
	launch: {
		kind: "exec",
		value: usesFlatpak(p.bottleDir) ? "flatpak" : "native",
		args: [
			{ name: "bottle", value: p.bottle },
			{ name: "program", value: p.name },
		],
	},
	...(cover ? { art: { portrait: fileUrl(cover) } } : {}),
	// `bottles-cli run` hands off to wine, so the install dir is what lets the host see the
	// program exit.
	...(p.installDir
		? {
				detect: { install_dir: p.installDir, ...(p.exe ? { exe: p.exe } : {}) },
			}
		: {}),
	platform: "PC",
});

/** Which of the manifest's two templates reaches this bottle. */
export const usesFlatpak = (bottleDir: string): boolean =>
	real(bottleDir).startsWith(`${real(flatpakData())}/`) ||
	Bun.which("bottles-cli") === null;

const linux = process.platform === "linux";

/** The tile that opens Bottles itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:bottles",
					title: "Bottles",
					role: "launcher",
					icon: "bottles",
					launch: { kind: "launcher_ui", value: "bottles" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	// One string: plugin id, provider id and store claim, matching the package and repo names.
	name: "bottles",
	title: "Bottles",
	configSchema: BottlesConfig,
	launchers: launcherEntries,

	detect: (cfg) => Effect.sync(() => linux && bottleRoots(cfg).length > 0),

	scan: (cfg) =>
		Effect.sync(() =>
			linux
				? bottleRoots(cfg).flatMap((root) => {
						const covers = libraryCovers(root);
						return scanRoot(root).map((p) =>
							toEntry(p, covers.get(`${real(p.bottleDir)}/${p.id}`)),
						);
					})
				: [],
		),

	wants: wantedDirs,

	// `bottle.yml` sits one level below each root; the kit's watcher is recursive on Linux.
	watchDirs: bottleRoots,
});
