// Locating and reading the exporter's output — the half of the cross-process contract
// that runs on the host. Pure of Effect (plain sync fs) so it unit-tests against tmp dirs;
// the engine service wraps it.
//
// WHICH ACCOUNT can see the file is the whole problem. The managed runner is de-privileged
// (`NT AUTHORITY\LocalService`) and cannot read the interactive user's `%APPDATA%`, so the
// reliable source is the **ingest inbox** (`<config_dir>/ingest/playnite/`) that the
// exporter also drops the file into — checked FIRST, always. The `%APPDATA%` /
// `C:\Users\*` `ExtensionsData` scan still works for a same-user/SYSTEM runner or on Linux
// (Wine/portable), and an explicit `playniteDir` override joins the candidate list.
//
// The `ExtensionsData/<guid>/` folder name is NOT hardcoded: we glob
// `ExtensionsData/*/punktfunk-library.json` and take the newest, so the reader stays
// decoupled from the exporter's extension id.

import * as fs from "node:fs";
import * as path from "node:path";
import {
	type Config,
	EXPORT_FILE,
	LibraryExport,
	type Location,
} from "@playnite/contract";
import { pluginIngestDir } from "@punktfunk/plugin-kit";
import { Schema } from "effect";
import { PLUGIN_NAME } from "../const.js";

const exists = (p: string): boolean => {
	try {
		fs.accessSync(p);
		return true;
	} catch {
		return false;
	}
};

/** Candidate Playnite data directories, most-specific first (the config override is
 *  prepended by the caller). */
export const candidatePlayniteDirs = (): string[] => {
	const out: string[] = [];
	if (process.platform === "win32") {
		const appdata = process.env.APPDATA;
		if (appdata) out.push(path.join(appdata, "Playnite"));
		// SYSTEM/other-user runner: scan every local profile's roaming AppData.
		const usersRoot = path.join(process.env.SystemDrive ?? "C:", "\\", "Users");
		try {
			for (const user of fs.readdirSync(usersRoot)) {
				out.push(path.join(usersRoot, user, "AppData", "Roaming", "Playnite"));
			}
		} catch {
			// no C:\Users (or not Windows-like) — fine
		}
	} else {
		// Playnite is Windows-only, but a Wine/portable layout may set these — best effort.
		const home = process.env.HOME;
		if (home) out.push(path.join(home, ".local", "share", "Playnite"));
	}
	return [...new Set(out)];
};

/** Find the newest `punktfunk-library.json` under a Playnite dir's `ExtensionsData`. */
const findExportUnder = (
	dir: string,
): { file: string; mtime: number } | null => {
	const base = path.join(dir, "ExtensionsData");
	let best: { file: string; mtime: number } | null = null;
	let subdirs: string[];
	try {
		subdirs = fs.readdirSync(base);
	} catch {
		return null;
	}
	for (const sub of subdirs) {
		const file = path.join(base, sub, EXPORT_FILE);
		try {
			const st = fs.statSync(file);
			if (!best || st.mtimeMs > best.mtime) best = { file, mtime: st.mtimeMs };
		} catch {
			// no export in this extension's dir
		}
	}
	return best;
};

/**
 * Does this directory exist while refusing to be listed? Not the kit's `dirAccess`, which stats:
 * a stat of the directory itself succeeds under a mode that still blocks reading its contents, and
 * listing is what `findExportUnder` actually needs.
 */
const listDenied = (dir: string): boolean => {
	try {
		fs.readdirSync(dir);
		return false;
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		return code === "EACCES" || code === "EPERM";
	}
};

/** Resolve where the export lives. The ingest inbox always wins; then a Playnite data dir
 *  that actually holds an export; else the first candidate that at least exists, so the UI
 *  can distinguish "Playnite found, exporter not installed" from "Playnite not found". */
export const locateExport = (config: Config): Location => {
	const override = config.playniteDir?.trim();
	const playniteDirs = override
		? [override, ...candidatePlayniteDirs()]
		: candidatePlayniteDirs();
	const inbox = pluginIngestDir(PLUGIN_NAME);
	const candidates = [inbox, ...playniteDirs];

	const inboxFile = path.join(inbox, EXPORT_FILE);
	try {
		const st = fs.statSync(inboxFile);
		return {
			dir: inbox,
			candidates,
			file: inboxFile,
			mtime: st.mtimeMs,
			viaIngest: true,
			deniedDir: null,
		};
	} catch {
		// no ingest drop yet — fall back to scanning Playnite's own data dirs
	}

	for (const dir of playniteDirs) {
		const hit = findExportUnder(dir);
		if (hit) {
			return {
				dir,
				candidates,
				file: hit.file,
				mtime: hit.mtime,
				viaIngest: false,
				deniedDir: null,
			};
		}
	}
	// Nothing readable. A candidate we can SEE but not read means Playnite IS installed and this
	// account simply cannot reach it — report that rather than "not found", because the answer is
	// the exporter (it writes to the ingest inbox above), not a permission hunt in the profile.
	return {
		dir: playniteDirs.find(exists) ?? null,
		candidates,
		file: null,
		mtime: null,
		viaIngest: false,
		deniedDir: playniteDirs.find(listDenied) ?? null,
	};
};

/** A missing, corrupt, foreign, or too-new export. Carries a sentence fit for the UI. */
export class ExportError extends Error {}

const decodeExport = Schema.decodeUnknownSync(LibraryExport);

/**
 * Read + decode the export file. The schema-version guard lives in the contract Schema
 * (`schema` is checked `<= SCHEMA`), so a too-new file surfaces here as a decode failure —
 * one place, shared with the UI's type, no second hand-written check to drift.
 */
export const readExport = (file: string): LibraryExport => {
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (e) {
		throw new ExportError(`cannot read ${file}: ${e}`);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (e) {
		throw new ExportError(`${file} is not valid JSON: ${e}`);
	}
	try {
		return decodeExport(parsed);
	} catch (e) {
		throw new ExportError(
			`${file} is not a usable Punktfunk library export: ${e}`,
		);
	}
};
