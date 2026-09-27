// Where an emulator reads a platform's firmware, and what a launch has to put there. RomM
// keeps firmware per platform (`/api/firmware`); a title's first launch places what its
// emulator's folder lacks, so a PS2 game on a fresh host boots without a hand-copied BIOS.
import * as fs from "node:fs";
import * as path from "node:path";
import type { DetectedEmulator } from "../emulators.js";
import { rootCandidates, type SaveEnv } from "./saves.js";

/**
 * Candidate firmware folders for `emulator` as it was detected, in preference order; a
 * missing one yields nothing. `undefined` when the emulator takes no loose firmware files
 * (RPCS3 installs a PUP itself; xemu needs paths in its config).
 */
export const firmwareDirs = (
	emulator: string,
	det: DetectedEmulator | undefined,
	env: SaveEnv,
): string[] | undefined => {
	const P = env.os === "windows" ? path.win32 : path.posix;
	const roots = (
		flatpak: string,
		native: string,
		portable: ReadonlyArray<string>,
		user: ReadonlyArray<string>,
	) => rootCandidates(det, env, { flatpak, native, portable, user });
	const h = env.home;
	const docs = env.documents ?? P.join(h, "Documents");
	const appData = env.appData ?? P.join(h, "AppData", "Roaming");
	switch (emulator) {
		case "pcsx2":
			return roots(
				P.join(h, ".var/app/net.pcsx2.PCSX2/config/PCSX2"),
				P.join(h, ".config/PCSX2"),
				[],
				[P.join(docs, "PCSX2")],
			).map((r) => P.join(r, "bios"));
		case "duckstation":
			return roots(
				P.join(h, ".var/app/org.duckstation.DuckStation/data/duckstation"),
				P.join(h, ".local/share/duckstation"),
				[],
				[P.join(docs, "DuckStation")],
			).map((r) => P.join(r, "bios"));
		case "retroarch":
			return roots(
				P.join(h, ".var/app/org.libretro.RetroArch/config/retroarch"),
				P.join(h, ".config/retroarch"),
				[],
				[P.join(appData, "RetroArch")],
			).map((r) => P.join(r, "system"));
		case "flycast":
			return roots(
				P.join(h, ".var/app/org.flycast.Flycast/config/flycast"),
				P.join(h, ".config/flycast"),
				[],
				[P.join(appData, "flycast")],
			).map((r) => P.join(r, "data"));
		default:
			return undefined;
	}
};

/** A firmware file as RomM lists it. */
export interface FirmwareFile {
	readonly id: number;
	readonly file_name: string;
	readonly file_size_bytes: number;
}

export interface FirmwareClient {
	firmware(platformId: number): Promise<FirmwareFile[]>;
	download(p: string, dest: string): Promise<void>;
}

export type FirmwareOutcome =
	| { readonly kind: "placed"; readonly dir: string; readonly files: string[] }
	| { readonly kind: "nothing"; readonly dir: string }
	/** The folder is there but the runner may not write into it: ask the host. */
	| { readonly kind: "needs_write"; readonly dir: string }
	/** No candidate folder exists yet: the emulator creates it on its first run. */
	| { readonly kind: "no_folder"; readonly dirs: string[] };

/** The first candidate that exists; `undefined` when none does. */
export const pickDir = (dirs: ReadonlyArray<string>): string | undefined =>
	dirs.find((d) => {
		try {
			return fs.statSync(d).isDirectory();
		} catch {
			return false;
		}
	});

const writable = (dir: string): boolean => {
	try {
		fs.accessSync(dir, fs.constants.W_OK);
		return true;
	} catch {
		return false;
	}
};

const present = (file: string, size: number): boolean => {
	try {
		const st = fs.statSync(file);
		return st.isFile() && (size <= 0 || st.size === size);
	} catch {
		return false;
	}
};

/** Files RomM lists that cannot be written safely stay on the server. */
const safeName = (name: string): boolean =>
	name !== "" &&
	!name.includes("/") &&
	!name.includes("\\") &&
	name !== ".." &&
	name !== ".";

/**
 * Put the platform's firmware into the emulator's folder, file by file, skipping what is
 * there at its full size. Never fails a launch: a folder that cannot be written is reported.
 */
export const ensureFirmware = async (
	client: FirmwareClient,
	platformId: number,
	dirs: ReadonlyArray<string>,
): Promise<FirmwareOutcome> => {
	const dir = pickDir(dirs);
	if (!dir) return { kind: "no_folder", dirs: [...dirs] };
	const files = await client.firmware(platformId);
	const missing = files.filter(
		(f) =>
			safeName(f.file_name) &&
			!present(path.join(dir, f.file_name), f.file_size_bytes),
	);
	if (missing.length === 0) return { kind: "nothing", dir };
	if (!writable(dir)) return { kind: "needs_write", dir };
	const placed: string[] = [];
	for (const f of missing) {
		await client.download(
			`/api/firmware/${f.id}/content/${encodeURIComponent(f.file_name)}`,
			path.join(dir, f.file_name),
		);
		placed.push(f.file_name);
	}
	return { kind: "placed", dir, files: placed };
};
