import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { fill } from "./index";

const render = (text: string, parts: Parameters<typeof fill>[1]) =>
	renderToStaticMarkup(fill(text, parts));

test("a token becomes its part, wherever the language puts it", () => {
	const parts = { link: <a href="/x">Terms</a>, name: "Ada" };
	expect(render("Read {link}, {name}", parts)).toBe(
		'Read <a href="/x">Terms</a>, Ada',
	);
	expect(render("{name}: {link} lesen", parts)).toBe(
		'Ada: <a href="/x">Terms</a> lesen',
	);
});

test("a token without a part stays, and text is escaped", () => {
	expect(render("{who} <b>", {})).toBe("{who} &lt;b&gt;");
});
