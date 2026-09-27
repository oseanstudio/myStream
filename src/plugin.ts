// The RomM library source: every ROM on a RomM server that a RetroArch core plays, in the host's
// library with RomM's cover and details. A title's files download into the operator's folder when
// it is first launched, while the host holds the launch; RetroArch then runs the local copy.
import * as path from "node:path";
import { handedPath } from "@punktfunk/plugin-kit";
import { defineLibraryPlugin } from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";
import {
	isComplete,
	type Layout,
	layoutOf,
	missing,
	writePlaylist,
} from "./files.js";
import {
	CORES,
	type Env,
	findRetroArch,
	launchFor,
	type RetroArch,
	realEnv,
} from "./retroarch.js";
import { baseUrl, makeClient, type Rom, type RommClient } from "./romm.js";

const text = (title: string, description: string) =>
	Schema.String.annotate({ title, description }).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(""), {
			encodingStrategy: "omit",
		}),
	);

const RommConfig = Schema.Struct({
	url: text(
		"Server address",
		"Your RomM's address, like https://romm.example.lan.",
	),
	token: text(
		"Client API token",
		"In RomM: Settings → Client API Tokens → a token with the roms.read and platforms.read scopes.",
	),
	downloadFolder: Schema.optionalKey(
		handedPath({ write: true }).annotate({
			title: "Download folder",
			description:
				"Where a game's files are kept after its first launch. Nothing is listed until this is set.",
		}),
	),
	retroarchFolder: Schema.optionalKey(
		handedPath().annotate({
			title: "RetroArch folder",
			description:
				"The folder holding retroarch.exe. Needed on Windows; on Linux, RetroArch on PATH or its Flatpak is found by itself.",
		}),
	),
});
type Config = typeof RommConfig.Type;

/** How long the host waits for a download. A larger game finishes in the background. */
const HOLD_MS = 120_000;

const title = (rom: Rom): string =>
	rom.name?.trim() || rom.fs_name_no_ext || rom.fs_name;

/** `"1-4"` → 4: the most players RomM lists. */
export const players = (count: string | undefined): number | undefined => {
	const most = Math.max(0, ...(count?.match(/\d+/g) ?? []).map(Number));
	return most > 0 ? most : undefined;
};

/** RomM's cover as an http(s) URL the host can fetch: its own copy first, then the provider's. */
export const coverUrl = (base: string, rom: Rom): string | undefined => {
	if (rom.path_cover_large?.startsWith("/")) {
		return `${base}${rom.path_cover_large}`;
	}
	return rom.url_cover && /^https?:\/\//.test(rom.url_cover)
		? rom.url_cover
		: undefined;
};

/** One ROM as a title, or `undefined` when no core plays its platform or its files aren't safe. */
export const toEntry = (
	rom: Rom,
	base: string,
	root: string,
	ra: RetroArch,
	env: Env,
): ProviderEntry | undefined => {
	const core = CORES[rom.platform_slug];
	if (!core || rom.missing_from_fs) return undefined;
	const layout = layoutOf(rom, root);
	if (!layout) return undefined;
	const meta = rom.metadatum ?? {};
	const year = meta.first_release_date
		? new Date(meta.first_release_date).getUTCFullYear()
		: undefined;
	const cover = coverUrl(base, rom);
	const ids: Record<string, string> = {};
	if (rom.igdb_id) ids.igdb = String(rom.igdb_id);
	if (rom.sgdb_id) ids.sgdb = String(rom.sgdb_id);
	return {
		external_id: String(rom.id),
		title: title(rom),
		launch: launchFor(ra, core, path.join(layout.dir, layout.target), env),
		...(cover ? { art: { portrait: cover } } : {}),
		...(rom.platform_display_name
			? { platform: rom.platform_display_name }
			: {}),
		...(rom.summary ? { description: rom.summary } : {}),
		...(meta.developers?.length
			? { developer: meta.developers.join(", ") }
			: {}),
		...(meta.publishers?.length
			? { publisher: meta.publishers.join(", ") }
			: {}),
		...(year ? { release_year: year } : {}),
		...(meta.genres?.length ? { genres: [...meta.genres] } : {}),
		...(players(meta.player_count)
			? { players: players(meta.player_count) }
			: {}),
		...(rom.regions?.[0] ? { region: rom.regions[0] } : {}),
		...(Object.keys(ids).length > 0 ? { ids } : {}),
	};
};

interface Ready {
	readonly base: string;
	readonly client: RommClient;
	readonly root: string;
	readonly ra: RetroArch;
}

/** Everything a scan or download needs, or why it can't run yet. */
const ready = (cfg: Config, env: Env): Ready | string => {
	const base = baseUrl(cfg.url);
	if (!base || !cfg.token.trim()) {
		return "Add the RomM server address and a client API token in this source's settings.";
	}
	if (!cfg.downloadFolder) {
		return "Choose a download folder in this source's settings.";
	}
	const ra = findRetroArch(cfg.retroarchFolder, env);
	if (!ra) {
		return env.platform === "win32"
			? "Choose the folder holding retroarch.exe in this source's settings."
			: "RetroArch isn't installed. Install it, or choose its folder in this source's settings.";
	}
	return {
		base,
		client: makeClient(base, cfg.token.trim()),
		root: cfg.downloadFolder,
		ra,
	};
};

/** One download per ROM at a time; a launch while it runs waits for the same one. */
const inFlight = new Map<number, Promise<void>>();

/** Fetch whatever of `layout` is missing, then write its playlist. */
export const fetchFiles = async (
	client: RommClient,
	romId: number,
	layout: Layout,
): Promise<void> => {
	for (const f of missing(layout)) {
		const name = encodeURIComponent(path.posix.basename(f.rel));
		await client.download(
			f.id !== undefined
				? `/api/roms/${f.id}/files/content/${name}`
				: `/api/roms/${romId}/content/${name}`,
			path.join(layout.dir, f.rel),
		);
	}
	writePlaylist(layout);
};

const romIdOf = (app: string | undefined): number | undefined => {
	const m = /^romm:(\d+)$/.exec(app ?? "");
	return m ? Number(m[1]) : undefined;
};

export const plugin = defineLibraryPlugin({
	name: "romm",
	title: "RomM",
	configSchema: RommConfig,

	detect: (cfg) =>
		Effect.sync(
			() => baseUrl(cfg.url) !== undefined && cfg.token.trim() !== "",
		),

	scan: (cfg) =>
		Effect.gen(function* () {
			const env = realEnv();
			const r = ready(cfg, env);
			if (typeof r === "string") {
				yield* Effect.logWarning(r);
				return [];
			}
			// An unreachable server fails the sync, so the host keeps the last list instead of
			// emptying it.
			const roms = yield* Effect.tryPromise(async () => {
				const platforms = await r.client.platforms();
				const ids = platforms.filter((p) => CORES[p.slug]).map((p) => p.id);
				return r.client.roms(ids);
			}).pipe(Effect.orDie);
			return roms.flatMap(
				(rom) => toEntry(rom, r.base, r.root, r.ra, env) ?? [],
			);
		}),

	// A download that outlives the hold keeps going, so the next launch finds the game ready.
	holds: {
		"game.launching": (game, cfg) =>
			Effect.gen(function* () {
				const id = romIdOf(game.app);
				if (id === undefined) return;
				const r = ready(cfg, realEnv());
				if (typeof r === "string") return yield* Effect.fail(new Error(r));
				const rom = yield* Effect.tryPromise(() => r.client.romDetail(id));
				const layout = layoutOf(rom, r.root);
				if (!layout) {
					return yield* Effect.fail(
						new Error(`${title(rom)}: its file names aren't safe to write`),
					);
				}
				if (isComplete(layout)) return;
				let job = inFlight.get(id);
				if (!job) {
					yield* Effect.logInfo(`downloading ${title(rom)}`);
					job = fetchFiles(r.client, id, layout).finally(() =>
						inFlight.delete(id),
					);
					// Past the hold nobody awaits it; an unhandled rejection would end the plugin.
					job.catch((e) =>
						console.warn(`romm: ${title(rom)} did not download — ${String(e)}`),
					);
					inFlight.set(id, job);
				}
				yield* Effect.tryPromise(() => job);
			}),
	},
	holdTimeoutMs: HOLD_MS,
});
