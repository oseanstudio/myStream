import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppFrame } from "./index";

test("the footer is a landmark after the page, and only when there is one", () => {
	const frame = (footer?: string) =>
		renderToStaticMarkup(
			<AppFrame header="Brand" footer={footer}>
				Page
			</AppFrame>,
		);
	expect(frame("Imprint")).toMatch(/<\/main><footer[^>]*>Imprint<\/footer>$/);
	expect(frame()).not.toContain("<footer");
});
