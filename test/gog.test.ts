// The GOG-specific half. Everything else this plugin does (claiming the store, reconciling, serving
// __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-gog parity --compare`, run on a Windows box with GOG actually installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	confinedAbs,
	launcherEntries,
	playTask,
	productFromV2,
	ratingsOf,
	registryTask,
	withProduct,
} from "../src/plugin.js";

/** A throwaway install dir holding a `goggame-<id>.info` with the given playTasks. */
const withManifest = (
	id: string,
	tasks: unknown,
	body?: (install: string) => void,
) => {
	const install = fs.mkdtempSync(path.join(os.tmpdir(), "pf-gog-"));
	try {
		fs.writeFileSync(
			path.join(install, `goggame-${id}.info`),
			JSON.stringify({ playTasks: tasks }),
		);
		body?.(install);
		return { install, task: playTask(install, id) };
	} finally {
		// The caller asserts on the returned value; the dir is cleaned by the OS temp sweep, and
		// removing it here would break the `isFile`-style checks a caller might still want.
	}
};

describe("the registry's own task", () => {
	const install = "C:\\Games\\Witcher";

	test("an exe and a working dir under the install dir are kept, args as written", () => {
		expect(
			registryTask(install, {
				exe: "C:\\Games\\Witcher\\bin\\witcher.exe",
				launchParam: "-fs",
				workingDir: "c:\\games\\witcher\\bin",
			}),
		).toEqual({
			exe: "C:\\Games\\Witcher\\bin\\witcher.exe",
			args: "-fs",
			workdir: "c:\\games\\witcher\\bin",
		});
	});

	test("an exe outside the install dir, or none, yields nothing", () => {
		expect(
			registryTask(install, { exe: "C:\\Windows\\System32\\cmd.exe" }),
		).toBeUndefined();
		expect(
			registryTask(install, { exe: "D:\\Games\\Witcher\\witcher.exe" }),
		).toBeUndefined();
		expect(
			registryTask(install, { exe: "C:\\Games\\Witcher\\..\\Other\\x.exe" }),
		).toBeUndefined();
		expect(registryTask(install, {})).toBeUndefined();
		expect(confinedAbs(install, install)).toBeUndefined();
	});

	test("a working dir outside the install dir falls back to it", () => {
		expect(
			registryTask(install, {
				exe: "C:\\Games\\Witcher\\witcher.exe",
				workingDir: "C:\\Temp",
			})?.workdir,
		).toBe(install);
	});
});

describe("play-task resolution", () => {
	test("prefers the primary FileTask, then the first FileTask", () => {
		const { install, task } = withManifest("1207658924", [
			{ type: "URLTask", path: "https://gog.com" },
			{ type: "FileTask", path: "secondary.exe" },
			{
				type: "FileTask",
				isPrimary: true,
				path: "game.exe",
				arguments: "-windowed",
				workingDir: "bin",
			},
		]);
		expect(task).toEqual({
			exe: path.join(install, "game.exe"),
			args: "-windowed",
			workdir: path.join(install, "bin"),
		});

		// No primary → the first FileTask wins, and a URLTask is never it.
		const second = withManifest("2", [
			{ type: "URLTask", path: "https://gog.com" },
			{ type: "FileTask", path: "only.exe" },
		]);
		expect(second.task?.exe).toBe(path.join(second.install, "only.exe"));
		expect(second.task?.args).toBe("");
		// No workingDir → the install root, not undefined.
		expect(second.task?.workdir).toBe(second.install);
	});

	test("refuses an exe path that escapes the install dir", () => {
		// The manifest is attacker-writable in the threat model this guard exists for: a drive
		// prefix, a root, or a `..` all let a naive join REPLACE or climb out of the base on
		// Windows, which would hand the host an arbitrary program to run
		// (security-review 2026-07-17). Refusing the ENTRY is the point — not falling back.
		for (const bad of [
			"..\\..\\Windows\\System32\\calc.exe",
			"../../evil.exe",
			"C:\\Windows\\System32\\calc.exe",
			"\\Windows\\System32\\calc.exe",
		]) {
			const { task } = withManifest("3", [
				{ type: "FileTask", isPrimary: true, path: bad },
			]);
			expect(task).toBeUndefined();
		}
	});

	test("a working dir that escapes falls back to the install root", () => {
		// Unlike the exe, the working dir is not the thing being executed — refusing the whole
		// title over it would cost more than it buys, so it degrades instead.
		const { install, task } = withManifest("4", [
			{
				type: "FileTask",
				isPrimary: true,
				path: "game.exe",
				workingDir: "..\\..\\elsewhere",
			},
		]);
		expect(task?.exe).toBe(path.join(install, "game.exe"));
		expect(task?.workdir).toBe(install);
	});

	test("no manifest, no playTasks, or no FileTask yields nothing", () => {
		const empty = fs.mkdtempSync(path.join(os.tmpdir(), "pf-gog-"));
		expect(playTask(empty, "nope")).toBeUndefined();
		expect(withManifest("5", []).task).toBeUndefined();
		expect(
			withManifest("6", [{ type: "URLTask", path: "https://gog.com" }]).task,
		).toBeUndefined();
	});
});

describe("the launcher tile", () => {
	test("is published unless switched off", () => {
		expect(launcherEntries({ launcher: false })).toEqual([]);
		const [tile] = launcherEntries({});
		expect(tile?.role).toBe("launcher");
		expect(tile?.icon).toBe("gog");
		expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "gog" });
	});
});

describe("the product lookup", () => {
	test("maps the v2 product onto art and metadata", () => {
		const p = productFromV2({
			_links: {
				boxArtImage: { href: "https://images.gog-statics.com/box.jpg" },
				backgroundImage: { href: "https://images.gog-statics.com/bg.jpg" },
				logo: { href: "http://images.gog-statics.com/logo.png" },
			},
			_embedded: {
				developers: [{ name: "CD PROJEKT RED" }],
				publisher: { name: "CD PROJEKT RED" },
				product: { globalReleaseDate: "2015-05-19T00:00:00+02:00" },
				tags: [{ name: "Role-playing" }, { name: "Fantasy" }],
			},
		});
		// The logo is plain http, so it is dropped: clients render these URLs.
		expect(p).toEqual({
			portrait: "https://images.gog-statics.com/box.jpg",
			hero: "https://images.gog-statics.com/bg.jpg",
			developer: "CD PROJEKT RED",
			publisher: "CD PROJEKT RED",
			release_year: 2015,
			genres: ["Role-playing", "Fantasy"],
		});
	});

	test("junk yields an empty product, never a throw", () => {
		expect(productFromV2(null)).toEqual({});
		expect(productFromV2("nope")).toEqual({});
		expect(
			productFromV2({ _embedded: { product: { globalReleaseDate: "soon" } } }),
		).toEqual({});
	});

	test("a cached product is laid over the registry entry", () => {
		const e = {
			external_id: "1",
			title: "Game",
			platform: "PC",
		};
		expect(withProduct(e, undefined)).toEqual(e);
		// CERO is a board the kit does not list.
		expect(
			withProduct(e, { age_ratings: ["PEGI 12", "CERO A"] }).age_ratings,
		).toEqual(["PEGI 12"]);
		expect(
			withProduct(e, { portrait: "https://c/p.jpg", release_year: 2015 }),
		).toEqual({
			...e,
			art: { portrait: "https://c/p.jpg" },
			release_year: 2015,
		});
	});
});

describe("age ratings", () => {
	// The shapes GOG answers with: The Witcher 3, then Stardew Valley.
	test("each board's, by the host's names", () => {
		expect(
			ratingsOf({
				_embedded: {
					esrbRating: {
						category: { name: "Mature 17+", id: 18 },
						ageRating: 17,
					},
					pegiRating: { ageRating: 18, contentDescriptors: [] },
					uskRating: { ageRating: 18, category: { name: "Not approved" } },
				},
			}),
		).toEqual(["ESRB M", "PEGI 18", "USK 18"]);
		expect(
			ratingsOf({
				_embedded: {
					pegiRating: { ageRating: 7 },
					brRating: { ageRating: 10 },
				},
			}),
		).toEqual(["PEGI 7"]);
	});

	test("USK 0 counts, an unknown ESRB age and a missing one don't", () => {
		expect(
			ratingsOf({
				_embedded: {
					uskRating: { ageRating: 0 },
					esrbRating: { ageRating: 3 },
				},
			}),
		).toEqual(["USK 0"]);
		expect(ratingsOf(null)).toEqual([]);
	});
});
