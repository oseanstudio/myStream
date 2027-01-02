// The Xbox-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-xbox parity --compare`, run on a Windows box with GDK titles installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	launcherEntries,
	parseAppxManifest,
	parseGameConfig,
	productFromCatalog,
	ratingsOf,
	scanPackages,
	scanRoots,
	withProduct,
} from "../src/plugin.js";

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
			exe: "a.exe",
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
	});
});

describe("the launcher tile", () => {
	test("is published unless switched off", () => {
		expect(launcherEntries({ launcher: false })).toEqual([]);
		const [tile] = launcherEntries({});
		expect(tile?.role).toBe("launcher");
		expect(tile?.icon).toBe("xbox");
		expect(tile?.launch).toEqual({ kind: "launcher_ui", value: "xbox" });
	});
});

describe("the store catalog", () => {
	const product = {
		ProductId: "9NKX70BBCDRN",
		LocalizedProperties: [
			{
				DeveloperName: "Playground Games",
				PublisherName: "Xbox Game Studios",
				ShortDescription: " Limitless driving fun. ",
				Images: [
					{ ImagePurpose: "Poster", Uri: "//store-images.s-microsoft.com/p" },
					{ ImagePurpose: "Poster", Uri: "//store-images.s-microsoft.com/2nd" },
					{
						ImagePurpose: "SuperHeroArt",
						Uri: "//store-images.s-microsoft.com/h",
					},
					{ ImagePurpose: "TitledHeroArt", Uri: "http://insecure/t" },
				],
			},
		],
		MarketProperties: [{ OriginalReleaseDate: "2021-11-09T05:00:00.0000000Z" }],
		Properties: { Category: "Racing & flying" },
	};

	test("maps a product onto art and metadata, keyed by its StoreId", () => {
		// The first image per purpose wins; `//` gets https, anything else is dropped.
		expect(productFromCatalog(product)).toEqual([
			"9NKX70BBCDRN",
			{
				portrait: "https://store-images.s-microsoft.com/p",
				hero: "https://store-images.s-microsoft.com/h",
				description: "Limitless driving fun.",
				developer: "Playground Games",
				publisher: "Xbox Game Studios",
				release_year: 2021,
				genres: ["Racing & flying"],
			},
		]);
	});

	test("a product without an id is skipped, and a bare one is empty", () => {
		expect(productFromCatalog({})).toBeUndefined();
		expect(productFromCatalog({ ProductId: "X" })).toEqual(["X", {}]);
		// A delisted title's release date is the catalog's 9998 sentinel, not a year.
		const delisted = {
			ProductId: "X",
			MarketProperties: [{ OriginalReleaseDate: "9998-12-30T00:00:00Z" }],
		};
		expect(productFromCatalog(delisted)).toEqual(["X", {}]);
	});

	test("a cached product is laid over the walked entry", () => {
		const e = { external_id: "9NKX70BBCDRN", title: "FH5", platform: "PC" };
		expect(withProduct(e, undefined)).toEqual(e);
		// CERO is a board the kit does not list.
		expect(
			withProduct(e, { age_ratings: ["PEGI 12", "CERO A"] }).age_ratings,
		).toEqual(["PEGI 12"]);
		expect(withProduct(e, { hero: "https://c/h", publisher: "P" })).toEqual({
			...e,
			art: { hero: "https://c/h" },
			publisher: "P",
		});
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
		// No executable Name in this config, so the install dir is the only detect signal.
		expect(entries[0]?.detect).toEqual({
			install_dir: path.join(root, "Alpha"),
		});
	});

	test("an Executable without an Id takes its app id from the appxmanifest", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-xbox-"));
		const noId = config({ identity: "Pub.KI" }).replace(' Id="Game"', "");
		for (const name of ["Packaged", "Bare"]) {
			const content = path.join(root, name, "Content");
			fs.mkdirSync(content, { recursive: true });
			fs.writeFileSync(path.join(content, "MicrosoftGame.config"), noId);
		}
		const packaged = path.join(root, "Packaged", "Content");
		fs.writeFileSync(path.join(packaged, "appxmanifest.xml"), manifest({}));

		const { entries, noAppId } = scanRoots([root]);
		expect(entries.map((e) => e.launch?.value)).toEqual([
			"Pub.KI!OpusReleaseFinal",
		]);
		// Without a manifest there is nothing to launch, and the drop is reported.
		expect(noAppId).toEqual([
			path.join(root, "Bare", "Content", "MicrosoftGame.config"),
		]);
	});

	test("the game's own exe is the detect hint when it is on disk", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-xbox-"));
		const content = path.join(root, "Beta", "Content");
		fs.mkdirSync(content, { recursive: true });
		fs.writeFileSync(path.join(content, "MicrosoftGame.config"), config({}));
		fs.writeFileSync(path.join(content, "a.exe"), "x");
		const { entries } = scanRoots([root]);
		expect(entries[0]?.detect).toEqual({
			exe: path.join(content, "a.exe"),
			install_dir: path.join(root, "Beta"),
		});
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

const manifest = (opts: { name?: string; display?: string; app?: boolean }) =>
	`<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10">
  <Identity Name="${opts.name ?? "Microsoft.OpusPG"}" Publisher="CN=x" Version="1.0.125.2" />
  <Properties><DisplayName>${opts.display ?? "Forza Horizon 3"}</DisplayName></Properties>
  ${opts.app === false ? "" : '<Applications><Application Id="OpusReleaseFinal" Executable="forza.exe" EntryPoint="Forza.App" /></Applications>'}
</Package>`;

describe("UWP titles the Xbox app installed", () => {
	test("a manifest yields the identity, the first application and a literal name", () => {
		expect(parseAppxManifest(manifest({}))).toEqual({
			identity: "Microsoft.OpusPG",
			appId: "OpusReleaseFinal",
			title: "Forza Horizon 3",
			exe: "forza.exe",
		});
		// An unresolved resource name is no title; a package with no application is no game.
		expect(
			parseAppxManifest(manifest({ display: "ms-resource:AppName" }))?.title,
		).toBe("");
		expect(parseAppxManifest(manifest({ app: false }))).toBeUndefined();
		expect(parseAppxManifest("not xml <")).toBeUndefined();
	});

	test("the Gaming Services list becomes xbox entries, minus what the root walk found", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xbox-uwp-"));
		const install = (name: string, text: string) => {
			const d = path.join(dir, name);
			fs.mkdirSync(d);
			fs.writeFileSync(path.join(d, "AppxManifest.xml"), text);
			return d;
		};
		const paths: Record<string, string> = {
			Forza_1_x64__8wekyb3d8bbwe: install("forza", manifest({})),
			Halo_1_x64__8wekyb3d8bbwe: install(
				"halo",
				manifest({ name: "Microsoft.Halo" }),
			),
		};
		fs.writeFileSync(path.join(dir, "forza", "forza.exe"), "MZ");
		const reg = {
			values: () => [
				{
					name: "Forza_1_x64__8wekyb3d8bbwe",
					data: "{A}#Microsoft.OpusPG_8wekyb3d8bbwe",
				},
				{
					name: "Halo_1_x64__8wekyb3d8bbwe",
					data: "{A}#Microsoft.Halo_8wekyb3d8bbwe",
				},
				// No install path, and a family name that is not one: both dropped.
				{ name: "Gone_1_x64__8wekyb3d8bbwe", data: "{A}#Gone_8wekyb3d8bbwe" },
				{ name: "Forza_1_x64__8wekyb3d8bbwe", data: "{A}#../evil" },
			],
			value: (key: string) => paths[key.split("\\").at(-1) ?? ""],
		};

		const got = scanPackages(new Set(["Microsoft.Halo"]), reg);
		expect(got).toEqual([
			{
				pfn: "Microsoft.OpusPG_8wekyb3d8bbwe",
				entry: {
					external_id: "Microsoft.OpusPG",
					title: "Forza Horizon 3",
					launch: { kind: "xbox", value: "Microsoft.OpusPG!OpusReleaseFinal" },
					detect: {
						exe: path.join(dir, "forza", "forza.exe"),
						install_dir: path.join(dir, "forza"),
					},
					platform: "PC",
				},
			},
		]);
	});

	test("the catalog names a title only where the scan fell back to the identity", () => {
		const entry = (title: string) => ({
			external_id: "Microsoft.OpusPG",
			title,
			launch: { kind: "xbox", value: "Microsoft.OpusPG!App" },
		});
		const product = { title: "Forza Horizon 3" };
		expect(withProduct(entry("Microsoft.OpusPG"), product).title).toBe(
			"Forza Horizon 3",
		);
		expect(withProduct(entry("My Own Name"), product).title).toBe(
			"My Own Name",
		);
	});
});

describe("age ratings", () => {
	const rated = (...ids: string[]) => ({
		MarketProperties: [
			{
				ContentRatings: ids.map((id) => ({
					RatingSystem: id.split(":")[0],
					RatingId: id,
				})),
			},
		],
	});

	test("the known boards', by the host's names", () => {
		expect(
			ratingsOf(rated("GRB:All", "ESRB:E10", "PEGI:7", "DJCTQ:14", "USK:6")),
		).toEqual(["ESRB E10+", "PEGI 7", "USK 6"]);
		expect(ratingsOf(rated("USK:Everyone", "IARC:3"))).toEqual(["USK 0"]);
	});

	test("PEGI's advice to parents is no rating", () => {
		expect(ratingsOf(rated("PEGI:!"))).toEqual([]);
		expect(ratingsOf({})).toEqual([]);
	});
});
