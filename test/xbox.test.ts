// The Xbox-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-xbox parity --compare`, run on a Windows box with GDK titles installed.
import { describe, expect, test } from "bun:test";
import { launcherEntries, parseGameConfig } from "../src/plugin.js";

const config = (opts: {
	identity?: string;
	appId?: string;
	display?: string;
	storeId?: string;
	manyExecutables?: boolean;
}) => {
	const execs = opts.manyExecutables
		? `<Executable Id="${opts.appId ?? "Game"}" Name="a.exe" /><Executable Id="Second" Name="b.exe" />`
		: `<Executable Id="${opts.appId ?? "Game"}" Name="a.exe" />`;
	return `<?xml version="1.0" encoding="utf-8"?>
<Game configVersion="1">
  <Identity Name="${opts.identity ?? "Publisher.Title"}" Publisher="CN=x" Version="1.0.0.0" />
  <ExecutableList>${execs}</ExecutableList>
  ${opts.display === undefined ? "" : `<ShellVisuals DefaultDisplayName="${opts.display}" />`}
  ${opts.storeId === undefined ? "" : `<StoreId>${opts.storeId}</StoreId>`}
</Game>`;
};

describe("MicrosoftGame.config parsing", () => {
	test("reads the identity, the first executable's id, the title and the store id", () => {
		const g = parseGameConfig(
			config({
				identity: "Microsoft.Halo",
				appId: "Game",
				display: "Halo Infinite",
				storeId: "9PP5G1F0C2B7",
			}),
			"Halo Infinite Folder",
		);
		expect(g).toEqual({
			identity: "Microsoft.Halo",
			appId: "Game",
			title: "Halo Infinite",
			storeId: "9PP5G1F0C2B7",
		});
	});

	test("a single Executable and a list of them both parse", () => {
		// The XML parser collapses one child to an object instead of an array, so the FIRST
		// executable has to be picked out of either shape — that is the AUMID's app id.
		const one = parseGameConfig(config({ appId: "Game" }));
		const many = parseGameConfig(
			config({ appId: "Game", manyExecutables: true }),
		);
		expect(one?.appId).toBe("Game");
		expect(many?.appId).toBe("Game");
	});

	test("the title falls back folder-then-package when DefaultDisplayName is unusable", () => {
		// A GDK manifest routinely carries an UNRESOLVED `ms-resource:` reference here; rendering
		// that as the title would put literal `ms-resource:...` on a client's poster.
		const res = parseGameConfig(
			config({ identity: "Pub.Game", display: "ms-resource:AppDisplayName" }),
			"Nice Folder Name",
		);
		expect(res?.title).toBe("Nice Folder Name");

		// No usable display name and no folder → the package name, never an empty string.
		const bare = parseGameConfig(config({ identity: "Pub.Game", display: "" }));
		expect(bare?.title).toBe("Pub.Game");
	});

	test("a numeric StoreId survives as a string", () => {
		// The XML parser coerces a digits-only element to a number; the id is used as a key and
		// must not arrive as `12345` where the rest of the code expects text.
		const g = parseGameConfig(config({ storeId: "12345" }));
		expect(g?.storeId).toBe("12345");
	});

	test("no StoreId yields an empty string, so the Identity becomes the key", () => {
		const g = parseGameConfig(config({ identity: "Pub.NoStore" }));
		expect(g?.storeId).toBe("");
	});

	test("junk, or a manifest missing the load-bearing fields, yields nothing", () => {
		expect(parseGameConfig("not xml at all <<<")).toBeUndefined();
		expect(parseGameConfig("<Other />")).toBeUndefined();
		// No Identity@Name.
		expect(
			parseGameConfig(
				'<Game><ExecutableList><Executable Id="Game" /></ExecutableList></Game>',
			),
		).toBeUndefined();
		// No Executable@Id — without it there is no AUMID app id and nothing to launch.
		expect(
			parseGameConfig('<Game><Identity Name="Pub.Game" /></Game>'),
		).toBeUndefined();
	});
});

describe("the launcher tile", () => {
	test("is not published — the host has no verified way to open the Xbox app", () => {
		expect(launcherEntries({})).toEqual([]);
		expect(launcherEntries({ launcher: true })).toEqual([]);
	});
});
