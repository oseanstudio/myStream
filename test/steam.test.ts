// The Steam-specific half — the assembly this plugin adds on top of the kit's parsers (which are
// tested there). The real end-to-end proof is `punktfunk-plugin-steam parity --compare` on a box
// with a real Steam install.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	detectFromExe,
	installedApps,
	isTool,
	launcherEntries,
	parseHiddenAppIds,
	parsePersonaName,
	reportedAccounts,
	shortcutEntries,
	steamAccounts,
	wantedDirs,
} from "../src/plugin.js";

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "pf-steam-"));

/** A `steamapps` dir holding the given `appmanifest_<id>.acf` files. */
const steamapps = (
	manifests: Array<{ appid: number; name: string; installdir?: string }>,
	opts: { makeInstallDirs?: boolean } = {},
): string => {
	const dir = path.join(tmp(), "steamapps");
	fs.mkdirSync(dir, { recursive: true });
	for (const m of manifests) {
		const body = [
			'"AppState"',
			"{",
			`\t"appid"\t\t"${m.appid}"`,
			`\t"name"\t\t"${m.name}"`,
			...(m.installdir ? [`\t"installdir"\t\t"${m.installdir}"`] : []),
			"}",
		].join("\n");
		fs.writeFileSync(path.join(dir, `appmanifest_${m.appid}.acf`), body);
		if (opts.makeInstallDirs && m.installdir) {
			fs.mkdirSync(path.join(dir, "common", m.installdir), { recursive: true });
		}
	}
	return dir;
};

describe("installed apps", () => {
	test("reads every appmanifest and resolves the install dir under common/", () => {
		const dir = steamapps(
			[
				{ appid: 570, name: "Dota 2", installdir: "dota 2 beta" },
				{ appid: 620, name: "Portal 2", installdir: "Portal 2" },
			],
			{ makeInstallDirs: true },
		);
		const apps = installedApps([dir]);
		expect([...apps.keys()].sort((a, b) => a - b)).toEqual([570, 620]);
		expect(apps.get(570)?.name).toBe("Dota 2");
		expect(apps.get(570)?.installDir).toBe(
			path.join(dir, "common", "dota 2 beta"),
		);
	});

	test("an installdir that isn't on disk yields no hint rather than a wrong one", () => {
		// A manifest can name a dir a partial/cancelled install never created. Sending it would
		// bind the session's detection to a path that does not exist.
		const dir = steamapps([{ appid: 1, name: "Ghost", installdir: "Nowhere" }]);
		expect(installedApps([dir]).get(1)?.installDir).toBeUndefined();
	});

	test("an install dir the sandbox can't stat is still named", () => {
		// A second Windows library grants only `steamapps`' own files; mode 000 stands in for that.
		const dir = steamapps(
			[{ appid: 2, name: "Closed", installdir: "Closed" }],
			{
				makeInstallDirs: true,
			},
		);
		const common = path.join(dir, "common");
		fs.chmodSync(common, 0o000);
		try {
			expect(installedApps([dir]).get(2)?.installDir).toBe(
				path.join(common, "Closed"),
			);
		} finally {
			fs.chmodSync(common, 0o755);
		}
	});

	test("an installdir that leaves common/ names nothing", () => {
		const dir = steamapps(
			[
				{ appid: 3, name: "Climb", installdir: "../escape" },
				{ appid: 4, name: "Self", installdir: "." },
			],
			{ makeInstallDirs: true },
		);
		const apps = installedApps([dir]);
		expect(apps.get(3)?.installDir).toBeUndefined();
		expect(apps.get(4)?.installDir).toBeUndefined();
	});

	test("the FIRST library wins for an appid present in several", () => {
		// The same appid legitimately appears in two libraries mid-move; the host's scanner took
		// the first, and the parity harness compares ids, so the tie-break has to match.
		const a = steamapps([{ appid: 570, name: "From Library A" }]);
		const b = steamapps([{ appid: 570, name: "From Library B" }]);
		expect(installedApps([a, b]).get(570)?.name).toBe("From Library A");
		expect(installedApps([b, a]).get(570)?.name).toBe("From Library B");
	});

	test("a compatibility tool is told by Steam's own file, whatever its name", () => {
		const dir = steamapps(
			[
				{ appid: 1, name: "Brand New Runtime", installdir: "NewRuntime" },
				{ appid: 2, name: "Doom", installdir: "Doom" },
				{ appid: 3, name: "Proton 12.0", installdir: "gone" },
			],
			{ makeInstallDirs: true },
		);
		fs.writeFileSync(
			path.join(dir, "common", "NewRuntime", "toolmanifest.vdf"),
			'"manifest"\n{\n}\n',
		);
		fs.rmdirSync(path.join(dir, "common", "gone"));
		const tools = [...installedApps([dir]).values()].filter(isTool);
		expect(tools.map((t) => t.appid).sort()).toEqual([1, 3]);
	});

	test("non-manifest files, junk and empty dirs are all skipped quietly", () => {
		const dir = steamapps([{ appid: 570, name: "Dota 2" }]);
		fs.writeFileSync(path.join(dir, "readme.txt"), "not a manifest");
		fs.writeFileSync(
			path.join(dir, "appmanifest_bad.acf"),
			"totally malformed",
		);
		// A manifest with no usable appid+name contributes nothing.
		fs.writeFileSync(
			path.join(dir, "appmanifest_9.acf"),
			'"AppState"\n{\n\t"appid"\t"9"\n}',
		);
		expect([...installedApps([dir]).keys()]).toEqual([570]);
		expect(installedApps([path.join(tmp(), "does-not-exist")]).size).toBe(0);
	});
});

describe("folder requests", () => {
	test("keep a listed library that this sandbox cannot stat", () => {
		const root = tmp();
		const apps = path.join(root, "steamapps");
		const extra = path.join(root, "other-drive");
		fs.mkdirSync(apps, { recursive: true });
		fs.writeFileSync(
			path.join(apps, "libraryfolders.vdf"),
			`"libraryfolders"\n{\n\t"1"\n\t{\n\t\t"path" "${extra}"\n\t}\n}`,
		);
		expect(wantedDirs([root])).toContainEqual({
			path: path.join(path.resolve(extra), "steamapps"),
			files: true,
		});
	});

	test("ask for steamapps by its files, never a whole library", () => {
		const root = path.join(os.homedir(), ".local/share/Steam");
		const wanted = wantedDirs([]);
		expect(wanted).toContainEqual({
			path: path.join(root, "steamapps"),
			files: true,
		});
		expect(wanted).toContainEqual({
			path: path.join(root, "userdata", "*", "config"),
			files: true,
		});
		expect(wanted.map((w) => w.path)).not.toContain(root);
		expect(wanted.map((w) => w.path)).not.toContain(
			path.join(root, "userdata"),
		);
	});

	test("ask for Steam.app's folders under Application Support", () => {
		const root = path.join(os.homedir(), "Library/Application Support/Steam");
		const wanted = wantedDirs([]);
		expect(wanted).toContainEqual({
			path: path.join(root, "steamapps"),
			files: true,
		});
		expect(wanted).toContainEqual({
			path: path.join(root, "userdata", "*", "config"),
			files: true,
		});
	});
});

describe("the launcher tiles", () => {
	test("both tiles are on by default", () => {
		const tiles = launcherEntries({});
		expect(tiles).toHaveLength(2);
		expect(tiles[1]).toMatchObject({ external_id: "desktop" });
		expect(tiles[0]).toMatchObject({
			external_id: "big-picture",
			role: "launcher",
			launch: { kind: "steam_ui", value: "bigpicture" },
		});
	});

	test("both can be published, and both can be turned off", () => {
		const both = launcherEntries({ bigPicture: true, desktopClient: true });
		expect(both.map((t) => t.launch?.value)).toEqual(["bigpicture", "desktop"]);
		// `steam_ui` is the one kind with two values because Steam genuinely has two UIs; the host
		// owns turning each into a command.
		expect(both.every((t) => t.launch?.kind === "steam_ui")).toBe(true);
		expect(
			launcherEntries({ bigPicture: false, desktopClient: false }),
		).toEqual([]);
	});

	test("the tile ids cannot collide with a real appid", () => {
		// The host composes `steam:<external_id>`, and every real appid is digits.
		for (const t of launcherEntries({
			bigPicture: true,
			desktopClient: true,
		})) {
			expect(Number.isNaN(Number(t.external_id))).toBe(true);
		}
	});
});

describe("shortcut detect hints", () => {
	test("unwraps Steam's quoted exe, dropping trailing arguments", () => {
		expect(detectFromExe('"C:\\Games\\game.exe"')).toEqual({
			detect: { exe: "C:\\Games\\game.exe" },
		});
		expect(detectFromExe('"C:\\Games\\game.exe" -windowed -novid')).toEqual({
			detect: { exe: "C:\\Games\\game.exe" },
		});
		// A path with spaces survives, which is the whole reason Steam quotes it.
		expect(detectFromExe('"C:\\Program Files\\My Game\\game.exe"')).toEqual({
			detect: { exe: "C:\\Program Files\\My Game\\game.exe" },
		});
	});

	test("an unquoted target still yields its first token", () => {
		expect(detectFromExe("/usr/bin/retroarch -L core.so")).toEqual({
			detect: { exe: "/usr/bin/retroarch" },
		});
	});

	test("an empty target yields NO hint rather than a wrong one", () => {
		// A bad exe hint is worse than none: it would bind the session to the wrong process.
		expect(detectFromExe("")).toEqual({});
		expect(detectFromExe("   ")).toEqual({});
	});
});

/** A `"key"  "<value>"` line as Steam writes it: every quote and backslash VDF-escaped. */
const vdfLine = (key: string, value: string): string =>
	`\t\t"${key}"\t\t"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const hiddenCollection = (added: number[]): string =>
	JSON.stringify({ id: "hidden", name: "Hidden", added, removed: [] });

describe("Steam's hidden collection", () => {
	test("reads the appids out of a bare user-collections key", () => {
		const text = [
			'\t"WebStorage"',
			"\t{",
			vdfLine("CachedStorePreferences", '{"eReviewScorePreference":0}'),
			vdfLine("user-collections.hidden", hiddenCollection([440, 2864034339])),
			"\t}",
		].join("\n");
		expect(parseHiddenAppIds(text)).toEqual([440, 2864034339]);
	});

	test("reads them through the cloud-storage envelope too", () => {
		// The other nesting Steam ships: the same key inside a namespace blob, so the JSON is
		// escaped one level deeper. Both must work — we cannot tell which client wrote the file.
		const envelope = JSON.stringify([
			[
				"user-collections.hidden",
				{
					key: "user-collections.hidden",
					timestamp: 1_757_000_000,
					value: hiddenCollection([730]),
					version: "1",
				},
			],
		]);
		const text = vdfLine("cloud-storage-namespace-1", envelope);
		expect(parseHiddenAppIds(text)).toEqual([730]);
	});

	test("a shortcut appid survives as unsigned, or it matches no shortcut", () => {
		// Steam writes these as int32 in shortcuts.vdf; the parser hands back the unsigned form.
		const text = vdfLine(
			"user-collections.hidden",
			hiddenCollection([-1430932957]),
		);
		expect(parseHiddenAppIds(text)).toEqual([2864034339]);
	});

	test("no hidden collection, an empty one, or a foreign shape hides nothing", () => {
		expect(parseHiddenAppIds('\t\t"PrivateApps_1"\t\t"[]"')).toEqual([]);
		expect(
			parseHiddenAppIds(
				vdfLine("user-collections.hidden", hiddenCollection([])),
			),
		).toEqual([]);
		expect(parseHiddenAppIds('"user-collections.hidden" "not json"')).toEqual(
			[],
		);
	});
});

describe("the accounts on this PC", () => {
	/** One account's `config` dir: its name, its shortcuts and the appids it hides. */
	const account = (
		root: string,
		id: string,
		name: string | undefined,
		appids: number[],
		hides: number[] = [],
	): string => {
		const dir = path.join(root, "userdata", id, "config");
		fs.mkdirSync(dir, { recursive: true });
		const rows = appids.map((appid, i) => {
			const stored = Buffer.alloc(4);
			stored.writeUInt32LE(appid);
			return Buffer.concat([
				Buffer.from(`\x00${i}\x00\x02appid\x00`),
				stored,
				Buffer.from('\x01AppName\x00Doom\x00\x01Exe\x00"/doom.sh"\x00'),
				Buffer.from([8]),
			]);
		});
		fs.writeFileSync(
			path.join(dir, "shortcuts.vdf"),
			Buffer.concat([
				Buffer.from("\x00shortcuts\x00"),
				...rows,
				Buffer.from([8, 8]),
			]),
		);
		fs.writeFileSync(
			path.join(dir, "localconfig.vdf"),
			[
				...(name ? [vdfLine("PersonaName", name)] : []),
				vdfLine("user-collections.hidden", hiddenCollection(hides)),
			].join("\n"),
		);
		return dir;
	};
	const [OWN, SHARED, HERS] = [0x80000001, 0x80000002, 0x80000003];
	const tags = (dirs: string[]) =>
		shortcutEntries([], steamAccounts(dirs)).map((e) => [
			Number(e.external_id),
			e.accounts,
			e.hidden_by,
		]);

	test("each shortcut names the accounts that have it, once", () => {
		const root = tmp();
		const dirs = [
			account(root, "10", "Ann", [OWN, SHARED]),
			account(root, "20", "Ben", [SHARED, HERS]),
		];
		expect(tags(dirs)).toEqual([
			[OWN, ["10"], undefined],
			[SHARED, undefined, undefined],
			[HERS, ["20"], undefined],
		]);
	});

	test("a hide is its account's own; a title everyone hides is gone", () => {
		const root = tmp();
		const dirs = [
			account(root, "10", "Ann", [OWN, SHARED], [OWN, SHARED, HERS]),
			account(root, "20", "Ben", [SHARED, HERS]),
		];
		expect(tags(dirs)).toEqual([
			[SHARED, undefined, ["10"]],
			[HERS, ["20"], undefined],
		]);
	});

	test("one account tags nothing", () => {
		const root = tmp();
		// Steam's folder for nobody signed in is no second account.
		const dirs = [
			account(root, "0", undefined, []),
			account(root, "10", "Ann", [OWN, SHARED], [SHARED]),
		];
		expect(tags(dirs)).toEqual([[OWN, undefined, undefined]]);
	});

	test("an account in two Steam installs is one", () => {
		const [a, b] = [tmp(), tmp()];
		const dirs = [
			account(a, "10", "Ann", [OWN]),
			account(b, "10", "Ann", [OWN]),
		];
		expect(tags(dirs)).toEqual([[OWN, undefined, undefined]]);
	});

	test("the console offers each by name, or by id without one, never `0`", () => {
		const root = tmp();
		const dirs = [
			account(root, "0", undefined, []),
			account(root, "10", 'Ann "Q" \\o/', []),
			account(root, "20", undefined, []),
		];
		expect(reportedAccounts(steamAccounts(dirs))).toEqual([
			{ id: "10", name: 'Ann "Q" \\o/' },
			{ id: "20", name: "20" },
		]);
		expect(parsePersonaName('"PersonaName"\t\t"  "')).toBeUndefined();
	});
});

test.skipIf(process.platform !== "win32")(
	"a Windows seat asks for its own Steam copy alone",
	() => {
		const before = process.env.PUNKTFUNK_SEAT_STEAM;
		process.env.PUNKTFUNK_SEAT_STEAM = "C:\\Users\\seat\\Steam\\steam.exe";
		try {
			expect(wantedDirs([]).map((w) => w.path)).toEqual([
				"C:\\Users\\seat\\Steam\\steamapps",
				"C:\\Users\\seat\\Steam\\userdata\\*\\config",
				"C:\\Users\\seat\\Steam\\userdata\\*\\config\\grid",
				"C:\\Users\\seat\\Steam\\appcache",
				"C:\\Users\\seat\\Steam\\appcache\\librarycache\\*",
			]);
		} finally {
			if (before === undefined) delete process.env.PUNKTFUNK_SEAT_STEAM;
			else process.env.PUNKTFUNK_SEAT_STEAM = before;
		}
	},
);
