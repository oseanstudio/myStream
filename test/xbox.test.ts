// The Xbox-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-xbox parity --compare`, run on a Windows box with GDK titles installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { launcherEntries, parseGameConfig, scanRoots } from "../src/plugin.js";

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

describe("walking a root", () => {
	/** A `<root>\<name>\Content\MicrosoftGame.config` tree, as the Xbox app lays one out. */
	const game = (root: string, name: string): string => {
		const content = path.join(root, name, "Content");
		fs.mkdirSync(content, { recursive: true });
		fs.writeFileSync(
			path.join(content, "MicrosoftGame.config"),
			`<?xml version="1.0"?><Game><Identity Name="Pub.${name}" />` +
				'<ExecutableList><Executable Id="Game" /></ExecutableList>' +
				`<ShellVisuals DefaultDisplayName="${name}" /><StoreId>ST${name}</StoreId></Game>`,
		);
		return content;
	};

	test("finds the titles and skips folders that are not games", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-xbox-"));
		game(root, "Alpha");
		fs.mkdirSync(path.join(root, "NotAGame"), { recursive: true });

		const { entries, blocked } = scanRoots([root]);
		expect(entries.map((e) => e.title)).toEqual(["Alpha"]);
		expect(entries[0]?.launch).toEqual({
			kind: "xbox",
			value: "Pub.Alpha!Game",
		});
		// A folder without a config is not a game — silence is right there.
		expect(blocked).toEqual([]);
	});

	test("a config it cannot read is collected, not silently dropped", () => {
		// The whole point: an unreadable title used to vanish into "no Xbox games installed".
		if (process.platform === "win32" || process.getuid?.() === 0) return;
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-xbox-"));
		game(root, "Readable");
		const locked = game(root, "Locked");
		fs.chmodSync(locked, 0o000);
		try {
			const { entries, blocked } = scanRoots([root]);
			expect(entries.map((e) => e.title)).toEqual(["Readable"]);
			expect(blocked).toEqual([
				path.join(root, "Locked", "Content", "MicrosoftGame.config"),
			]);
		} finally {
			fs.chmodSync(locked, 0o700);
		}
	});
});
