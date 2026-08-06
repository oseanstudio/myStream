// The GOG-specific half. Everything else this plugin does (claiming the store, reconciling, serving
// __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-gog parity --compare`, run on a Windows box with GOG actually installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { launcherEntries, playTask } from "../src/plugin.js";

/** A throwaway install dir holding a `goggame-<id>.info` with the given playTasks. */
const withManifest = (
	id: string,
	tasks: unknown,
	body?: (install: string) => void,
) => {
	const install = fs.mkdtempSync(path.join(os.tmpdir(), "pf-gog-"));
	try {
		fs.writeFileSync(
			path.join(install, `goggame-${id}.info`),
			JSON.stringify({ playTasks: tasks }),
		);
		body?.(install);
		return { install, task: playTask(install, id) };
	} finally {
		// The caller asserts on the returned value; the dir is cleaned by the OS temp sweep, and
		// removing it here would break the `isFile`-style checks a caller might still want.
	}
};

describe("play-task resolution", () => {
	test("prefers the primary FileTask, then the first FileTask", () => {
		const { install, task } = withManifest("1207658924", [
			{ type: "URLTask", path: "https://gog.com" },
			{ type: "FileTask", path: "secondary.exe" },
			{
				type: "FileTask",
				isPrimary: true,
				path: "game.exe",
				arguments: "-windowed",
				workingDir: "bin",
			},
		]);
		expect(task).toEqual({
			exe: path.join(install, "game.exe"),
			args: "-windowed",
			workdir: path.join(install, "bin"),
		});

		// No primary → the first FileTask wins, and a URLTask is never it.
		const second = withManifest("2", [
			{ type: "URLTask", path: "https://gog.com" },
			{ type: "FileTask", path: "only.exe" },
		]);
		expect(second.task?.exe).toBe(path.join(second.install, "only.exe"));
		expect(second.task?.args).toBe("");
		// No workingDir → the install root, not undefined.
		expect(second.task?.workdir).toBe(second.install);
	});

	test("refuses an exe path that escapes the install dir", () => {
		// The manifest is attacker-writable in the threat model this guard exists for: a drive
		// prefix, a root, or a `..` all let a naive join REPLACE or climb out of the base on
		// Windows, which would hand the host an arbitrary program to run
		// (security-review 2026-07-17). Refusing the ENTRY is the point — not falling back.
		for (const bad of [
			"..\\..\\Windows\\System32\\calc.exe",
			"../../evil.exe",
			"C:\\Windows\\System32\\calc.exe",
			"\\Windows\\System32\\calc.exe",
		]) {
			const { task } = withManifest("3", [
				{ type: "FileTask", isPrimary: true, path: bad },
			]);
			expect(task).toBeUndefined();
		}
	});

	test("a working dir that escapes falls back to the install root", () => {
		// Unlike the exe, the working dir is not the thing being executed — refusing the whole
		// title over it would cost more than it buys, so it degrades instead.
		const { install, task } = withManifest("4", [
			{
				type: "FileTask",
				isPrimary: true,
				path: "game.exe",
				workingDir: "..\\..\\elsewhere",
			},
		]);
		expect(task?.exe).toBe(path.join(install, "game.exe"));
		expect(task?.workdir).toBe(install);
	});

	test("no manifest, no playTasks, or no FileTask yields nothing", () => {
		const empty = fs.mkdtempSync(path.join(os.tmpdir(), "pf-gog-"));
		expect(playTask(empty, "nope")).toBeUndefined();
		expect(withManifest("5", []).task).toBeUndefined();
		expect(
			withManifest("6", [{ type: "URLTask", path: "https://gog.com" }]).task,
		).toBeUndefined();
	});
});

describe("the launcher tile", () => {
	test("is not published — the host has no verified way to open Galaxy", () => {
		// Emitting one would be refused with a 400 by `valid_launcher_ui`, which is the host
		// telling us exactly this. The config switch exists so turning it on is a one-liner once
		// that activation is verified.
		expect(launcherEntries({})).toEqual([]);
		expect(launcherEntries({ launcher: true })).toEqual([]);
	});
});
