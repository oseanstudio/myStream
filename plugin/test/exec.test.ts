// Binary resolution: the PATH probe (all architecture variants, not just the first), the
// absolute-path rule the docs always claimed, and the promise that an unresolved binary surfaces
// as a readable IPC error instead of taking the plugin down.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Effect } from "effect";
import {
	KNOWN_BINARIES,
	makeExecBackend,
	resolveBinary,
} from "../src/ipc/exec.js";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "vh-exec-"));
afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const REAL_PATH = process.env.PATH;
beforeEach(() => {
	process.env.PATH = REAL_PATH;
});
afterAll(() => {
	process.env.PATH = REAL_PATH;
});

/** Drop an executable stub called `name` into a fresh dir and put that dir on PATH. */
const stubOnPath = (name: string): string => {
	const dir = fs.mkdtempSync(path.join(ROOT, "bin-"));
	const file = path.join(dir, name);
	fs.writeFileSync(file, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
	process.env.PATH = dir;
	return file;
};

describe("resolveBinary — PATH probe", () => {
	test("finds this platform's client", () => {
		// Off KNOWN_BINARIES, not a literal: the list differs on darwin, and a hardcoded
		// `vhclientx86_64` would make this suite pass only on Linux.
		const file = stubOnPath(KNOWN_BINARIES[0] as string);
		expect(resolveBinary()).toEqual({ kind: "resolved", binary: file });
	});

	test("finds a NON-FIRST architecture variant", () => {
		// The regression this exists for: KNOWN_BINARIES listed four names and only ever tried
		// index 0, so an ARM box with a working client was told to install the client it had.
		if (process.platform === "darwin") return; // one name only, nothing to skip past
		const file = stubOnPath("vhclientarm64");
		expect(resolveBinary()).toEqual({ kind: "resolved", binary: file });
	});

	test("no client anywhere reports what it looked for", () => {
		process.env.PATH = fs.mkdtempSync(path.join(ROOT, "empty-"));
		const res = resolveBinary();
		expect(res.kind).toBe("unresolved");
		if (res.kind !== "unresolved") throw new Error("unreachable");
		for (const name of KNOWN_BINARIES) expect(res.reason).toContain(name);
	});

	test("a non-executable file with the right name is not a client", () => {
		const dir = fs.mkdtempSync(path.join(ROOT, "noexec-"));
		fs.writeFileSync(path.join(dir, KNOWN_BINARIES[0] as string), "", {
			mode: 0o644,
		});
		process.env.PATH = dir;
		expect(resolveBinary().kind).toBe("unresolved");
	});
});

describe("resolveBinary — operator-supplied clientBinary", () => {
	test("an absolute path to a real executable is taken", () => {
		const file = stubOnPath("anything-at-all");
		expect(resolveBinary(file)).toEqual({ kind: "resolved", binary: file });
	});

	test("a RELATIVE path is refused, not executed", () => {
		// Documented in the README and in exec.ts from the start; never implemented until now.
		// A bare name resolves from the RUNNER's PATH, which the operator cannot see.
		const res = resolveBinary("vhclientarm64");
		expect(res.kind).toBe("unresolved");
		if (res.kind !== "unresolved") throw new Error("unreachable");
		expect(res.reason).toContain("absolute path");
	});

	test("an absolute path that isn't there says so, and names the path", () => {
		const missing = path.join(ROOT, "definitely-not-here");
		const res = resolveBinary(missing);
		expect(res.kind).toBe("unresolved");
		if (res.kind !== "unresolved") throw new Error("unreachable");
		expect(res.reason).toContain(missing);
	});

	test("an empty string means 'unset', not 'a binary called empty'", () => {
		stubOnPath(KNOWN_BINARIES[0] as string);
		expect(resolveBinary("").kind).toBe("resolved");
	});
});

describe("an unresolved binary is an IPC error, not a dead plugin", () => {
	test("send fails with the resolution's reason", async () => {
		const backend = makeExecBackend({
			kind: "unresolved",
			reason: "no VirtualHere client found on PATH",
		});
		const exit = await Effect.runPromiseExit(backend.send("LIST"));
		expect(exit._tag).toBe("Failure");
		// The reason has to reach the operator verbatim — it IS the remedy the ladder shows.
		expect(JSON.stringify(exit)).toContain(
			"no VirtualHere client found on PATH",
		);
	});

	test("the backend still identifies itself as the exec transport", () => {
		// Diagnostics reports the transport before it reports the failure; an unresolved binary
		// must not make the plugin claim it is talking a named pipe.
		expect(makeExecBackend({ kind: "unresolved", reason: "x" }).kind).toBe(
			"exec",
		);
	});
});
