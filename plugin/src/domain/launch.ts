// A title's launch, as the host runs it. A catalog emulator is named, with the platform and the
// game: the host builds the command through hermir, gets the copy ready, and starts it. The
// operator's own emulator goes through the manifest's `custom` template instead. No command
// line is ever built here.

import type { EmulatorDef, Platform } from "@rom-manager/contract";
import type { DetectedEmulator } from "./emulators.js";
import type { RomCandidate } from "./scanner.js";

/** The effective emulator choice for a title after layering platform default → override → per-game. */
export interface EffectiveLaunch {
	emulator: string;
	core?: string;
	extraArgs?: string;
}

/** One value of the launch. */
export interface LaunchArg {
	readonly name: string;
	readonly value: string;
}

/** What the host runs: `emulator` (a catalog emulator) or `exec` (the `custom` template). */
export interface LaunchPlan {
	readonly kind: "emulator" | "exec";
	readonly value: string;
	readonly args: ReadonlyArray<LaunchArg>;
}

export type LaunchResolution =
	| { ok: true; plan: LaunchPlan; warnings: string[] }
	| { ok: false; reason: string };

/**
 * Split the operator's `extraArgs` into argv elements the way a shell would for the simple cases:
 * on whitespace, with a quoted run kept whole. Each element reaches the program as one argument.
 */
export const splitExtraArgs = (extra: string | undefined): string[] => {
	const out: string[] = [];
	const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
	let m: RegExpExecArray | null = re.exec(extra ?? "");
	while (m !== null) {
		const value = m[1] ?? m[2] ?? m[3];
		if (value !== undefined && value.length > 0) out.push(value);
		m = re.exec(extra ?? "");
	}
	return out;
};

/**
 * Resolve one candidate. `detected` is the host's copies; `archives` says which catalog
 * emulators open a game inside a `.zip`; `custom` the operator's own emulators.
 */
export const resolveLaunch = (params: {
	platform: Platform;
	candidate: RomCandidate;
	launch: EffectiveLaunch;
	detected: ReadonlyMap<string, DetectedEmulator>;
	archives: (emulator: string) => boolean;
	custom: ReadonlyMap<string, EmulatorDef>;
	catalog: (emulator: string) => boolean;
}): LaunchResolution => {
	const { platform, candidate, launch, detected, custom } = params;
	const own = custom.get(launch.emulator);
	if (own && !params.catalog(launch.emulator)) {
		if (candidate.isArchive && !own.supportsArchives) {
			return {
				ok: false,
				reason: `${candidate.ext} archive but ${own.name} does not open archives`,
			};
		}
		const [exe, ...rest] = own.template.trim().split(/\s+/);
		if (!exe || exe.startsWith("{")) {
			return {
				ok: false,
				reason: `${own.name}'s command doesn't start with its program`,
			};
		}
		const args: LaunchArg[] = [{ name: "exe", value: exe }];
		for (const token of rest) {
			const value = token
				.replace("{rom}", candidate.absPath)
				.replace("{core}", launch.core ?? "");
			if (value.includes("{")) {
				return {
					ok: false,
					reason: `template placeholder in "${token}" has no value`,
				};
			}
			args.push({ name: "args", value });
		}
		for (const value of splitExtraArgs(launch.extraArgs))
			args.push({ name: "args", value });
		return {
			ok: true,
			plan: { kind: "exec", value: "custom", args },
			warnings: [],
		};
	}
	if (!params.catalog(launch.emulator)) {
		return { ok: false, reason: `unknown emulator "${launch.emulator}"` };
	}
	const det = detected.get(launch.emulator);
	if (!det) {
		return { ok: false, reason: `no copy of ${launch.emulator} on this host` };
	}
	if (candidate.isArchive && !params.archives(launch.emulator)) {
		return {
			ok: false,
			reason: `${candidate.ext} archive but ${det.name} does not open archives`,
		};
	}
	const warnings: string[] = [];
	if (launch.core && det.cores && !det.cores.includes(launch.core)) {
		warnings.push(`core "${launch.core}" is not installed in RetroArch yet`);
	}
	// The host builds a catalog emulator's command and drops an entry that adds arguments to it.
	if (launch.extraArgs?.trim()) {
		warnings.push(
			`extra arguments left out: ${det.name} is started by the host, which takes none`,
		);
	}
	const args: LaunchArg[] = [
		{ name: "platform", value: platform.id },
		{ name: "file", value: candidate.absPath },
		...(launch.core ? [{ name: "core", value: launch.core }] : []),
	];
	return {
		ok: true,
		plan: { kind: "emulator", value: launch.emulator, args },
		warnings,
	};
};
