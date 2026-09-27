import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { scanDir, toEntry } from "../src/plugin.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "waydroid-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** What Waydroid writes for a launchable app. */
const entry = (pkg: string, name: string, extra = "") => `[Desktop Entry]
Type=Application
Name=${name}
Name[de]=Lokalisiert
Exec=waydroid app launch ${pkg}
Icon=${tmp}/icons/${pkg}.png
Categories=X-WayDroid-App;
${extra}
[Desktop Action app_settings]
Name=App Settings
Exec=waydroid app intent android.settings.APPLICATION_DETAILS_SETTINGS package:${pkg}
`;

describe("entries", () => {
	test("an app becomes a title that names its entry", () => {
		fs.mkdirSync(path.join(tmp, "icons"), { recursive: true });
		fs.writeFileSync(path.join(tmp, "icons/com.mojang.minecraftpe.png"), "png");
		expect(
			toEntry(
				"waydroid.com.mojang.minecraftpe.desktop",
				entry("com.mojang.minecraftpe", "Minecraft"),
			),
		).toEqual({
			external_id: "com.mojang.minecraftpe",
			title: "Minecraft",
			launch: {
				kind: "desktop_id",
				value: "waydroid.com.mojang.minecraftpe.desktop",
			},
			art: { header: `file://${tmp}/icons/com.mojang.minecraftpe.png` },
			platform: "Android",
		});
	});

	test("Android's own apps, hidden entries and odd ids are left out", () => {
		expect(
			toEntry(
				"waydroid.com.android.settings.desktop",
				entry("com.android.settings", "Settings"),
			),
		).toBeUndefined();
		expect(
			toEntry(
				"waydroid.org.lineageos.jelly.desktop",
				entry("org.lineageos.jelly", "Browser"),
			),
		).toBeUndefined();
		expect(
			toEntry(
				"waydroid.com.game.desktop",
				entry("com.game", "Game", "NoDisplay=true"),
			),
		).toBeUndefined();
		expect(
			toEntry("waydroid.game.desktop", entry("game", "Game")),
		).toBeUndefined();
		expect(
			toEntry(
				"waydroid.com.game.desktop",
				entry("com.game", "Game").replace("waydroid app launch", "sh -c"),
			),
		).toBeUndefined();
	});

	test("a scan reads only Waydroid's entries", () => {
		const apps = path.join(tmp, "applications");
		fs.mkdirSync(apps, { recursive: true });
		fs.writeFileSync(
			path.join(apps, "waydroid.com.supercell.clashroyale.desktop"),
			entry("com.supercell.clashroyale", "Clash Royale"),
		);
		fs.writeFileSync(
			path.join(apps, "waydroid.com.android.contacts.desktop"),
			entry("com.android.contacts", "Contacts"),
		);
		fs.writeFileSync(path.join(apps, "firefox.desktop"), "[Desktop Entry]\n");
		expect(scanDir(apps).map((e) => e.title)).toEqual(["Clash Royale"]);
	});
});
