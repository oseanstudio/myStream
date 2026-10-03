// The RomM API calls this plugin makes, with a client token (`rmm_…`) as the bearer. Listing is
// paged by `limit`/`offset`; a ROM's files are downloaded one by one, so a disc set keeps its own
// file names and a `.cue` still finds its tracks. A cut download resumes from its `.part`.
import * as fs from "node:fs";
import * as path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Schema } from "effect";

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
		}),
	),
	files: maybe(Schema.Array(RomFile)),
});
export type Rom = typeof Rom.Type;

/** Keeps the fields above, drops the rest of RomM's answer. */
export const trimRom = Schema.decodeUnknownSync(Rom);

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
});
export type RommSave = typeof RommSave.Type;
const trimSave = Schema.decodeUnknownSync(RommSave);

/** A firmware file the server holds for a platform. */
export const RommFirmware = Schema.Struct({
	id: Schema.Number,
	file_name: Schema.String,
	file_size_bytes: Schema.Number,
});
export type RommFirmware = typeof RommFirmware.Type;
const trimFirmware = Schema.decodeUnknownSync(RommFirmware);

/** A failure worth one plain line in the plugin's log. */
export class RommError extends Error {}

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
		? "RomM refused the token. It needs the roms.read and platforms.read scopes."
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
		if (!res.ok) throw new RommError(why(res.status));
		return res;
	};
	const get = (
		p: string,
		extra: Record<string, string> = {},
		timeout = true,
		signal?: AbortSignal,
	) => send("GET", p, extra, timeout, undefined, signal);

	/** A save's bytes as multipart, the way RomM's upload routes take them. */
	const upload = async (
		method: "POST" | "PUT",
		p: string,
		fileName: string,
		bytes: Uint8Array,
	): Promise<RommSave> => {
		const form = new FormData();
		form.append("saveFile", new File([bytes], fileName));
		const res = await send(method, p, {}, true, form);
		return trimSave(await res.json());
	};

	const json = async <T>(p: string): Promise<T> => {
		const res = await get(p);
		const buf = await res.arrayBuffer();
		if (buf.byteLength > MAX_JSON_BYTES) {
			throw new RommError(`RomM's answer to ${p} is too large.`);
		}
		return JSON.parse(new TextDecoder().decode(buf)) as T;
	};

	return {
		platforms: () => json<RommPlatform[]>("/api/platforms"),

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

		uploadSave: (
			romId: number,
			emulator: string,
			fileName: string,
			bytes: Uint8Array,
			hash: string,
		) =>
			upload(
				"POST",
				`/api/saves?${new URLSearchParams({ rom_id: String(romId), emulator, content_hash: hash })}`,
				fileName,
				bytes,
			),

		updateSave: (
			id: number,
			fileName: string,
			bytes: Uint8Array,
			hash: string,
		) =>
			upload(
				"PUT",
				`/api/saves/${id}?${new URLSearchParams({ content_hash: hash })}`,
				fileName,
				bytes,
			),

		/**
		 * Every ROM on these platforms, without its files: a folder game lists thousands, and a
		 * platform of them takes minutes to answer. `romDetail` has one title's files.
		 */
		roms: async (platformIds: ReadonlyArray<number>): Promise<Rom[]> => {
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
					with_filter_values: "false",
					with_rom_id_index: "false",
				});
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
		 * file's bytes on disk so far, resumed ones included.
		 */
		download: async (
			p: string,
			dest: string,
			opts: { signal?: AbortSignal; onBytes?: (bytes: number) => void } = {},
		): Promise<void> => {
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			const part = `${dest}.part`;
			let have = 0;
			try {
				have = fs.statSync(part).size;
			} catch {
				have = 0;
			}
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
				const to = fs.createWriteStream(part, { flags: append ? "a" : "w" });
				if (opts.signal) {
					await pipeline(from, counted, to, { signal: opts.signal });
				} else {
					await pipeline(from, counted, to);
				}
			} else {
				fs.writeFileSync(part, "");
			}
			fs.renameSync(part, dest);
		},
	};
};

export type RommClient = ReturnType<typeof makeClient>;
