import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const css = readFileSync(
	fileURLToPath(new URL("../../static/theme.css", import.meta.url)),
	"utf8",
);
const SERIES = [1, 2, 3, 4, 5];

it("defines every chart colour for light, for dark and as a Tailwind colour", () => {
	for (const n of SERIES) {
		expect(css.match(new RegExp(`\\t--chart-${n}:`, "g"))).toHaveLength(2);
		expect(css).toContain(`--color-chart-${n}: var(--chart-${n});`);
	}
});

it("keeps the dark tokens and the dark variant off paper", () => {
	expect(css).not.toMatch(/@media \(prefers-color-scheme: dark\)/);
	expect(
		css.match(/@media screen and \(prefers-color-scheme: dark\)/g),
	).toHaveLength(2);
	expect(css).toMatch(/@custom-variant dark \{/);
});
