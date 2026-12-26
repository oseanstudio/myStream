import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Select, SelectTrigger, SelectValue } from "./index";

const trigger = (props: Parameters<typeof SelectTrigger>[0]) =>
	renderToStaticMarkup(
		<Select>
			<SelectTrigger {...props}>
				<SelectValue />
			</SelectTrigger>
		</Select>,
	);

test("a trigger fills its row unless told otherwise", () => {
	expect(trigger({})).toContain("w-full");
	expect(trigger({ block: false })).not.toContain("w-full");
});

test("a width of the caller's own wins", () => {
	const html = trigger({ className: "w-64 max-w-full" });
	expect(html).toContain("w-64 max-w-full");
	expect(html).not.toMatch(/[ "]w-full/);
});
