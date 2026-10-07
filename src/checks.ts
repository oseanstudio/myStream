// The setup ladder, shared by `doctor` and the runner's startup log: same checks, same words.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export interface Check {
	/** `undefined`: the check itself couldn't run. Neither a pass nor a failure. */
	readonly ok: boolean | undefined;
	readonly label: string;
	readonly remedy: string;
}

/**
 * The SID Windows gives this plugin's AppContainer, `punktfunk.plugin.rtss`: SHA-256 of the name
 * in UTF-16, its first 28 bytes as seven little-endian sub-authorities.
 */
export const packageSid = (): string => {
	const hash = createHash("sha256")
		.update(Buffer.from("punktfunk.plugin.rtss", "utf16le"))
		.digest();
	const parts = Array.from({ length: 7 }, (_, i) => hash.readUInt32LE(i * 4));
	return `S-1-15-2-${parts.join("-")}`;
};

/**
 * Inside its AppContainer the plugin writes only where its runner's account (LocalService) and
 * its own package both may; the SID forms resolve on every Windows language.
 */
export const grantCommand = (dir: string): string =>
	`icacls "${dir}" /grant "*S-1-5-19:(OI)(CI)M" "*${packageSid()}:(OI)(CI)M"`;

/** A real write as THIS process: open the profile, or create beside it while it is not there yet. */
export const writable = (file: string): boolean => {
	const probe = fs.existsSync(file)
		? file
		: path.join(path.dirname(file), `.pf-rtss-${process.pid}`);
	try {
		fs.closeSync(fs.openSync(probe, probe === file ? "r+" : "w"));
		if (probe !== file) fs.unlinkSync(probe);
		return true;
	} catch {
		return false;
	}
};

/** Async on purpose: bun's spawnSync with a timeout can die at birth after an idle loop. */
const output = (file: string, args: string[], env?: NodeJS.ProcessEnv) =>
	new Promise<string | undefined>((resolve) =>
		execFile(
			file,
			args,
			{ timeout: 15_000, windowsHide: true, env },
			(e, out) => resolve(e ? undefined : out),
		),
	);

/** RTSS enforces the cap from inside the game; with RTSS closed a written limit does nothing. */
export const rtssRunning = async (): Promise<boolean | undefined> => {
	const out = await output("tasklist", [
		"/NH",
		"/FO",
		"CSV",
		"/FI",
		"IMAGENAME eq RTSS.exe",
	]);
	return out === undefined ? undefined : /"RTSS\.exe"/i.test(out);
};

// LocalService and the groups in its token. Allow ACEs only: a deny ACE is not weighed.
const RUNNER_SIDS = [
	"S-1-5-19",
	"S-1-5-6",
	"S-1-5-11",
	"S-1-5-32-545",
	"S-1-1-0",
];
const WRITERS = `$ErrorActionPreference = 'Stop'; (Get-Acl -LiteralPath $env:PF_RTSS_DIR).Access | ? { $_.AccessControlType -eq 'Allow' -and ([int64]$_.FileSystemRights -band 2) } | % { try { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch {} }`;

/**
 * Whether the plugin may write `dir`, read from its ACL: `doctor` runs as a person, not as the
 * runner. Its account or a group of it, and its own package, both need a write ACE.
 */
export const runnerMayWrite = async (
	dir: string,
): Promise<boolean | undefined> => {
	const out = await output(
		"powershell.exe",
		["-NoProfile", "-NonInteractive", "-Command", WRITERS],
		{ ...process.env, PF_RTSS_DIR: dir },
	);
	if (out === undefined) return undefined;
	const sids = new Set(out.split(/\r?\n/).map((s) => s.trim()));
	return RUNNER_SIDS.some((sid) => sids.has(sid)) && sids.has(packageSid());
};

/** Everything a cap needs that holds before any stream. RTSS running is checked per stream. */
export const setupChecks = (
	installDir: string,
	profile: string,
	template: string,
	mayWrite: boolean | undefined,
): Check[] => [
	{
		ok: process.platform === "win32",
		label: "Windows host",
		remedy: "RTSS is Windows-only; this plugin idles elsewhere",
	},
	{
		ok: fs.existsSync(path.join(installDir, "RTSS.exe")),
		label: `RTSS in ${installDir}`,
		remedy: "install RTSS, or set installDir in config.json",
	},
	{
		ok: fs.existsSync(profile) || fs.existsSync(template),
		label: "Global profile or its template present",
		remedy: "reinstall RTSS: ProfileTemplates\\Global is missing",
	},
	{
		ok: mayWrite,
		label: "Profiles folder writable by the plugin runner",
		remedy: `from an elevated PowerShell: ${grantCommand(path.dirname(profile))}`,
	},
];
