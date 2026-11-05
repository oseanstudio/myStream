import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import ease from "./easings";

const DURATION = 2;

it("returns correct ease quint out with 2 second duration", () => {
  const easing = ease.quint(DURATION).out;

  expect(easing).toEqual({
    ease: [0.23, 1, 0.32, 1],
    type: "tween",
    duration: DURATION,
  });
})


it("returns correct ease circ in with 2 second duration", () => {
  const easing = ease.circ(DURATION).in;

  expect(easing).toEqual({
    ease: [0.6, 0.04, 0.98, 0.335],
    type: "tween",
    duration: DURATION,
  });
});

it("matches every curve in static/easings.css", () => {
	const css = readFileSync(
		fileURLToPath(new URL("../../static/easings.css", import.meta.url)),
		"utf8",
	);
	const tokens = [
		...css.matchAll(/--ease-(in-out|in|out)-(\w+): cubic-bezier\(([^)]+)\)/g),
	];
	const variant = { in: "in", out: "out", "in-out": "inOut" } as const;

	expect(tokens).toHaveLength(21);
	for (const [, kind, name, points] of tokens) {
		const curve = ease[name as keyof typeof ease](1)[
			variant[kind as keyof typeof variant]
		];
		expect({ token: `${kind}-${name}`, ease: curve.ease }).toEqual({
			token: `${kind}-${name}`,
			ease: points?.split(",").map(Number),
		});
	}
});
