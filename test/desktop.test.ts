// The desktop-entry half: which files become games, what the Exec line turns into, and what the
// host is told to run. Everything else this plugin does is the kit's and is tested there.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	applicationDirs,
	cleanExec,
	externalId,
	iconFile,
	parseDesktopEntry,
	scanDirs,
	toEntry,
	tryExecFound,
} from "../src/plugin.js";

// A throwaway XDG tree: a user-level applications dir that shadows a system-level one.
let root: string;
let user: string;
let system: string;

const entry = (dir: string, file: string, body: string) => {
	fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
	fs.writeFileSync(path.join(dir, file), `[Desktop Entry]\n${body}\n`);
};

beforeAll(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-desktop-"));
	user = path.join(root, "home/applications");
	system = path.join(root, "usr/applications");
	fs.mkdirSync(path.join(root, "home/icons/hicolor/128x128/apps"), {
		recursive: true,
	});
	fs.writeFileSync(
		path.join(root, "home/icons/hicolor/128x128/apps/quail.png"),
		"png",
	);
	fs.writeFileSync(path.join(root, "cover.png"), "png");
	fs.writeFileSync(path.join(root, "cover.svg"), "<svg/>");

	entry(
		user,
		"quail.desktop",
		[
			"Type=Application",
			"Name=Quail",
			"Name[de]=Wachtel",
			"# a comment",
			'Exec=quail --map %f --title %c 100%% "a\\sb" %U',
			"Path=/opt/quail",
			"Icon=quail",
			"Categories=Game;ActionGame;",
		].join("\n"),
	);
	entry(
		system,
		"org.example.Flap.desktop",
		[
			"Type=Application",
			"Name=Flap",
			"Exec=/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=flap --file-forwarding org.example.Flap @@u %U @@",
			`Icon=${path.join(root, "cover.png")}`,
			"X-Flatpak=org.example.Flap",
			"Categories=Game;",
		].join("\n"),
	);
	// Hidden in the user dir, visible in the system dir: the user's copy owns the id.
	entry(
		user,
		"hidden.desktop",
		"Type=Application\nName=Hidden\nExec=hidden\nCategories=Game;\nNoDisplay=true",
	);
	entry(
		system,
		"hidden.desktop",
		"Type=Application\nName=Hidden\nExec=hidden\nCategories=Game;",
	);
	entry(
		system,
		"editor.desktop",
		"Type=Application\nName=Editor\nExec=editor\nCategories=Utility;TextEditor;",
	);
	entry(
		user,
		"Half-Life.desktop",
		"Type=Application\nName=Half-Life\nExec=steam steam://rungameid/70\nCategories=Game;",
	);
	entry(
		user,
		"dup.desktop",
		"Type=Application\nName=First\nExec=first\nCategories=Game;",
	);
	entry(
		system,
		"dup.desktop",
		"Type=Application\nName=Second\nExec=second\nCategories=Game;",
	);
	entry(
		system,
		"gone.desktop",
		`Type=Application\nName=Gone\nExec=gone\nTryExec=${path.join(root, "nope/gone")}\nCategories=Game;`,
	);
	entry(
		system,
		"sub/nested.desktop",
		"Type=Application\nName=Nested\nExec=nested\nCategories=Game;",
	);
	entry(
		system,
		"net.lutris.Lutris.desktop",
		"Type=Application\nName=Lutris\nExec=lutris %U\nCategories=Game;",
	);
	// The Punktfunk client calls itself a game; streaming it from the host is never the point.
	entry(
		system,
		"io.unom.Punktfunk.desktop",
		"Type=Application\nName=Punktfunk\nExec=punktfunk\nCategories=Game;",
	);
	// A menu shows a file whose name has spaces, so the library does too.
	entry(
		user,
		"Bloons TD 6.desktop",
		"Type=Application\nName=Bloons TD 6\nExec=bloons\nCategories=Game;",
	);
	entry(
		user,
		"line\nbreak.desktop",
		"Type=Application\nName=Line\nExec=line\nCategories=Game;",
	);
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const scan = () => scanDirs([user, system]);

describe("scan", () => {
	test("lists games, first dir wins, launchers, their shortcuts and bad ids are skipped", () => {
		const ids = scan().map((g) => g.id);
		expect(ids).toEqual([
			"Bloons TD 6.desktop",
			"dup.desktop",
			"quail.desktop",
			"org.example.Flap.desktop",
			"sub-nested.desktop",
		]);
		expect(scan().find((g) => g.id === "dup.desktop")?.name).toBe("First");
	});

	test("a game becomes an entry the host launches by desktop id", () => {
		const roots = [path.join(root, "home"), path.join(root, "usr")];
		const quail = toEntry(scan().find((g) => g.id === "quail.desktop")!, roots);
		expect(quail).toEqual({
			external_id: "quail.desktop",
			title: "Quail",
			launch: { kind: "desktop_id", value: "quail.desktop" },
			art: {
				header: `file://${path.join(root, "home/icons/hicolor/128x128/apps/quail.png")}`,
			},
			platform: "PC",
			// `Categories=Game;ActionGame;` — the subtype reads as a genre.
			genres: ["Action"],
		});
		const flap = toEntry(
			scan().find((g) => g.id === "org.example.Flap.desktop")!,
			roots,
		);
		expect(flap.art?.header).toBe(`file://${path.join(root, "cover.png")}`);
	});

	test("an icon is never SVG, and a relative icon path is refused", () => {
		expect(iconFile(path.join(root, "cover.svg"), [])).toBeUndefined();
		expect(iconFile("../cover.png", [root])).toBeUndefined();
		expect(iconFile("quail.png", [path.join(root, "home")])).toBe(
			path.join(root, "home/icons/hicolor/128x128/apps/quail.png"),
		);
	});
});

describe("launch", () => {
	test("an entry publishes its desktop id, not a command", () => {
		const games = scanDirs([user, system]);
		const quail = games.find((g) => g.id === "quail.desktop");
		expect(toEntry(quail!, []).launch).toEqual({
			kind: "desktop_id",
			value: "quail.desktop",
		});
	});

	test("a name with spaces launches as it is, under an id every client accepts", () => {
		const game = scanDirs([user]).find((g) => g.name === "Bloons TD 6");
		const { external_id, launch } = toEntry(game!, []);
		expect(launch).toEqual({
			kind: "desktop_id",
			value: "Bloons TD 6.desktop",
		});
		expect(external_id).toBe("Bloons@20TD@206.desktop");
		// Decky's allowlist, the narrowest one an id passes through.
		for (const id of ["Baldur's Gate (GOG) 100%", "Pokémon", "a@20b", "🎮"]) {
			expect(externalId(id)).toMatch(/^[A-Za-z0-9._:@[\]-]+$/);
		}
		expect(externalId("a@20b")).not.toBe(externalId("a b"));
		// An id that was already published stays what it is.
		expect(externalId("org.x_y-z+1.desktop")).toBe("org.x_y-z+1.desktop");
	});

	test("what the menu hides, we never publish", () => {
		const ids = scanDirs([user, system]).map((g) => g.id);
		expect(ids).not.toContain("hidden.desktop");
		expect(ids).not.toContain("Half-Life.desktop");
	});
});

describe("parsing", () => {
	test("field codes go, %% folds, desktop escapes unescape", () => {
		expect(cleanExec("game %f %F %u %U %d %D %n %N %i %c %k %v %m")).toBe(
			"game",
		);
		expect(cleanExec("game 50%% --x")).toBe("game 50% --x");
		const kv = parseDesktopEntry(
			"[Desktop Entry]\nExec=a\\sb\\\\c\n[Other]\nExec=other\n",
		);
		expect(kv.get("Exec")).toBe("a b\\c");
	});
});

describe("directories", () => {
	test("follow XDG precedence, then the Flatpak exports", () => {
		const saved = { ...process.env };
		process.env.XDG_DATA_HOME = "/h";
		process.env.XDG_DATA_DIRS = "/a:/b/:";
		try {
			expect(applicationDirs({ extraDirs: ["/x"] })).toEqual([
				"/h/applications",
				"/a/applications",
				"/b/applications",
				"/h/flatpak/exports/share/applications",
				"/var/lib/flatpak/exports/share/applications",
				"/x",
			]);
		} finally {
			process.env = saved;
		}
	});

	test("a TryExec the sandbox cannot see keeps its entry", () => {
		const hidden = path.join(root, "not-bound/bin/game");
		const gone = path.join(root, "game-that-left");
		expect(tryExecFound(hidden, true)).toBe(true);
		expect(tryExecFound(hidden, false)).toBe(false);
		// The folder is visible and the binary is not in it: uninstalled.
		expect(tryExecFound(gone, true)).toBe(false);
	});

	test("an extra's ~/ is the home, as in its folder request", () => {
		expect(applicationDirs({ extraDirs: ["~/games"] })).toContain(
			path.join(os.homedir(), "games"),
		);
	});
});
