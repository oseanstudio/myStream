// The setup ladder the runner logs at startup and `doctor` prints.
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { packageSid, setupChecks } from "../src/checks.js";
import { globalProfile, globalTemplate } from "../src/limiter.js";

test("names a missing RTSS and an unwritable Profiles folder, with the grant to paste", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-rtss-"));
	const failed = (mayWrite: boolean) =>
		setupChecks(dir, globalProfile(dir), globalTemplate(dir), mayWrite)
			.slice(1) // the Windows-host row depends on the machine running the test
			.filter(({ ok }) => ok === false);

	expect(failed(true).map(({ label }) => label)).toEqual([
		`RTSS in ${dir}`,
		"Global profile or its template present",
	]);

	fs.writeFileSync(path.join(dir, "RTSS.exe"), "");
	fs.mkdirSync(path.dirname(globalTemplate(dir)), { recursive: true });
	fs.writeFileSync(globalTemplate(dir), "[Framerate]\r\nLimit=0\r\n");
	expect(failed(true)).toEqual([]);

	// The runner's account and this plugin's AppContainer package: inside it, a write needs both.
	const [write] = failed(false);
	expect(write?.remedy).toBe(
		`from an elevated PowerShell: icacls "${path.join(dir, "Profiles")}" /grant "*S-1-5-19:(OI)(CI)M" "*${packageSid()}:(OI)(CI)M"`,
	);
});

test("the package SID is the one Windows derives for punktfunk.plugin.rtss", () => {
	expect(packageSid()).toBe(
		"S-1-15-2-1251237843-3372458582-2949526732-893382375-1396029850-1946794802-2851191480",
	);
});
