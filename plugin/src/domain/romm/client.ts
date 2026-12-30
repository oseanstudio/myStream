// The RomM API calls this plugin makes, with a client token (`rmm_…`) as the bearer. Listing is
// paged by `limit`/`offset`; a ROM's files are downloaded one by one, so a disc set keeps its own
// file names and a `.cue` still finds its tracks. A cut download resumes from its `.part`.
import * as path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { type FolderFs, localFolder } from "@punktfunk/plugin-kit";
import type { CollectionView, RommCollection } from "@rom-manager/contract";
import { Effect, Schema } from "effect";
import { ageRatingsOf } from "./ratings.js";

const TIMEOUT_MS = 30_000;
const MAX_JSON_BYTES = 64 * 1024 * 1024;
const PAGE = 500;

/** Absent, null or a value: RomM leaves fields out or nulls them by version. */
const maybe = <S extends Schema.Top>(s: S) => Schema.optional(Schema.NullOr(s));

export const RommPlatform = Schema.Struct({
	id: Schema.Number,
	slug: Schema.String,
	fs_slug: Schema.String,
	display_name: maybe(Schema.String),
	name: maybe(Schema.String),
});
export type RommPlatform = typeof RommPlatform.Type;

export const RomFile = Schema.Struct({
	id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: Schema.Number,
	full_path: Schema.String,
	category: maybe(Schema.String),
});
export type RomFile = typeof RomFile.Type;

/** The part of a RomM ROM this plugin keeps: identity, files, and what the library shows. */
export const Rom = Schema.Struct({
	id: Schema.Number,
	name: maybe(Schema.String),
	fs_name: Schema.String,
	fs_name_no_ext: maybe(Schema.String),
	fs_size_bytes: maybe(Schema.Number),
	full_path: maybe(Schema.String),
	platform_id: Schema.Number,
	platform_slug: Schema.String,
	platform_fs_slug: Schema.String,
	platform_display_name: maybe(Schema.String),
	summary: maybe(Schema.String),
	regions: maybe(Schema.Array(Schema.String)),
	igdb_id: maybe(Schema.Number),
	sgdb_id: maybe(Schema.Number),
	path_cover_large: maybe(Schema.String),
	url_cover: maybe(Schema.String),
	merged_screenshots: maybe(Schema.Array(Schema.String)),
	missing_from_fs: maybe(Schema.Boolean),
	/** One file directly under the platform folder: its name is all a download needs. */
	has_simple_single_file: maybe(Schema.Boolean),
	updated_at: maybe(Schema.String),
	metadatum: maybe(
		Schema.Struct({
			genres: maybe(Schema.Array(Schema.String)),
			developers: maybe(Schema.Array(Schema.String)),
			publishers: maybe(Schema.Array(Schema.String)),
			player_count: maybe(Schema.String),
			/** Milliseconds. */
			first_release_date: maybe(Schema.Number),
			/** Without the board each is from: says only that the title has ratings. */
			age_ratings: maybe(Schema.Array(Schema.String)),
		}),
	),
	/** Read from the providers' data by `trimRom`; absent while RomM left that data out. */
	age_ratings: maybe(Schema.Array(Schema.String)),
	files: maybe(Schema.Array(RomFile)),
	/** The other versions of the game on its platform, whether the list was grouped or not. */
	sibling_roms: maybe(
		Schema.Array(
			Schema.Struct({
				id: Schema.Number,
				fs_name_no_ext: maybe(Schema.String),
			}),
		),
	),
});
export type Rom = typeof Rom.Type;

const decodeRom = Schema.decodeUnknownSync(Rom);

/** Keeps the fields above, drops the rest of RomM's answer. */
export const trimRom = (answer: unknown): Rom => {
	const ages = ageRatingsOf(answer);
	return { ...decodeRom(answer), ...(ages ? { age_ratings: ages } : {}) };
};

/** One save on the server, as `/api/saves` lists it. */
export const RommSave = Schema.Struct({
	id: Schema.Number,
	rom_id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: maybe(Schema.Number),
	emulator: maybe(Schema.String),
	slot: maybe(Schema.String),
	content_hash: maybe(Schema.String),
	updated_at: maybe(Schema.String),
	/** Relative to the server: `/api/raw/assets/…`. */
	download_path: maybe(Schema.String),
	/** RomM 5.5 files a slotted save, or a snapshot push, in a save channel. */
	channel_id: maybe(Schema.String),
});
export type RommSave = typeof RommSave.Type;
const trimSave = Schema.decodeUnknownSync(RommSave);

/** A firmware file the server holds for a platform. */
export const RommFirmware = Schema.Struct({
	id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: Schema.Number,
	md5_hash: maybe(Schema.String),
	is_verified: maybe(Schema.Boolean),
	missing_from_fs: maybe(Schema.Boolean),
});
export type RommFirmware = typeof RommFirmware.Type;
const trimFirmware = Schema.decodeUnknownSync(RommFirmware);

/** What `/api/sync/negotiate` tells a device to do with one save. */
export const SyncOperation = Schema.Struct({
	action: Schema.Literals(["upload", "download", "conflict", "no_op"]),
	rom_id: Schema.Number,
	save_id: maybe(Schema.Number),
	file_name: Schema.String,
	slot: maybe(Schema.String),
	emulator: maybe(Schema.String),
	reason: Schema.String,
	server_updated_at: maybe(Schema.String),
	server_content_hash: maybe(Schema.String),
});
export type SyncOperation = typeof SyncOperation.Type;
const trimOps = Schema.decodeUnknownSync(
	Schema.Struct({
		session_id: Schema.Number,
		operations: Schema.Array(SyncOperation),
	}),
);

/** A save as this device holds it, for `/api/sync/negotiate`. */
export interface ClientSave {
	readonly rom_id: number;
	readonly file_name: string;
	readonly slot: string;
	readonly emulator: string;
	readonly content_hash: string;
	/** ISO 8601. */
	readonly updated_at: string;
	readonly file_size_bytes: number;
}

export const RommCard = Schema.Struct({
	id: Schema.Number,
	emulator: Schema.String,
	name: Schema.String,
	updated_at: maybe(Schema.String),
});
export type RommCard = typeof RommCard.Type;
const trimCard = Schema.decodeUnknownSync(RommCard);

export const RommCardVersion = Schema.Struct({
	id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: maybe(Schema.Number),
	created_at: maybe(Schema.String),
});
export type RommCardVersion = typeof RommCardVersion.Type;
const trimCardVersion = Schema.decodeUnknownSync(RommCardVersion);

export const RommState = Schema.Struct({
	id: Schema.Number,
	rom_id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: maybe(Schema.Number),
	emulator: maybe(Schema.String),
	updated_at: maybe(Schema.String),
	download_path: maybe(Schema.String),
});
export type RommState = typeof RommState.Type;
const trimState = Schema.decodeUnknownSync(RommState);

/** A collection as `/api/collections` and `/api/collections/smart` list it. */
const RommCollectionRow = Schema.Struct({
	id: Schema.Number,
	name: Schema.String,
	rom_count: maybe(Schema.Number),
});
const trimCollection = Schema.decodeUnknownSync(RommCollectionRow);

/** The device-code sign-in RomM starts: show the code, let the person approve it in RomM. */
export interface DeviceCode {
	readonly device_code: string;
	readonly user_code: string;
	readonly verification_path_complete: string;
	readonly expires_in: number;
	readonly interval: number;
}

/** Everything this plugin asks a RomM sign-in for. */
export const SCOPES = [
	"me.read",
	"roms.read",
	"platforms.read",
	"collections.read",
	"firmware.read",
	"assets.read",
	"assets.write",
	"devices.read",
	"devices.write",
	"roms.user.read",
	"roms.user.write",
] as const;

/** A failure worth one plain line in the plugin's log. */
export class RommError extends Error {
	constructor(
		message: string,
		readonly status?: number,
	) {
		super(message);
	}
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** `https://romm.lan/` → `https://romm.lan`; anything that isn't http(s) is refused. */
export const baseUrl = (url: string): string | undefined => {
	try {
		const u = new URL(url.trim());
		if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
		return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
	} catch {
		return undefined;
	}
};

/** `https://romm.lan:8080/romm` → `romm.lan_8080_romm`: one folder-safe word per server. */
export const serverKey = (base: string): string =>
	base
		.replace(/^https?:\/\//, "")
		.replace(/[^A-Za-z0-9.-]+/g, "_")
		.replace(/^_+|_+$/g, "") || "romm";

const why = (status: number): string =>
	status === 401 || status === 403
		? "RomM didn't accept this host's sign-in. Sign in again under Sources."
		: status === 409
			? "RomM has a newer copy than this host last saw."
			: `RomM answered HTTP ${status}.`;

export const makeClient = (
	base: string,
	token: string,
	fetchImpl: Fetch = fetch,
) => {
	const auth = { authorization: `Bearer ${token}` };

	// Redirects are refused: following one would hand the token to wherever it points.
	const send = async (
		method: string,
		p: string,
		extra: Record<string, string> = {},
		timeout = true,
		body?: RequestInit["body"],
		signal?: AbortSignal,
	): Promise<Response> => {
		const stop =
			signal ?? (timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined);
		const res = await fetchImpl(`${base}${p}`, {
			method,
			headers: { ...auth, ...extra },
			redirect: "manual",
			...(body !== undefined ? { body } : {}),
			...(stop ? { signal: stop } : {}),
		});
		if (res.status >= 300 && res.status < 400) {
			throw new RommError(
				`RomM redirected to ${res.headers.get("location") ?? "another address"}. Use that address in the settings.`,
			);
		}
		if (!res.ok) throw new RommError(why(res.status), res.status);
		return res;
	};
	const get = (
		p: string,
		extra: Record<string, string> = {},
		timeout = true,
		signal?: AbortSignal,
	) => send("GET", p, extra, timeout, undefined, signal);

	const parse = async <T>(res: Response, p: string): Promise<T> => {
		const buf = await res.arrayBuffer();
		if (buf.byteLength > MAX_JSON_BYTES) {
			throw new RommError(`RomM's answer to ${p} is too large.`);
		}
		const text = new TextDecoder().decode(buf);
		return (text === "" ? null : JSON.parse(text)) as T;
	};
	const json = async <T>(p: string): Promise<T> => parse<T>(await get(p), p);
	const post = async <T>(
		method: string,
		p: string,
		body: unknown,
	): Promise<T> =>
		parse<T>(
			await send(
				method,
				p,
				{ "content-type": "application/json" },
				true,
				JSON.stringify(body),
			),
			p,
		);
	const multipart = async (
		method: "POST" | "PUT",
		p: string,
		field: string,
		fileName: string,
		bytes: Uint8Array,
	): Promise<unknown> => {
		const form = new FormData();
		form.append(field, new File([bytes], fileName));
		return parse(await send(method, p, {}, false, form), p);
	};

	return {
		/** The server's version, and whether it answers at all. */
		heartbeat: () =>
			json<{ SYSTEM?: { VERSION?: string } }>("/api/heartbeat").then(
				(h) => h?.SYSTEM?.VERSION ?? "",
			),

		/** The account the token belongs to. */
		me: () =>
			json<{ username?: string }>("/api/users/me").then(
				(u) => u?.username ?? "",
			),

		/** This host as one of the server's devices; `name` is what RomM shows. */
		registerDevice: async (name: string, version: string): Promise<string> => {
			const d = await post<{ device_id?: string; id?: string }>(
				"POST",
				"/api/devices",
				{
					name,
					platform: process.platform,
					client: "punktfunk",
					client_version: version,
					sync_mode: "api",
					allow_existing: true,
				},
			);
			const id = d?.device_id ?? d?.id;
			if (!id) throw new RommError("RomM didn't register this host.");
			return id;
		},

		/** What this device should do with each save of `romIds`. */
		negotiate: async (
			deviceId: string,
			saves: ReadonlyArray<ClientSave>,
			romIds: ReadonlyArray<number>,
		) =>
			trimOps(
				await post("POST", "/api/sync/negotiate", {
					device_id: deviceId,
					saves,
					rom_ids: romIds,
				}),
			),

		/** One save's bytes, recorded as this device's copy of it. */
		saveContent: async (id: number, deviceId: string): Promise<Uint8Array> =>
			new Uint8Array(
				await (
					await get(
						`/api/saves/${id}/content?${new URLSearchParams({ device_id: deviceId, optimistic: "true" })}`,
						{},
						false,
					)
				).arrayBuffer(),
			),

		/**
		 * A new version of a save in its slot. RomM refuses it (409) when the slot moved since this
		 * device last synced it; older versions stay as history, the last ten kept.
		 */
		putSave: async (p: {
			romId: number;
			emulator: string;
			slot: string;
			/** Absent: a server copy no device synced (a save taken into its slot). */
			deviceId?: string;
			bytes: Uint8Array;
			/** The person chose this host's copy over a newer one on the server. */
			overwrite?: boolean;
		}): Promise<RommSave> =>
			trimSave(
				await multipart(
					"POST",
					`/api/saves?${new URLSearchParams({
						rom_id: String(p.romId),
						emulator: p.emulator,
						slot: p.slot,
						...(p.deviceId ? { device_id: p.deviceId } : {}),
						autocleanup: "true",
						autocleanup_limit: "10",
						...(p.overwrite ? { overwrite: "true" } : {}),
					})}`,
					"saveFile",
					p.slot,
					p.bytes,
				),
			),

		/** Every save of a slot, newest first: the history a restore picks from. */
		slotHistory: async (romId: number, slot: string): Promise<RommSave[]> =>
			(
				await json<unknown[]>(
					`/api/saves?${new URLSearchParams({ rom_id: String(romId), slot })}`,
				)
			)
				.map((s) => trimSave(s))
				.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? "")),

		memoryCards: async (emulator: string): Promise<RommCard[]> =>
			(
				await json<unknown[]>(
					`/api/memory-cards?emulator=${encodeURIComponent(emulator)}`,
				)
			).map((c) => trimCard(c)),
		createMemoryCard: async (
			emulator: string,
			name: string,
		): Promise<RommCard> =>
			trimCard(await post("POST", "/api/memory-cards", { emulator, name })),
		cardVersions: async (id: number): Promise<RommCardVersion[]> =>
			(await json<unknown[]>(`/api/memory-cards/${id}/versions`))
				.map((v) => trimCardVersion(v))
				.sort((a, b) => b.id - a.id),
		/** The card's latest version, a zip with the image in it. */
		cardContent: async (id: number): Promise<Uint8Array> =>
			new Uint8Array(
				await (
					await get(`/api/memory-cards/${id}/content`, {}, false)
				).arrayBuffer(),
			),
		/** A new version of the card, zipped as RomM wants it. */
		putCardVersion: async (id: number, zip: Uint8Array, name: string) =>
			trimCardVersion(
				await multipart(
					"POST",
					`/api/memory-cards/${id}/versions`,
					"cardFile",
					`${name}.zip`,
					zip,
				),
			),

		states: async (romId: number): Promise<RommState[]> =>
			(await json<unknown[]>(`/api/states?rom_id=${romId}`)).map((s) =>
				trimState(s),
			),
		putState: async (
			p: { romId: number; emulator: string; name: string; bytes: Uint8Array },
			id?: number,
		): Promise<RommState> =>
			trimState(
				await multipart(
					id === undefined ? "POST" : "PUT",
					id === undefined
						? `/api/states?${new URLSearchParams({ rom_id: String(p.romId), emulator: p.emulator })}`
						: `/api/states/${id}`,
					"stateFile",
					p.name,
					p.bytes,
				),
			),
		stateContent: async (id: number): Promise<Uint8Array> =>
			new Uint8Array(
				await (await get(`/api/states/${id}/content`, {}, false)).arrayBuffer(),
			),

		/** A finished session: its play time, and the title's last played. */
		played: async (p: {
			deviceId: string;
			romId: number;
			start: Date;
			end: Date;
		}): Promise<void> => {
			await post("POST", "/api/play-sessions", {
				device_id: p.deviceId,
				sessions: [
					{
						rom_id: p.romId,
						start_time: p.start.toISOString(),
						end_time: p.end.toISOString(),
						duration_ms: Math.max(0, p.end.getTime() - p.start.getTime()),
					},
				],
			});
			await post(
				"PUT",
				`/api/roms/${p.romId}/props?update_last_played=true`,
				{},
			);
		},
		/** Now playing, for RomM's activity view; `false` when the game ended. Clearing takes the device in the query. */
		playing: async (deviceId: string, romId: number, on: boolean) => {
			if (on) {
				await post("POST", "/api/activity/heartbeat", {
					rom_id: romId,
					device_id: deviceId,
				});
			} else {
				await send(
					"DELETE",
					`/api/activity/heartbeat?${new URLSearchParams({ device_id: deviceId })}`,
				);
			}
		},

		platforms: () => json<RommPlatform[]>("/api/platforms"),

		/** The collections and smart collections the account sees. */
		collections: async (): Promise<CollectionView[]> => {
			const list = async (kind: CollectionView["kind"], p: string) =>
				(await json<unknown[]>(p)).map((row) => {
					const { id, name, rom_count } = trimCollection(row);
					return { kind, id, name, roms: rom_count ?? 0 };
				});
			try {
				return [
					...(await list("collection", "/api/collections")),
					// A RomM without smart collections reads `smart` as an id.
					...(await list("smart", "/api/collections/smart").catch((e) => {
						if (e instanceof RommError && [404, 422].includes(e.status ?? 0))
							return [];
						throw e;
					})),
				];
			} catch (e) {
				// A sign-in from before ROM Manager asked for this right.
				if (e instanceof RommError && e.status === 403) {
					throw new RommError(
						"This host's sign-in can't read RomM's collections. Sign in again under Sources.",
						403,
					);
				}
				throw e;
			}
		},

		/** One ROM with its files. */
		romDetail: async (id: number): Promise<Rom> =>
			trimRom(await json<unknown>(`/api/roms/${id}`)),

		/** The firmware files the server holds for a platform. */
		firmware: async (platformId: number): Promise<RommFirmware[]> =>
			(await json<unknown[]>(`/api/firmware?platform_id=${platformId}`)).map(
				(f) => trimFirmware(f),
			),

		/** The saves the server holds for one ROM. */
		saves: async (romId: number): Promise<RommSave[]> =>
			(await json<unknown[]>(`/api/saves?rom_id=${romId}`)).map((s) =>
				trimSave(s),
			),

		/** A save's bytes; saves are small, so they come whole. */
		bytes: async (p: string): Promise<Uint8Array> =>
			new Uint8Array(await (await get(p, {}, false)).arrayBuffer()),

		/**
		 * Every ROM on these platforms, without its files: a folder game lists thousands, and a
		 * platform of them takes minutes to answer. `romDetail` has one title's files. The
		 * providers' own data makes the answer many times longer, so it is asked for by name.
		 * `grouped` lists a game once, as its main version, with the others in `sibling_roms`.
		 * `collection` lists only what it holds. Look it up in `collections` first: a filter the
		 * server can't apply may answer with the whole library.
		 */
		roms: async (
			platformIds: ReadonlyArray<number>,
			opts: {
				providerMetadata?: boolean;
				grouped?: boolean;
				collection?: RommCollection;
			} = {},
		): Promise<Rom[]> => {
			if (platformIds.length === 0) return [];
			const out: Rom[] = [];
			for (let offset = 0; ; offset += PAGE) {
				const q = new URLSearchParams({
					limit: String(PAGE),
					offset: String(offset),
					order_by: "id",
					order_dir: "asc",
					with_files: "false",
					with_char_index: "false",
					with_rom_id_index: "false",
					with_provider_metadata: String(opts.providerMetadata === true),
					...(opts.grouped ? { group_by_meta_id: "true" } : {}),
				});
				if (opts.collection) {
					q.set(
						opts.collection.kind === "smart"
							? "smart_collection_id"
							: "collection_id",
						String(opts.collection.id),
					);
				}
				for (const id of platformIds) q.append("platform_ids", String(id));
				const page = await json<{ items?: unknown[]; total?: number | null }>(
					`/api/roms?${q}`,
				);
				const items = page.items ?? [];
				out.push(...items.map((item) => trimRom(item)));
				if (items.length < PAGE) break;
				if (page.total != null && offset + PAGE >= page.total) break;
			}
			return out;
		},

		/**
		 * Save one file to `dest` through a `.part` file, so a cut download never looks complete,
		 * and resume from that `.part` when one is there. No timeout: a disc image over a slow link
		 * takes as long as it takes. `signal` stops it with the `.part` kept; `onBytes` hears the
		 * file's bytes on disk so far, resumed ones included. `folder` holds `dest`.
		 */
		download: async (
			p: string,
			dest: string,
			opts: {
				signal?: AbortSignal;
				onBytes?: (bytes: number) => void;
				folder?: FolderFs;
			} = {},
		): Promise<void> => {
			const folder = opts.folder ?? localFolder();
			await Effect.runPromise(folder.mkdir(path.dirname(dest)));
			const part = `${dest}.part`;
			const have = await Effect.runPromise(
				folder.stat(part).pipe(
					Effect.map((s) => s?.size ?? 0),
					Effect.orElseSucceed(() => 0),
				),
			);
			const res = await get(
				p,
				have > 0 ? { range: `bytes=${have}-` } : {},
				false,
				opts.signal,
			);
			// 206 continues the part; anything else is the whole file again.
			const append = res.status === 206 && have > 0;
			let written = append ? have : 0;
			opts.onBytes?.(written);
			if (res.body) {
				const counted = new Transform({
					transform(chunk: Buffer, _enc, done) {
						written += chunk.length;
						opts.onBytes?.(written);
						done(null, chunk);
					},
				});
				const from = Readable.fromWeb(
					res.body as import("node:stream/web").ReadableStream,
				);
				const to = folder.createWriteStream(part, { append });
				if (opts.signal) {
					await pipeline(from, counted, to, { signal: opts.signal });
				} else {
					await pipeline(from, counted, to);
				}
			} else {
				await Effect.runPromise(folder.writeFile(part, ""));
			}
			await Effect.runPromise(folder.rename(part, dest));
		},
	};
};

export type RommClient = ReturnType<typeof makeClient>;

/**
 * RomM's device-code sign-in, before there is a token: `start` gives the code the person approves
 * in RomM; `poll` answers the token once they have, `undefined` while it waits.
 */
export const deviceSignIn = (base: string, fetchImpl: Fetch = fetch) => {
	const call = async (p: string, body: unknown): Promise<Response> =>
		fetchImpl(`${base}${p}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	return {
		start: async (
			name: string,
			version: string,
			deviceKey: string,
		): Promise<DeviceCode> => {
			const res = await call("/api/auth/device/init", {
				client_device_identifier: deviceKey,
				name,
				client: "punktfunk",
				platform: process.platform,
				client_version: version,
				requested_scopes: [...SCOPES],
			});
			if (res.status === 404) {
				throw new RommError(
					"This RomM has no device sign-in. Paste a client API token instead.",
					404,
				);
			}
			if (!res.ok) throw new RommError(why(res.status), res.status);
			return (await res.json()) as DeviceCode;
		},
		poll: async (
			deviceCode: string,
		): Promise<{ token: string; deviceId: string } | undefined> => {
			const res = await call("/api/auth/device/token", {
				device_code: deviceCode,
			});
			// Pending and slow-down answer 4xx with a reason; only a token ends the wait.
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as {
					detail?: unknown;
				};
				const detail = JSON.stringify(body.detail ?? "");
				if (/expired|denied/i.test(detail)) {
					throw new RommError(
						/denied/i.test(detail)
							? "The sign-in was turned down in RomM."
							: "The sign-in code expired. Start again.",
						res.status,
					);
				}
				return undefined;
			}
			const t = (await res.json()) as {
				access_token?: string;
				device_id?: string;
			};
			return t.access_token && t.device_id
				? { token: t.access_token, deviceId: t.device_id }
				: undefined;
		},
	};
};
