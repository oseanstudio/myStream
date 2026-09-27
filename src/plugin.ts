// The Waydroid library source: the Android apps installed in Waydroid, in the host's library.
// Waydroid writes a `waydroid.<package>.desktop` entry per launchable app; a title names that
// entry, and the host runs its `Exec` line (`waydroid app launch <package>`) itself.
//
// Linux only: `detect` is false and `scan` is `[]` anywhere else.
import * as os from "node:os";
import * as path from "node:path";
import {
	defineLibraryPlugin,
	fileUrl,
	isDir,
	isFile,
	listDir,
	readTextCapped,
} from "@punktfunk/plugin-kit/library";
import type { ProviderEntry } from "@punktfunk/plugin-kit/wire";
import { Effect, Schema } from "effect";

/** Nothing to configure: Waydroid's own entries are the only source. */
const WaydroidConfig = Schema.Struct({});

export const applicationsDir = (): string =>
	path.join(
		process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"),
		"applications",
	);

/** Android's own apps, which every Waydroid image ships: settings, files, contacts, the store. */
const SYSTEM_PACKAGE =
	/^(?:com\.android\.|com\.google\.android\.|org\.lineageos\.)/;

/** The host's desktop-id charset; the package name sits between `waydroid.` and `.desktop`. */
const ENTRY_ID = /^waydroid\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)\.desktop$/;

/** The `[Desktop Entry]` group's plain keys. Localized keys (`Name[de]`) are dropped. */
export const desktopKeys = (text: string): Map<string, string> => {
	const out = new Map<string, string>();
	let inGroup = false;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line.startsWith("[")) {
			inGroup = line === "[Desktop Entry]";
			continue;
		}
		const eq = line.indexOf("=");
		if (!inGroup || eq < 0) continue;
		const key = line.slice(0, eq).trim();
		if (/^[A-Za-z0-9-]+$/.test(key) && !out.has(key)) {
			out.set(key, line.slice(eq + 1).trim());
		}
	}
	return out;
};

/** One entry as a title, or `undefined` for a system app, a hidden entry or anything else. */
export const toEntry = (
	id: string,
	text: string,
): ProviderEntry | undefined => {
	const pkg = ENTRY_ID.exec(id)?.[1];
	if (!pkg || SYSTEM_PACKAGE.test(pkg)) return undefined;
	const kv = desktopKeys(text);
	const name = kv.get("Name");
	if (!name || kv.get("Type") !== "Application") return undefined;
	// The host refuses a hidden entry at launch; a tile for one would never start.
	if (kv.get("NoDisplay") === "true" || kv.get("Hidden") === "true") {
		return undefined;
	}
	if (!/^waydroid\s+app\s+launch\s/.test(kv.get("Exec") ?? "")) {
		return undefined;
	}
	const icon = kv.get("Icon");
	const art =
		icon && path.isAbsolute(icon) && /\.png$/i.test(icon) && isFile(icon)
			? { header: fileUrl(icon) }
			: undefined;
	return {
		external_id: pkg,
		title: name,
		launch: { kind: "desktop_id", value: id },
		...(art ? { art } : {}),
		platform: "Android",
	};
};

export const scanDir = (dir: string): ProviderEntry[] =>
	listDir(dir)
		.filter((n) => ENTRY_ID.test(n))
		.sort()
		.flatMap(
			(id) => toEntry(id, readTextCapped(path.join(dir, id)) ?? "") ?? [],
		);

const linux = process.platform === "linux";

export const plugin = defineLibraryPlugin({
	name: "waydroid",
	title: "Waydroid",
	configSchema: WaydroidConfig,

	detect: () =>
		Effect.sync(
			() =>
				linux &&
				listDir(applicationsDir()).some((n) => n.startsWith("waydroid.")),
		),

	scan: () => Effect.sync(() => (linux ? scanDir(applicationsDir()) : [])),

	// Waydroid rewrites these entries as apps are installed and removed.
	watchDirs: () => [applicationsDir()].filter(isDir),
});
