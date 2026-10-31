// The EA app library source: the games the EA app installed, in the host's library. Each game's
// folder holds `__Installer\installerdata.xml`, which names its title, its content id and its exe.
// The host launches the content id through the EA app's `origin2://` handler.
//
// Windows only: `detect` is false and `scan` is `[]` anywhere else.
import * as path from "node:path";
import {
	confinedJoin,
	defineLibraryPlugin,
	isDir,
	isFile,
	listDir,
	MAX_MANIFEST_BYTES,
	readBytesCapped,
	regQueryValue,
	regQueryValues,
	regSubKeys,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

const WINDOWS = process.platform === "win32";

const EaConfig = Schema.Struct({
	// A plain string, not a handed path: handing the folder would open the whole game tree,
	// where `wants` asks for each game's `__Installer` alone.
	gameFolders: Schema.optionalKey(
		Schema.Array(Schema.String).annotate({
			title: "Game folders",
			description:
				"Folders the EA app installs games into, besides EA Games under Program Files. The EA app shows it under Settings → Download.",
		}),
	),
	/** Publish a tile that opens the EA app itself (design D4). On by default, as every tile. */
	launcher: Schema.Boolean.annotate({
		title: "Show an EA app tile",
		description: "Add a tile that opens the EA app itself.",
		default: true,
	}).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(true), {
			encodingStrategy: "omit",
		}),
	),
});
type Config = typeof EaConfig.Type;

/** `EA Games` under both Program Files: the EA app's default, then Origin's. */
export const defaultRoots = (): string[] =>
	[process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].flatMap((pf) =>
		pf ? [path.win32.join(pf, "EA Games")] : [],
	);

const roots = (cfg: Config): string[] => [
	...new Set([...defaultRoots(), ...(cfg.gameFolders ?? [])]),
];

/** The host interpolates the id into `origin2://game/launch/?offerIds=<id>` and refuses anything else. */
const VALID_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** The file as text: UTF-16LE when it says so (BOM or a zero second byte), else UTF-8. */
export const decode = (bytes: Uint8Array): string => {
	const utf16 =
		(bytes[0] === 0xff && bytes[1] === 0xfe) ||
		(bytes.length > 1 && bytes[1] === 0);
	return new TextDecoder(utf16 ? "utf-16le" : "utf-8")
		.decode(bytes)
		.replace(/^﻿/, "");
};

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

const unescapeXml = (s: string): string =>
	s
		.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e] ?? "")
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
		.trim();

/** Every `<tag …>text</tag>` in `xml`, attributes included. */
const elements = (xml: string, tag: string) =>
	[
		...xml.matchAll(
			new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi"),
		),
	].map((m) => ({ attrs: m[1] ?? "", body: m[2] ?? "" }));

const english = (attrs: string) => /locale\s*=\s*"en_US"/i.test(attrs);

export interface Manifest {
	readonly title: string;
	readonly contentId: string;
	/** The exe relative to the game's folder, from the first launcher that is not a trial. */
	readonly exe?: string;
}

/**
 * What `installerdata.xml` says, in either shape the EA app writes: `<DiPManifest>` with
 * `<gameTitles>`, or the older `<game>` with `<localeInfo><title>`. English title first.
 */
export const parseManifest = (xml: string): Manifest | undefined => {
	const contentId = unescapeXml(elements(xml, "contentID")[0]?.body ?? "");
	const titles = elements(xml, "gameTitle");
	const locales = elements(xml, "localeInfo").map((l) => ({
		attrs: l.attrs,
		body: elements(l.body, "title")[0]?.body ?? "",
	}));
	const named = [...titles, ...locales].filter((t) => unescapeXml(t.body));
	const title = unescapeXml(
		(named.find((t) => english(t.attrs)) ?? named[0])?.body ?? "",
	);
	if (!VALID_ID.test(contentId) || !title) return undefined;
	const launcher = elements(xml, "launcher").find(
		(l) => unescapeXml(elements(l.body, "trial")[0]?.body ?? "") !== "true",
	);
	// `[HKEY_…\Install Dir]Game.exe`: the bracket names the install folder the path is under.
	const exe = unescapeXml(
		elements(launcher?.body ?? "", "filePath")[0]?.body ?? "",
	).replace(/^\[[^\]]*\]/, "");
	return { title, contentId, ...(exe ? { exe } : {}) };
};

/** Each EA game's own key; its `Install Dir` names its folder, on whichever drive. */
const EA_GAMES_KEY = "HKLM\\SOFTWARE\\WOW6432Node\\EA Games";

/** Every game folder the EA games' own registry keys name. */
export const registryGameDirs = (): string[] =>
	regSubKeys(EA_GAMES_KEY).flatMap((name) => {
		const dir = regQueryValue(`${EA_GAMES_KEY}\\${name}`, "Install Dir");
		return dir ? [dir.replace(/[\\/]+$/, "")] : [];
	});

/** One title per content id across every root's `*\__Installer\installerdata.xml`. */
export const scanRoots = (dirs: readonly string[]): ProviderEntry[] =>
	scanGameDirs(
		dirs.flatMap((root) =>
			listDir(root)
				.sort()
				.map((name) => path.join(root, name)),
		),
	);

/** One title per content id across these game folders' `__Installer\installerdata.xml`. */
export const scanGameDirs = (dirs: readonly string[]): ProviderEntry[] => {
	const seen = new Set<string>();
	const out: ProviderEntry[] = [];
	for (const dir of dirs) {
		const bytes = readBytesCapped(
			path.join(dir, "__Installer", "installerdata.xml"),
			MAX_MANIFEST_BYTES,
		);
		const m = bytes ? parseManifest(decode(bytes)) : undefined;
		if (!m || seen.has(m.contentId)) continue;
		seen.add(m.contentId);
		const exe = m.exe ? confinedJoin(dir, m.exe) : undefined;
		out.push({
			external_id: m.contentId,
			title: m.title,
			launch: { kind: "ea", value: m.contentId },
			detect: {
				install_dir: dir,
				...(exe && isFile(exe) ? { exe } : {}),
			},
			platform: "PC",
		});
	}
	return out;
};

/** The tile that opens the EA app itself (design D4), unless `launcher` is switched off. */
export const launcherEntries = (cfg: {
	launcher?: boolean;
}): ProviderEntry[] =>
	cfg.launcher !== false
		? [
				{
					// A `:` keeps it apart from every game id this source publishes.
					external_id: "launcher:ea",
					title: "EA app",
					role: "launcher",
					icon: "ea",
					launch: { kind: "launcher_ui", value: "ea" },
					platform: "PC",
				},
			]
		: [];

export const plugin = defineLibraryPlugin({
	name: "ea",
	title: "EA app",
	configSchema: EaConfig,
	launchers: launcherEntries,

	detect: (cfg) =>
		Effect.sync(
			() =>
				WINDOWS &&
				(roots(cfg).some(isDir) ||
					regQueryValues("HKLM\\SOFTWARE\\Electronic Arts\\EA Desktop").length >
						0),
		),

	// The roots' folders first, then each one an EA game's key names, wherever it was put.
	scan: (cfg) =>
		Effect.sync(() =>
			WINDOWS
				? [
						...scanRoots(roots(cfg)),
						...scanGameDirs(registryGameDirs()),
					].filter(
						(e, i, all) =>
							all.findIndex((o) => o.external_id === e.external_id) === i,
					)
				: [],
		),

	// A game's `__Installer` holds the one file read, so that is what is asked for: game by game
	// from the registry, and as `*\__Installer` under each folder the operator named, one yes
	// per folder. Kit 0.7 asks with plain strings; a host that knows patterns reads one as files,
	// an older host refuses it and takes the per-game asks.
	wants: (cfg) =>
		WINDOWS
			? [
					...registryGameDirs().map((dir) => path.join(dir, "__Installer")),
					...(cfg.gameFolders ?? []).map((dir) =>
						path.join(dir, "*", "__Installer"),
					),
				]
			: [],

	// Installing a game adds a folder to its root; removing it takes the folder away.
	watchDirs: (cfg) => roots(cfg).filter(isDir),
});
