import { expect, test } from "bun:test";
import { motion } from "motion/react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageHeader } from "./index";

// What `Section` does for a page: it drives `from` to `enter`, so the server sends `from`.
const page = (props: Partial<ComponentProps<typeof PageHeader>>) =>
	renderToStaticMarkup(
		<motion.div initial="from" animate="enter">
			<PageHeader title="Ideas" {...props} />
		</motion.div>,
	);

test("the title waits for the entrance unless it is off", () => {
	expect(page({})).toContain("opacity:0");
	expect(page({ entrance: false })).not.toContain("opacity:0");
});

test("a title still loading keeps its line", () => {
	expect(page({ title: undefined })).toMatch(/<h1 class="min-h-8 /);
});
