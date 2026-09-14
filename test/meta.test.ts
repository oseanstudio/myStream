// The metadata a known product carries. product.db has none, so it comes from the plugin's table.
import { describe, expect, test } from "bun:test";
import { toEntry } from "../src/plugin.js";

const install = (productCode: string) => ({
	uid: productCode,
	productCode,
	installPath: "C:/Games/Title",
	installed: true,
	playable: true,
});

describe("known products", () => {
	test("carry developer, publisher and year", () => {
		const e = toEntry(install("zeus"));
		expect(e?.title).toBe("Call of Duty: Black Ops Cold War");
		expect(e?.publisher).toBe("Activision");
		expect(e?.developer).toBe("Treyarch, Raven Software");
		expect(e?.release_year).toBe(2020);
	});

	test("an unknown product carries none", () => {
		const e = toEntry(install("mystery"));
		expect(e?.publisher).toBeUndefined();
		expect(e?.release_year).toBeUndefined();
	});
});
