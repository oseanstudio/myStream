import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { baseUrl, type Fetch, makeClient } from "../src/romm.js";

const answer =
	(routes: (url: string) => Response) =>
	(calls: string[]): Fetch =>
	async (url, init) => {
		calls.push(
			`${url} ${(init.headers as Record<string, string>).authorization}`,
		);
		return routes(url);
	};

describe("server address", () => {
	test("http(s) only, no trailing slash", () => {
		expect(baseUrl("https://romm.lan/")).toBe("https://romm.lan");
		expect(baseUrl(" http://nas:8080/romm/ ")).toBe("http://nas:8080/romm");
		expect(baseUrl("ftp://romm.lan")).toBeUndefined();
		expect(baseUrl("romm.lan")).toBeUndefined();
	});
});

describe("client", () => {
	test("pages through every ROM with the token, files included", async () => {
		const calls: string[] = [];
		const all = Array.from({ length: 501 }, (_, i) => ({ id: i + 1 }));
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
		expect(calls[0]).toContain("with_files=true");
		expect(calls[0]?.endsWith(" Bearer rmm_x")).toBe(true);
	});

	test("a refused token and a redirect say what to fix", async () => {
		const refused = makeClient(
			"https://romm.lan",
			"rmm_x",
			answer(() => new Response("", { status: 403 }))([]),
		);
		await expect(refused.platforms()).rejects.toThrow(
			"roms.read and platforms.read",
		);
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
});
