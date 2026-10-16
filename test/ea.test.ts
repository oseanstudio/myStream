import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	decode,
	launcherEntries,
	parseManifest,
	scanRoots,
} from "../src/plugin.js";

/** The `<DiPManifest>` shape current EA app installs write. */
const dip = (
	id: string,
	exe = "Game.exe",
) => `<?xml version="1.0" encoding="utf-8"?>
<DiPManifest version="4.0">
  <gameTitles>
    <gameTitle locale="de_DE">Spiel &amp; Co</gameTitle>
    <gameTitle locale="en_US">Game &amp; Co</gameTitle>
  </gameTitles>
  <contentIDs>
    <contentID>${id}</contentID>
    <contentID>999</contentID>
  </contentIDs>
  <runtime>
    <launcher uid="trial">
      <filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Game\\Install Dir]Trial.exe</filePath>
      <trial>true</trial>
    </launcher>
    <launcher uid="full">
      <filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Game\\Install Dir]${exe}</filePath>
      <trial>false</trial>
    </launcher>
  </runtime>
</DiPManifest>`;

/** The older `<game>` shape. */
const legacy = `<game manifestVersion="3.0">
  <metadata>
    <localeInfo locale="en_US"><title>Old Game</title></localeInfo>
  </metadata>
  <contentIDs><contentID>Origin.SFT.50.0000123</contentID></contentIDs>
</game>`;

describe("installerdata.xml", () => {
	test("the English title, first content id and non-trial exe", () => {
		expect(parseManifest(dip("1026480"))).toEqual({
			title: "Game & Co",
			contentId: "1026480",
			exe: "Game.exe",
		});
	});

	test("the older shape, without a runtime", () => {
		expect(parseManifest(legacy)).toEqual({
			title: "Old Game",
			contentId: "Origin.SFT.50.0000123",
		});
	});

	test("a content id the host would refuse is no title", () => {
		expect(parseManifest(dip("1026480&x=1"))).toBeUndefined();
		expect(parseManifest("<DiPManifest/>")).toBeUndefined();
	});

	test("UTF-16LE with a BOM reads the same as UTF-8", () => {
		const text = dip("1026480");
		const utf16 = new Uint8Array([
			0xff,
			0xfe,
			...new Uint8Array(Buffer.from(text, "utf16le")),
		]);
		expect(decode(utf16)).toBe(text);
		expect(decode(new TextEncoder().encode(`﻿${text}`))).toBe(text);
	});
});

describe("scan", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ea-"));
	afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
	const game = (folder: string, xml: string) => {
		fs.mkdirSync(path.join(root, folder, "__Installer"), { recursive: true });
		fs.writeFileSync(
			path.join(root, folder, "__Installer", "installerdata.xml"),
			xml,
		);
	};

	test("one title per content id, with its folder and a confined exe", () => {
		game("Game", dip("1026480"));
		fs.writeFileSync(path.join(root, "Game", "Game.exe"), "MZ");
		game("Game Copy", dip("1026480"));
		game("Escape", dip("555", "..\\..\\Windows\\notepad.exe"));
		fs.mkdirSync(path.join(root, "Not a game"));
		expect(scanRoots([root])).toEqual([
			{
				external_id: "555",
				title: "Game & Co",
				launch: { kind: "ea", value: "555" },
				detect: { install_dir: path.join(root, "Escape") },
				platform: "PC",
			},
			{
				external_id: "1026480",
				title: "Game & Co",
				launch: { kind: "ea", value: "1026480" },
				detect: {
					install_dir: path.join(root, "Game"),
					exe: path.join(root, "Game", "Game.exe"),
				},
				platform: "PC",
			},
		]);
	});
});

test("the launcher tile is on unless switched off", () => {
	expect(launcherEntries({ launcher: false })).toEqual([]);
	const [tile] = launcherEntries({});
	expect(tile?.role).toBe("launcher");
	expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "ea" });
});
