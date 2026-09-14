// Library-mode covers: `library.yml` beside the bottles dir names a cover per program.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { libraryCovers } from "../src/plugin.js";

/** `<base>/bottles/<name>` plus `<base>/library.yml` holding `yaml`. */
const layout = (yaml: string) => {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), "pf-bottles-"));
	const root = path.join(base, "bottles");
	const bottle = path.join(root, "Games");
	fs.mkdirSync(path.join(bottle, "grids"), { recursive: true });
	fs.writeFileSync(path.join(bottle, "grids", "cover.png"), "x");
	fs.writeFileSync(path.join(base, "library.yml"), yaml);
	return { base, root, bottle };
};

describe("library covers", () => {
	test("a grid thumbnail resolves in the bottle's grids dir", () => {
		const { root, bottle } = layout(
			"a1:\n  id: prog-1\n  name: Game\n  thumbnail: grid:cover.png\n" +
				"  bottle:\n    name: Games\n    path: Games\n",
		);
		expect(libraryCovers(root)).toEqual(
			new Map([[`${bottle}/prog-1`, path.join(bottle, "grids", "cover.png")]]),
		);
	});

	test("a missing file, an escaping name or no library yields nothing", () => {
		const { root } = layout(
			"a1:\n  id: p\n  thumbnail: grid:gone.png\n  bottle:\n    path: Games\n" +
				"a2:\n  id: q\n  thumbnail: grid:../../x.png\n  bottle:\n    path: Games\n",
		);
		expect(libraryCovers(root).size).toBe(0);
		const bare = fs.mkdtempSync(path.join(os.tmpdir(), "pf-bottles-"));
		expect(libraryCovers(path.join(bare, "bottles")).size).toBe(0);
	});
});
