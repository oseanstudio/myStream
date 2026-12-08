import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	baseUrl,
	type Fetch,
	makeClient,
	serverKey,
} from "../src/domain/romm/client.js";

const answer =
	(routes: (url: string, init: RequestInit) => Response) =>
	(calls: string[]): Fetch =>
	async (url, init) => {
		calls.push(
			`${url} ${(init.headers as Record<string, string>).authorization}`,
		);
		return routes(url, init);
	};

const rom = (id: number) => ({
	id,
	fs_name: `Game ${id}.sfc`,
	platform_id: 1,
	platform_slug: "snes",
	platform_fs_slug: "snes",
	// A field this plugin never keeps, dropped on the way in.
	sha1_hash: "abc",
});

describe("server address", () => {
	test("http(s) only, no trailing slash; one folder-safe key per server", () => {
		expect(baseUrl("https://romm.lan/")).toBe("https://romm.lan");
		expect(baseUrl(" http://nas:8080/romm/ ")).toBe("http://nas:8080/romm");
		expect(baseUrl("ftp://romm.lan")).toBeUndefined();
		expect(baseUrl("romm.lan")).toBeUndefined();
		expect(serverKey("https://romm.lan")).toBe("romm.lan");
		expect(serverKey("http://nas:8080/romm")).toBe("nas_8080_romm");
	});
});

describe("client", () => {
	test("pages through every ROM with the token, without its files, trimmed", async () => {
		const calls: string[] = [];
		const all = Array.from({ length: 501 }, (_, i) => rom(i + 1));
		const fetchImpl = answer((url) => {
			const q = new URL(url).searchParams;
			const offset = Number(q.get("offset"));
			return Response.json({
				items: all.slice(offset, offset + 500),
				total: all.length,
			});
		})(calls);
		const roms = await makeClient("https://romm.lan", "rmm_x", fetchImpl).roms([
			3, 4,
		]);
		expect(roms.length).toBe(501);
		expect(calls.length).toBe(2);
		expect(calls[0]).toContain("platform_ids=3&platform_ids=4");
		expect(calls[0]).toContain("with_files=false");
		expect(calls[0]).toContain("with_provider_metadata=false");
		expect(calls[0]?.endsWith(" Bearer rmm_x")).toBe(true);
		expect("sha1_hash" in (roms[0] as object)).toBe(false);
	});

	test("now playing clears with the device in the query", async () => {
		const seen: string[] = [];
		const fetchImpl: Fetch = async (url, init) => {
			seen.push(`${init.method} ${url} ${init.body ?? ""}`);
			return new Response(null, { status: 204 });
		};
		await makeClient("https://romm.lan", "rmm_x", fetchImpl).playing(
			"dev-1",
			7,
			false,
		);
		expect(seen).toEqual([
			"DELETE https://romm.lan/api/activity/heartbeat?device_id=dev-1 ",
		]);
	});

	test("a refused token and a redirect say what to fix", async () => {
		const refused = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer(() => new Response("", { status: 403 }))([]),
		);
		await expect(refused.platforms()).rejects.toThrow("Sign in again");
		const moved = makeClient(
			"http://romm.lan",
			"rmm_x",
			answer(
				() =>
					new Response("", {
						status: 301,
						headers: { location: "https://romm.lan/api/platforms" },
					}),
			)([]),
		);
		await expect(moved.platforms()).rejects.toThrow(
			"https://romm.lan/api/platforms",
		);
	});

	const root = fs.mkdtempSync(path.join(os.tmpdir(), "romm-dl-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

	test("a download lands in place, never as a half file", async () => {
		const dest = path.join(root, "psx", "7", "Game.cue");
		const ok = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer(() => new Response("FILE"))([]),
		);
		await ok.download("/api/roms/1/files/content/Game.cue", dest);
		expect(fs.readFileSync(dest, "utf8")).toBe("FILE");
		expect(fs.existsSync(`${dest}.part`)).toBe(false);
		const broken = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer(() => new Response("", { status: 500 }))([]),
		);
		const other = path.join(root, "psx", "8", "Game.cue");
		await expect(broken.download("/x", other)).rejects.toThrow("HTTP 500");
		expect(fs.existsSync(other)).toBe(false);
	});

	test("a cut download resumes from its part; a server without ranges starts over", async () => {
		const dest = path.join(root, "psx", "9", "Disc.chd");
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(`${dest}.part`, "FI");
		const ranges: string[] = [];
		const partial = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer((_url, init) => {
				const range = (init.headers as Record<string, string>).range ?? "";
				ranges.push(range);
				return range === "bytes=2-"
					? new Response("LE", { status: 206 })
					: new Response("FILE");
			})([]),
		);
		await partial.download("/x", dest);
		expect(ranges).toEqual(["bytes=2-"]);
		expect(fs.readFileSync(dest, "utf8")).toBe("FILE");

		const dest2 = path.join(root, "psx", "9", "Other.chd");
		fs.writeFileSync(`${dest2}.part`, "junk");
		const whole = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer(() => new Response("FILE"))([]),
		);
		await whole.download("/x", dest2);
		expect(fs.readFileSync(dest2, "utf8")).toBe("FILE");
	});
});
