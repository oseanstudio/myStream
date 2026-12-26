import { describe, expect, test } from "bun:test";
// @ts-expect-error: react-dom has no types in this repo, and one render needs none.
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "./avatar";

describe("Avatar", () => {
	test("asks for the picture without a referrer", () => {
		const html = renderToStaticMarkup(
			<Avatar name="Ada Lovelace" src="https://example.com/ada.png" />,
		);
		expect(html).toContain('referrerPolicy="no-referrer"');
	});

	test("`md` is 32 px, and a class still wins over the size", () => {
		const html = (className?: string) =>
			renderToStaticMarkup(
				<Avatar name="Ada Lovelace" size="md" className={className} />,
			);
		expect(html()).toContain("size-8");
		expect(html("size-16")).not.toContain("size-8");
	});
});
