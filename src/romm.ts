// The RomM API calls this plugin makes, with a client token (`rmm_…`) as the bearer. Listing is
// paged by `limit`/`offset`; a ROM's files are downloaded one by one, so a disc set keeps its own
// file names and a `.cue` still finds its tracks.
import * as fs from "node:fs";
import * as path from "node:path";

const TIMEOUT_MS = 30_000;
const MAX_JSON_BYTES = 64 * 1024 * 1024;
const PAGE = 500;

export interface Platform {
	readonly id: number;
	readonly slug: string;
	readonly fs_slug: string;
	readonly display_name?: string;
	readonly name?: string;
}

export interface RomFile {
	readonly id: number;
	readonly file_name: string;
	readonly file_size_bytes: number;
	readonly full_path: string;
	readonly is_top_level?: boolean;
	readonly category?: string | null;
}

export interface Rom {
	readonly id: number;
	readonly name?: string | null;
	readonly fs_name: string;
	readonly fs_name_no_ext?: string;
	readonly fs_size_bytes?: number;
	readonly full_path?: string;
	readonly platform_id: number;
	readonly platform_slug: string;
	readonly platform_fs_slug: string;
	readonly platform_display_name?: string;
	readonly summary?: string | null;
	readonly regions?: ReadonlyArray<string>;
	readonly igdb_id?: number | null;
	readonly sgdb_id?: number | null;
	readonly path_cover_large?: string | null;
	readonly url_cover?: string | null;
	readonly missing_from_fs?: boolean;
	readonly metadatum?: {
		readonly genres?: ReadonlyArray<string>;
		readonly developers?: ReadonlyArray<string>;
		readonly publishers?: ReadonlyArray<string>;
		readonly player_count?: string;
		/** Milliseconds. */
		readonly first_release_date?: number | null;
	} | null;
	readonly files?: ReadonlyArray<RomFile>;
}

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

const why = (status: number): string =>
	status === 401 || status === 403
		? "RomM refused the token. It needs the roms.read and platforms.read scopes."
		: `RomM answered HTTP ${status}.`;

export const makeClient = (
	base: string,
	token: string,
	fetchImpl: Fetch = fetch,
) => {
	const headers = { authorization: `Bearer ${token}` };

	// Redirects are refused: following one would hand the token to wherever it points.
	const get = async (p: string, timeout = true): Promise<Response> => {
		const res = await fetchImpl(`${base}${p}`, {
			headers,
			redirect: "manual",
			...(timeout ? { signal: AbortSignal.timeout(TIMEOUT_MS) } : {}),
		});
		if (res.status >= 300 && res.status < 400) {
			throw new RommError(
				`RomM redirected to ${res.headers.get("location") ?? "another address"}. Use that address in the settings.`,
			);
		}
		if (!res.ok) throw new RommError(why(res.status));
		return res;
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
		platforms: () => json<Platform[]>("/api/platforms"),

		/** One ROM with its files. */
		romDetail: (id: number) => json<Rom>(`/api/roms/${id}`),

		/** Every ROM on these platforms, with its files. */
		roms: async (platformIds: ReadonlyArray<number>): Promise<Rom[]> => {
			if (platformIds.length === 0) return [];
			const out: Rom[] = [];
			for (let offset = 0; ; offset += PAGE) {
				const q = new URLSearchParams({
					limit: String(PAGE),
					offset: String(offset),
					order_by: "id",
					order_dir: "asc",
					with_files: "true",
					with_char_index: "false",
					with_filter_values: "false",
					with_rom_id_index: "false",
				});
				for (const id of platformIds) q.append("platform_ids", String(id));
				const page = await json<{ items?: Rom[]; total?: number | null }>(
					`/api/roms?${q}`,
				);
				const items = page.items ?? [];
				out.push(...items);
				if (items.length < PAGE) break;
				if (page.total != null && offset + PAGE >= page.total) break;
			}
			return out;
		},

		/**
		 * Save one file to `dest` through a `.part` file, so a cut download never looks complete.
		 * No timeout: a disc image over a slow link takes as long as it takes.
		 */
		download: async (p: string, dest: string): Promise<void> => {
			const res = await get(p, false);
			fs.mkdirSync(path.dirname(dest), { recursive: true });
			const part = `${dest}.part`;
			await Bun.write(part, res);
			fs.renameSync(part, dest);
		},
	};
};

export type RommClient = ReturnType<typeof makeClient>;
