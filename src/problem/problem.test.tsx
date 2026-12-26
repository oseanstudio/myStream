import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Problem } from "./index";

test("the title is the page's h1", () => {
	const html = renderToStaticMarkup(
		<Problem title="Not here" body="Nothing lives at this address">
			<a href="/">Home</a>
		</Problem>,
	);
	expect(html).toMatch(/<h1[^>]*>Not here<\/h1>/);
	expect(html).toContain('<a href="/">Home</a>');
});

test("without a way on the card ends after the text", () => {
	const html = renderToStaticMarkup(
		<Problem title="Not yours" body="Only its owner may change it">
			{null}
		</Problem>,
	);
	// The header closes, then the card: no empty body between them.
	expect(html).toMatch(/may change it<\/p><\/div><\/div>/);
});
