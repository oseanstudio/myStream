// The Lutris-specific half. Everything else this plugin does (claiming the store, reconciling,
// serving __config, the CLI verbs) is the kit's and is tested there; the real end-to-end proof is
// `punktfunk-plugin-lutris parity --compare`, run on a box with Lutris actually installed.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { artFile } from "../src/plugin.js";

describe("cover-art lookup", () => {
	test("refuses a slug that could escape the art roots", () => {
		// The slug comes verbatim out of Lutris's own database, and is interpolated into a path whose
		// bytes the host's art proxy will then serve to any paired client. An escape here is an
		// arbitrary-file-read primitive, not a cosmetic bug — so this guard is the point of the
		// function, and it is checked before anything touches the filesystem.
		for (const bad of [
			"",
			"../../../../etc/passwd",
			"..",
			"a/../../b",
			"foo/bar",
			"foo\\bar",
			"foo\0bar",
		]) {
			expect(artFile("coverart", bad)).toBeUndefined();
		}
	});

	test("finds a real cover under a Lutris root, and nothing for an unknown slug", () => {
		// `artFile` searches under $HOME, so plant the fixture in the real one and clean it up. The
		// slug is namespaced with the pid so a parallel run can't collide.
		const home = os.homedir();
		const slug = `pf-test-${process.pid}`;
		const dir = path.join(home, ".local/share/lutris/coverart");
		const file = path.join(dir, `${slug}.jpg`);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(file, "not-really-a-jpeg");
		try {
			expect(artFile("coverart", slug)).toBe(file);
			// Right slug, wrong kind — Lutris keeps banners in their own directory.
			expect(artFile("banners", slug)).toBeUndefined();
			expect(artFile("coverart", `${slug}-nope`)).toBeUndefined();
		} finally {
			fs.rmSync(file, { force: true });
		}
	});

	test("an empty file is not a cover", () => {
		// `isFile` requires a non-empty regular file: Lutris leaves zero-byte placeholders behind when
		// an art download fails, and proxying one would render as a broken image rather than the
		// title card the client falls back to.
		const home = os.homedir();
		const slug = `pf-empty-${process.pid}`;
		const dir = path.join(home, ".local/share/lutris/coverart");
		const file = path.join(dir, `${slug}.jpg`);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(file, "");
		try {
			expect(artFile("coverart", slug)).toBeUndefined();
		} finally {
			fs.rmSync(file, { force: true });
		}
	});
});
