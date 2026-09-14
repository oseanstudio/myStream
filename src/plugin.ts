// The desktop-entry library source: every `.desktop` file that calls itself a game, in the host's
// library. It is the catch-all for titles no store plugin lists — a distro package, a Flatpak, a
// hand-written launcher — and it skips the launchers themselves plus the shortcuts they write.
import * as os from "node:os";
import * as path from "node:path";
import type { PluginLaunchTarget } from "@punktfunk/plugin-kit";
import {
	defineLibraryPlugin,
	fileUrl,
	isDir,
	isFile,
	listDir,
	readTextCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const DesktopConfig = Schema.Struct({
	extraDirs: Schema.optionalKey(
		Schema.Array(Schema.String).annotate({
			title: "Extra directories",
			description:
				"More directories holding .desktop files, scanned after the XDG and Flatpak ones. One absolute path per entry.",
		}),
	),
});

type Config = typeof DesktopConfig.Type;

/** XDG data roots in precedence order, then the two Flatpak export roots. */
export const dataRoots = (): string[] => {
	const home =
		process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share");
	const dirs = (process.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share")
		.split(":")
		.filter(Boolean);
	return [
		home,
		...dirs,
		path.join(home, "flatpak/exports/share"),
		"/var/lib/flatpak/exports/share",
	];
};

/** Where `.desktop` files are looked for: each root's `applications/`, then the operator's extras. */
export const applicationDirs = (cfg: Config): string[] => [
	...new Set([
		...dataRoots().map((r) => path.join(r, "applications")),
		...(cfg.extraDirs ?? []),
	]),
];

const ESCAPES: Record<string, string> = {
	s: " ",
	n: "\n",
	t: "\t",
	r: "\r",
	"\\": "\\",
};

const unescapeValue = (v: string): string =>
	v.replace(/\\([sntr\\])/g, (_, c: string) => ESCAPES[c] ?? c);

/** The `[Desktop Entry]` group as key → unescaped value. Localized keys (`Name[de]`) are dropped. */
export const parseDesktopEntry = (text: string): Map<string, string> => {
	const out = new Map<string, string>();
	let inGroup = false;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line === "" || line.startsWith("#")) continue;
		if (line.startsWith("[")) {
			inGroup = line === "[Desktop Entry]";
			continue;
		}
		if (!inGroup) continue;
		const eq = line.indexOf("=");
		if (eq < 0) continue;
		const key = line.slice(0, eq).trim();
		if (!/^[A-Za-z0-9-]+$/.test(key) || out.has(key)) continue;
		out.set(key, unescapeValue(line.slice(eq + 1).trim()));
	}
	return out;
};

/** Exec with its field codes dropped (`%f`, `%U`, …) and `%%` folded: the line the host's shell runs. */
export const cleanExec = (exec: string): string =>
	exec
		.replace(/%%|\s*%[fFuUdDnNickvm]/g, (m) => (m === "%%" ? "%" : ""))
		.trim();

const LAUNCHER_IDS = new Set([
	"steam",
	"lutris",
	"heroic",
	"com.heroicgameslauncher.hgl",
	"net.lutris.lutris",
	"com.valvesoftware.steam",
	"com.usebottles.bottles",
	"bottles",
	"retroarch",
	"org.libretro.retroarch",
	"io.itch.itch",
	"itch",
]);

// Launchers this library already covers through their own plugins, plus punktfunk's own entries.
const isLauncherId = (id: string): boolean => {
	const bare = id.toLowerCase().replace(/\.desktop$/, "");
	return (
		bare.startsWith("punktfunk") ||
		LAUNCHER_IDS.has(bare) ||
		LAUNCHER_IDS.has(bare.slice(bare.lastIndexOf(".") + 1))
	);
};

// A shortcut a launcher wrote for one of its own games: that title reaches the library through
// the launcher's plugin, with the id and art that plugin gives it.
const LAUNCHER_EXEC =
	/steam:\/\/|lutris:|heroic:\/\/|bottles-cli|flatpak run .*\b(?:com\.valvesoftware\.steam|net\.lutris\.lutris|com\.heroicgameslauncher\.hgl|com\.usebottles\.bottles)\b/i;

const FLATPAK_RUN = /^(?:\S*\/)?flatpak\s+run\s+(.*)$/;
const APP_ID = /^[A-Za-z0-9._-]+$/;

const onPath = (exe: string): boolean =>
	path.isAbsolute(exe)
		? isFile(exe)
		: (process.env.PATH ?? "")
				.split(path.delimiter)
				.some((d) => d !== "" && isFile(path.join(d, exe)));

export interface DesktopGame {
	/** The XDG desktop-file id: the file name, with a subdirectory joined by `-`. */
	readonly id: string;
	readonly name: string;
	readonly exec: string;
	readonly cwd?: string;
	readonly icon?: string;
	/** The Flatpak app id, for an entry that runs through `flatpak run`. */
	readonly flatpak?: string;
	/** `Comment=`: the one-line blurb. */
	readonly comment?: string;
	/** The XDG game subcategories, readable (`ActionGame` → `Action`). */
	readonly genres?: readonly string[];
	readonly keywords?: readonly string[];
}

/** The XDG `Categories` game subtypes, as a genre a person would write. */
const GENRES: Readonly<Record<string, string>> = {
	ActionGame: "Action",
	AdventureGame: "Adventure",
	ArcadeGame: "Arcade",
	BoardGame: "Board",
	BlocksGame: "Blocks",
	CardGame: "Card",
	KidsGame: "Kids",
	LogicGame: "Logic",
	RolePlaying: "Role-playing",
	Shooter: "Shooter",
	Simulation: "Simulation",
	SportsGame: "Sports",
	StrategyGame: "Strategy",
	Emulator: "Emulator",
};

const list = (v: string | undefined): string[] =>
	(v ?? "")
		.split(";")
		.map((s) => s.trim())
		.filter(Boolean);

const readGame = (id: string, file: string): DesktopGame | undefined => {
	const kv = parseDesktopEntry(readTextCapped(file) ?? "");
	const exec = kv.get("Exec");
	const name = kv.get("Name");
	if (!exec || !name || kv.get("Type") !== "Application") return undefined;
	if (!(kv.get("Categories") ?? "").split(";").includes("Game")) {
		return undefined;
	}
	if (["NoDisplay", "Hidden", "Terminal"].some((k) => kv.get(k) === "true")) {
		return undefined;
	}
	const tryExec = kv.get("TryExec");
	if (tryExec && !onPath(tryExec)) return undefined;
	if (isLauncherId(id) || LAUNCHER_EXEC.test(exec)) return undefined;
	let flatpak: string | undefined;
	if (kv.has("X-Flatpak") || FLATPAK_RUN.test(exec)) {
		flatpak =
			kv.get("X-Flatpak") ??
			FLATPAK_RUN.exec(exec)?.[1]
				?.split(/\s+/)
				.find((a) => !a.startsWith("-"));
		// `flatpak run` with no usable app id has no honest answer at launch time: drop the entry
		// rather than list a tile that runs something else.
		if (!flatpak || !APP_ID.test(flatpak)) return undefined;
	}
	const cwd = kv.get("Path");
	const icon = kv.get("Icon");
	const comment = kv.get("Comment");
	const genres = list(kv.get("Categories")).flatMap((c) => GENRES[c] ?? []);
	const keywords = list(kv.get("Keywords")).slice(0, 8);
	return {
		id,
		name,
		exec,
		...(cwd ? { cwd } : {}),
		...(icon ? { icon } : {}),
		...(flatpak ? { flatpak } : {}),
		...(comment ? { comment } : {}),
		...(genres.length > 0 ? { genres } : {}),
		...(keywords.length > 0 ? { keywords } : {}),
	};
};

/** `.desktop` files in `dir` and one level below, as [id, file]. */
const desktopFiles = (dir: string): Array<[string, string]> => {
	const out: Array<[string, string]> = [];
	for (const name of listDir(dir).sort()) {
		const p = path.join(dir, name);
		if (name.endsWith(".desktop")) out.push([name, p]);
		else if (isDir(p)) {
			for (const inner of listDir(p).sort()) {
				if (inner.endsWith(".desktop")) {
					out.push([`${name}-${inner}`, path.join(p, inner)]);
				}
			}
		}
	}
	return out;
};

/** Every game across `dirs`. The first dir to define an id owns it, even when that copy hides it. */
export const scanDirs = (dirs: readonly string[]): DesktopGame[] => {
	const seen = new Set<string>();
	const games: DesktopGame[] = [];
	for (const dir of dirs) {
		for (const [id, file] of desktopFiles(dir)) {
			if (seen.has(id)) continue;
			seen.add(id);
			const game = readGame(id, file);
			if (game) games.push(game);
		}
	}
	return games;
};

const ICON_SIZES = [
	"512x512",
	"256x256",
	"192x192",
	"128x128",
	"96x96",
	"64x64",
];

/**
 * A raster file for `Icon=`: an absolute png/jpg as-is, a bare name through hicolor, then pixmaps.
 * Never SVG — the host's art proxy refuses it.
 */
export const iconFile = (
	icon: string,
	roots: readonly string[],
): string | undefined => {
	if (path.isAbsolute(icon)) {
		return /\.(png|jpe?g)$/i.test(icon) && isFile(icon) ? icon : undefined;
	}
	if (icon.includes("/")) return undefined;
	const name = icon.replace(/\.(png|svg|xpm)$/, "");
	// Largest raster first across every root: the tile needs pixels more than XDG root order.
	for (const size of ICON_SIZES) {
		for (const root of roots) {
			const p = path.join(root, "icons/hicolor", size, "apps", `${name}.png`);
			if (isFile(p)) return p;
		}
	}
	const pixmap = `/usr/share/pixmaps/${name}.png`;
	return isFile(pixmap) ? pixmap : undefined;
};

export const toEntry = (
	game: DesktopGame,
	roots: readonly string[],
): ProviderEntry => {
	const icon = game.icon ? iconFile(game.icon, roots) : undefined;
	return {
		external_id: game.id,
		title: game.name,
		// No command is stored: the host asks back at launch time and `resolveLaunch` answers.
		launch: { kind: "plugin", value: game.id },
		...(icon ? { art: { header: fileUrl(icon) } } : {}),
		platform: "PC",
		...(game.comment ? { description: game.comment } : {}),
		...(game.genres ? { genres: game.genres } : {}),
		...(game.keywords ? { tags: game.keywords } : {}),
	};
};

/** What the host runs for one game: `flatpak run <app-id>`, or the Exec line with `Path=` as cwd. */
export const launchTarget = (game: DesktopGame): PluginLaunchTarget =>
	game.flatpak
		? { command: `flatpak run ${game.flatpak}` }
		: { command: cleanExec(game.exec), ...(game.cwd ? { cwd: game.cwd } : {}) };

/** Re-scans on every ask (cheap), so an id resolves only to what a file on disk says right now. */
export const resolveLaunch = (
	dirs: readonly string[],
	id: string,
): PluginLaunchTarget | null => {
	const game = scanDirs(dirs).find((g) => g.id === id);
	return game ? launchTarget(game) : null;
};

const linux = process.platform === "linux";

export const plugin = defineLibraryPlugin({
	name: "desktop",
	title: "Desktop entries",
	configSchema: DesktopConfig,

	detect: (cfg) => Effect.sync(() => linux && applicationDirs(cfg).some(isDir)),

	scan: (cfg) =>
		Effect.sync(() => {
			if (!linux) return [];
			const roots = dataRoots();
			return scanDirs(applicationDirs(cfg)).map((g) => toEntry(g, roots));
		}),

	launch: (cfg, entry) =>
		Effect.sync(() =>
			linux ? resolveLaunch(applicationDirs(cfg), entry) : null,
		),

	watchDirs: (cfg) => applicationDirs(cfg).filter(isDir),
});
