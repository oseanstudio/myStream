// The desktop-entry library source: every `.desktop` file that calls itself a game, in the host's
// library. It is the catch-all for titles no store plugin lists — a distro package, a Flatpak, a
// hand-written launcher — and it skips the launchers themselves plus the shortcuts they write.
import * as os from "node:os";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	dirAccess,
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

/**
 * Where `.desktop` files are looked for: each root's `applications/`, then the operator's extras.
 * An extra's `~/` expands as the kit expands it when asking for the folder.
 */
export const applicationDirs = (cfg: Config): string[] => [
	...new Set([
		...dataRoots().map((r) => path.join(r, "applications")),
		...(cfg.extraDirs ?? []).map((d) =>
			d.startsWith("~/") ? path.join(os.homedir(), d.slice(2)) : d,
		),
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
		bare.endsWith(".punktfunk") ||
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
/**
 * The ids the host launches: any file name of at most 255 bytes without a control character.
 * U+FFFD stands for bytes that are not UTF-8, and the host could not find that file again.
 */
const isDesktopId = (id: string): boolean => {
	const stem = id.replace(/\.desktop$/, "");
	return (
		stem !== "" &&
		Buffer.byteLength(stem) <= 255 &&
		!/[\p{Cc}/\uFFFD]/u.test(stem)
	);
};

/**
 * The id a title keeps in the library. Links, Decky shortcuts and cover URLs carry it as it is,
 * so each byte of a space, a quote or a non-ASCII letter becomes `@` and its hex. No `%`: Decky
 * refuses it, and a cover URL would be decoded back to the space.
 */
export const externalId = (id: string): string =>
	id.replace(/[^A-Za-z0-9._+-]+/g, (s) =>
		Buffer.from(s).toString("hex").replace(/../g, "@$&"),
	);

const onPath = (exe: string): boolean =>
	path.isAbsolute(exe)
		? isFile(exe)
		: (process.env.PATH ?? "")
				.split(path.delimiter)
				.some((d) => d !== "" && isFile(path.join(d, exe)));

/**
 * Does `TryExec` name a binary that exists? The sandbox binds only `/usr` and what it was given,
 * so one under `/opt` or `~/.local/bin` looks missing there: such an entry stays. One whose
 * folder the sandbox does see, but not the binary in it, is gone.
 */
export const tryExecFound = (exe: string, sandboxed: boolean): boolean =>
	onPath(exe) ||
	(sandboxed &&
		(!path.isAbsolute(exe) || dirAccess(path.dirname(exe)) === "missing"));

/** The runner hands every sandboxed plugin the host's socket path. */
const sandboxed = !!process.env.PUNKTFUNK_MGMT_UNIX;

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
	if (!isDesktopId(id)) return undefined;
	if (!(kv.get("Categories") ?? "").split(";").includes("Game")) {
		return undefined;
	}
	if (["NoDisplay", "Hidden", "Terminal"].some((k) => kv.get(k) === "true")) {
		return undefined;
	}
	const tryExec = kv.get("TryExec");
	if (tryExec && !tryExecFound(tryExec, sandboxed)) return undefined;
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
		external_id: externalId(game.id),
		title: game.name,
		// The id of the entry, nothing more: the host reads that .desktop file's own `Exec` line
		// at launch, so no command of ours is ever stored or answered.
		launch: { kind: "desktop_id", value: game.id },
		...(icon ? { art: { header: fileUrl(icon) } } : {}),
		platform: "PC",
		...(game.comment ? { description: game.comment } : {}),
		...(game.genres ? { genres: game.genres } : {}),
		...(game.keywords ? { tags: game.keywords } : {}),
	};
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

	watchDirs: (cfg) => applicationDirs(cfg).filter(isDir),

	// The manifest reads the XDG and Flatpak dirs; an extra dir is the operator's to grant.
	wants: (cfg) => cfg.extraDirs ?? [],
});
