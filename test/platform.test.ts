// Lutris records the system a title runs on. Native and Wine titles read as "PC" like every other
// store's, so only an emulated system shows a platform badge.
import { describe, expect, test } from "bun:test";
import { platformOf } from "../src/plugin.js";

describe("the platform", () => {
	test("native and Wine titles are PC", () => {
		expect(platformOf("Linux")).toBe("PC");
		expect(platformOf("Windows")).toBe("PC");
		expect(platformOf(null)).toBe("PC");
		expect(platformOf("  ")).toBe("PC");
	});

	test("an emulated system keeps its name", () => {
		expect(platformOf("Nintendo SNES")).toBe("Nintendo SNES");
		expect(platformOf("Sony PlayStation 2")).toBe("Sony PlayStation 2");
	});
});
