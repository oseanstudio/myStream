import { describe, expect, test } from "bun:test";
import { MenuCheck, MenuChoice } from "./index";

// A menu renders in a portal, which the server leaves out, so these read the element tree.
const tree = (props: Partial<Parameters<typeof MenuChoice>[0]> = {}) =>
	JSON.stringify(
		MenuChoice({
			label: "Theme",
			value: "dark",
			options: [
				{ value: "light", label: "Light" },
				{ value: "dark", label: "Dark mode" },
			],
			onChange: () => {},
			...props,
		}),
	);

describe("MenuChoice", () => {
	test("ticks at the start and names the value on its entry", () => {
		expect(tree()).toContain("ps-8");
		expect(tree()).toContain("start-2");
		expect(tree().split("Dark mode")).toHaveLength(3);
	});

	test("ticks at the end and leaves the value to the submenu", () => {
		const html = tree({ tick: "end", showValue: false });
		expect(html).toContain("pe-8");
		expect(html).toContain("end-2");
		expect(html).not.toContain("ps-8");
		expect(html.split("Dark mode")).toHaveLength(2);
	});
});

test("no part of a menu is tied to left or right", () => {
	const check = MenuCheck({
		checked: true,
		onChange: () => {},
		children: "Paid",
	});
	const all = tree() + tree({ tick: "end" }) + JSON.stringify(check);
	expect(all).not.toMatch(/[ "](m[lr]|p[lr]|left|right)-/);
});
