// Generate this package's `punktfunk` manifest from the emulator registry.
//
// The host runs only what a package declares: one `exec` template per emulator, with the argv
// shape the registry already carries. Generating it keeps the registry the single source of that
// shape — a hand-written manifest would drift the first time an emulator's flags changed.
//
//   bun run tools/gen-manifest.ts          # rewrite package.json's `punktfunk` block
//   bun run tools/gen-manifest.ts --check  # fail if it is out of date (CI)

import {
	EMULATORS,
	FLATPAK_APP_DIRS,
	isCommand,
	pathTemplate,
} from "../plugin/src/domain/emulators.js";

type Params = Record<string, "path" | "name" | "id" | "digits" | "args">;
interface Template {
	exe: string;
	args: string[];
	params: Params;
	cwd?: string;
}

/** The ROM libraries and emulator locations a plugin cannot know are granted per host. */
const READS = [
	"~/.config/retroarch",
	"~/.var/app/org.libretro.RetroArch",
	"~/.local/share/rom-manager",
	...FLATPAK_APP_DIRS,
];

/** `{exe} -f -L {core} {rom}` → the argv after the program, with `{extra}` for operator flags. */
const argsOf = (template: string): string[] => {
	const [, ...rest] = template.trim().split(/\s+/);
	return [...rest, "{extra}"];
};

const paramsOf = (args: string[], withExe: boolean): Params => {
	const params: Params = {};
	if (withExe) params.exe = "path";
	// A core is either an absolute path we resolved or the bare name RetroArch looks up itself.
	if (args.some((a) => a.includes("{core}"))) params.core = "name";
	if (args.some((a) => a.includes("{rom}"))) params.rom = "path";
	params.extra = "args";
	return params;
};

export const manifest = (): {
	schema: number;
	id: string;
	reads: string[];
	network: boolean;
	exec: Record<string, Template>;
} => {
	const exec: Record<string, Template> = {};
	for (const e of EMULATORS) {
		const args = argsOf(e.template);
		// The detected program, confined to the directories this plugin may reach.
		exec[e.id] = { exe: "{exe}", args, params: paramsOf(args, true) };
		// …or a program on PATH, named here rather than passed.
		for (const cmd of e.detect.linux.filter(isCommand)) {
			exec[pathTemplate(e.id, cmd)] = {
				exe: cmd,
				args,
				params: paramsOf(args, false),
			};
		}
		// …or the Flatpak the registry names, where the app id is fixed here rather than passed.
		const flatpak = e.detect.linux
			.concat(e.detect.windows ?? [])
			.find((c) => c.startsWith("flatpak:"))
			?.slice("flatpak:".length);
		if (flatpak) {
			exec[`${e.id}-flatpak`] = {
				exe: "flatpak",
				args: ["run", flatpak, ...args],
				params: paramsOf(args, false),
			};
		}
	}
	// An emulator the operator defined themselves: their own program, from a directory they
	// granted, with their own arguments.
	exec.custom = {
		exe: "{exe}",
		args: ["{args}"],
		params: { exe: "path", args: "args" },
	};
	return { schema: 1, id: "rom-manager", reads: READS, network: true, exec };
};

if (import.meta.main) {
	const file = new URL("../plugin/package.json", import.meta.url);
	const pkg = await Bun.file(file).json();
	const next = { ...pkg, punktfunk: manifest() };
	const text = `${JSON.stringify(next, null, "\t")}\n`;
	if (process.argv.includes("--check")) {
		const current = await Bun.file(file).text();
		if (current !== text) {
			console.error(
				"package.json's punktfunk block is out of date — run: bun run tools/gen-manifest.ts",
			);
			process.exit(1);
		}
		console.log("manifest up to date");
	} else {
		await Bun.write(file, text);
		console.log(
			`wrote ${Object.keys(next.punktfunk.exec).length} exec templates`,
		);
	}
}
