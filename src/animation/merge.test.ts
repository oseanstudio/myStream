import { describe, expect, test } from "bun:test";
import { defaultAnimationTheme, defaultSheetAnimation } from "./defaults";
import { mergeTheme } from "./merge";
import type { AnimationTheme } from "./types";

describe("AnimationTheme.sheet", () => {
	// A theme written out by hand before the sheet token existed must still compile.
	const { sheet: _sheet, ...withoutSheet } = defaultAnimationTheme;
	const handBuilt: AnimationTheme = withoutSheet;

	test("is optional in a full theme", () => {
		expect(handBuilt.sheet).toBeUndefined();
	});

	test("a theme without it merges over the default", () => {
		expect(mergeTheme(defaultAnimationTheme, handBuilt).sheet).toBe(
			defaultSheetAnimation,
		);
		expect(mergeTheme(defaultAnimationTheme, {}).sheet).toBe(
			defaultSheetAnimation,
		);
	});

	test("a partial token replaces fields one by one", () => {
		const merged = mergeTheme(defaultAnimationTheme, {
			sheet: { transition: { duration: 1 } },
		});
		expect(merged.sheet?.transition).toEqual({ duration: 1 });
	});

	test("a base without it takes the override whole", () => {
		const merged = mergeTheme(handBuilt, {
			sheet: { transition: { duration: 1 } },
		});
		expect(merged.sheet).toEqual({ transition: { duration: 1 } });
	});
});
