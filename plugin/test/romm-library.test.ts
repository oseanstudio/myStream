import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolveConfig } from "@rom-manager/contract";
import {
	commonLibraries,
	libraryFolders,
	libraryRoots,
	listedOnly,
	platformOfFolder,
	withCommonLibraries,
} from "../src/domain/romm/library.js";

test("a config with no root scans the common library folders, one naming roots does not", () => {
	const none = withCommonLibraries(resolveConfig({}), "/h");
	expect(libraryFolders(none)).toEqual(commonLibraries("/h"));
	expect(commonLibraries("/h", false)).toContain("/h/Emulation/roms");
	expect(commonLibraries("/h", true)).not.toContain("/h/roms");
	const mine = resolveConfig({ roots: [{ dir: "/games/roms" }] });
	expect(withCommonLibraries(mine, "/h")).toBe(mine);
});

import { registryWith } from "./registry.js";

const config = resolveConfig({
	roots: [
		{ dir: "/mnt/games/roms/ps2", platform: "ps2" },
		{ dir: "/mnt/games/roms/wiiu/roms/Base Games", platform: "wiiu" },
	],
	sources: [
		{
			kind: "romm",
			url: "http://romm.lan",
			token: "t",
			libraryFolder: " /mnt/games/roms ",
		},
		{
			kind: "romm",
			url: "http://off.lan",
			token: "t",
			enabled: false,
			libraryFolder: "/off",
		},
	],
});

describe("a RomM library folder on this host", () => {
	test("a configured root under a linked home covers the same folder", () => {
		// Fedora Atomic: the root typed under `/var/home`, the library under `/home`.
		const base = fs.realpathSync(
			fs.mkdtempSync(path.join(os.tmpdir(), "pf-linkhome-")),
		);
		fs.mkdirSync(path.join(base, "var/home/u/roms/ps2"), { recursive: true });
		fs.symlinkSync(path.join(base, "var/home"), path.join(base, "home"));
		try {
			const linked = resolveConfig({
				roots: [
					{ dir: path.join(base, "var/home/u/roms/ps2"), platform: "ps2" },
				],
				sources: [
					{
						kind: "romm",
						url: "http://romm.lan",
						token: "t",
						libraryFolder: path.join(base, "home/u/roms"),
					},
				],
			});
			const roots = libraryRoots(
				linked,
				() => ["ps2"],
				platformOfFolder(registryWith(), []),
			);
			expect(roots).toEqual([]);
		} finally {
			fs.rmSync(base, { recursive: true, force: true });
		}
	});

	test("each platform folder in it is a root, unless a configured root covers it", () => {
		const roots = libraryRoots(
			config,
			(dir) =>
				dir === "/mnt/games/roms"
					? ["gc", "ps2", "wiiu", "xbox360", "model3", "screenshots"]
					: [],
			platformOfFolder(registryWith(), [{ slug: "ngc", folder: "gc" }]),
		);
		expect(roots).toEqual([
			{ dir: "/mnt/games/roms/gc", platform: "ngc", listed: true },
			{ dir: "/mnt/games/roms/xbox360", platform: "xbox360", listed: true },
			{ dir: "/mnt/games/roms/model3", platform: "model3", listed: true },
		]);
	});

	test("keeps what RomM lists there, drops the rest; configured roots keep everything", () => {
		const at = (rootDir: string, relPath: string, linked?: string) => ({
			platform: "wiiu",
			rootDir,
			absPath: `${rootDir}/${relPath}/code/game.rpx`,
			relPath,
			ext: ".rpx",
			stem: relPath,
			isArchive: false,
			isFolder: true,
			gameDir: `${rootDir}/${relPath}`,
			...(linked ? { linked: { externalId: linked } } : {}),
		});
		const base = at("/mnt/games/roms/wiiu", "roms/Base Games/DKC", "romm/r/1");
		const update = at(
			"/mnt/games/roms/wiiu",
			"roms/Updates and DLC/DKC (UPDATE DATA)",
		);
		const mine = at("/home/me/wiiu", "Homebrew");
		expect(
			listedOnly(
				[base, update, mine],
				[{ dir: "/mnt/games/roms/wiiu", platform: "wiiu", listed: true }],
			),
		).toEqual([base, mine]);
	});

	test("a folder of system folders of my own lists every game in them", () => {
		const own = resolveConfig({ roots: [{ dir: "/srv/roms" }] });
		const roots = libraryRoots(
			own,
			(dir) =>
				dir === "/srv/roms" ? ["psx", "bios", "dreamcast", "notes"] : [],
			platformOfFolder(registryWith(), []),
		);
		expect(roots).toEqual([
			{ dir: "/srv/roms/psx", platform: "psx" },
			{ dir: "/srv/roms/dreamcast", platform: "dc" },
		]);
		expect(libraryFolders(own)).toEqual(["/srv/roms"]);
	});

	test("only enabled servers name one, trimmed", () => {
		expect(libraryFolders(config)).toEqual(["/mnt/games/roms"]);
	});
});
