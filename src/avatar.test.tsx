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
});
