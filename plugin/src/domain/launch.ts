// Resolve a candidate ROM + its effective emulator choice into a launch PLAN: the name of an
// `exec` template in this package's manifest, plus a value for each of its placeholders.
//
// No command line is built here any more. The manifest (generated from the emulator registry by
// `tools/gen-manifest.ts`) names the program and the argv shape; the host checks every value and
// assembles the argv itself, so a ROM filename is one argument and can never become syntax — which
// is also why an unquotable Windows filename is no longer a refusal.

import {
	type DetectedEmulator,
	type EmulatorDef,
	emulatorById,
	flatpakTemplate,
	pathTemplate,
} from "./emulators.js";
import type { Platform } from "./platforms.js";
import type { Os } from "./quote.js";
import type { RomCandidate } from "./scanner.js";

/** The effective emulator choice for a title after layering platform default → override → per-game. */
export interface EffectiveLaunch {
	emulator: string;
	core?: string;
	extraArgs?: string;
}

/** One `{param}` value for the host's `exec` template. */
export interface LaunchArg {
	readonly name: string;
	readonly value: string;
}

/** What the host needs: which template, and what to put in it. */
export interface LaunchPlan {
	readonly template: string;
	readonly args: ReadonlyArray<LaunchArg>;
}

export type LaunchResolution =
	| { ok: true; plan: LaunchPlan; warnings: string[] }
	| { ok: false; reason: string };

const coreFileSuffix = (os: Os): string => (os === "windows" ? ".dll" : ".so");
const joinPath = (os: Os, dir: string, name: string): string =>
	os === "windows" ? `${dir}\\${name}` : `${dir}/${name}`;

/** Does a template reference a placeholder? */
const usesPlaceholder = (template: string, name: string): boolean =>
	template.includes(`{${name}}`);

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
 * Resolve one candidate to a launch plan. `detected` is the live emulator detection map; `defs` is
 * the emulator registry (built-ins + operator `custom-*` templates) for detectionless custom
 * emulators, which go through the manifest's generic `custom` template.
 */
export const resolveLaunch = (params: {
	platform: Platform;
	candidate: RomCandidate;
	launch: EffectiveLaunch;
	detected: Map<string, DetectedEmulator>;
	defs: Map<string, EmulatorDef>;
	os: Os;
}): LaunchResolution => {
	const { candidate, launch, detected, defs, os } = params;
	const warnings: string[] = [];

	const det = detected.get(launch.emulator);
	const def = defs.get(launch.emulator);
	if (!det && !def) {
		return { ok: false, reason: `unknown emulator "${launch.emulator}"` };
	}

	const template = det?.template ?? def?.template;
	if (!template)
		return {
			ok: false,
			reason: `emulator "${launch.emulator}" has no launch template`,
		};
	const supportsArchives =
		det?.supportsArchives ?? def?.supportsArchives ?? false;

	// Archive gating (design §5): a `.zip`/`.7z` is only launchable if the emulator can read it.
	if (candidate.isArchive && !supportsArchives) {
		return {
			ok: false,
			reason: `${candidate.ext} archive but ${launch.emulator} does not support archives`,
		};
	}

	const extra = splitExtraArgs(launch.extraArgs);

	// A detectionless custom emulator is the operator's own program with their own arguments: the
	// manifest's `custom` template, whose exe must sit in a directory they granted the plugin.
	if (!det) {
		const [exe, ...rest] = template.trim().split(/\s+/);
		if (!exe || exe.startsWith("{")) {
			return {
				ok: false,
				reason: `emulator "${launch.emulator}" not detected`,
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
		for (const value of extra) args.push({ name: "args", value });
		return { ok: true, plan: { template: "custom", args }, warnings };
	}

	// A detected emulator: the Flatpak the registry names, a registry command found on PATH (both
	// baked into their own template), or the program we found on this box.
	const flatpak = det.via === "flatpak";
	const cmd =
		os === "linux" && det.via === "path"
			? det.exePath?.split("/").pop()
			: undefined;
	const named =
		cmd !== undefined &&
		(emulatorById(launch.emulator)?.detect.linux.includes(cmd) ?? false);
	const args: LaunchArg[] = [];
	if (!flatpak && !named) {
		if (!det.exePath) {
			return {
				ok: false,
				reason: `emulator "${launch.emulator}" not detected`,
			};
		}
		args.push({ name: "exe", value: det.exePath });
	}

	if (usesPlaceholder(template, "core")) {
		const coreName = launch.core;
		if (!coreName) {
			return {
				ok: false,
				reason: `no core configured for ${params.platform.id}`,
			};
		}
		// The full core path when we know the cores dir; otherwise the bare name, which RetroArch
		// resolves from its own config.
		let core = coreName;
		if (det.coresDir) {
			core = joinPath(
				os,
				det.coresDir,
				`${coreName}_libretro${coreFileSuffix(os)}`,
			);
			if (det.cores && !det.cores.includes(coreName)) {
				warnings.push(
					`core "${coreName}" not found in ${det.coresDir} (install it in RetroArch)`,
				);
			}
		} else {
			warnings.push(
				`RetroArch cores dir unknown — passing core name "${coreName}" directly`,
			);
		}
		args.push({ name: "core", value: core });
	}

	if (usesPlaceholder(template, "rom")) {
		args.push({ name: "rom", value: candidate.absPath });
	}
	for (const value of extra) args.push({ name: "extra", value });

	return {
		ok: true,
		plan: {
			template: flatpak
				? flatpakTemplate(
						emulatorById(launch.emulator) ?? {
							id: launch.emulator,
							detect: { linux: [], windows: [] },
						},
						det.appId,
					)
				: named && cmd
					? pathTemplate(launch.emulator, cmd)
					: launch.emulator,
			args,
		},
		warnings,
	};
};
