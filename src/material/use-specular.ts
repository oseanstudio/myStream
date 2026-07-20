"use client";
import type { PointerEvent } from "react";
import { useMemo } from "react";

/**
 * True for WebKit engines — desktop Safari and every iOS browser. These have a
 * partial-repaint bug where moving content inside a `filter: blur()` layer only
 * re-rasterises the dirty rect under the cursor, so pointer-tracked specular
 * leaves trails. Chromium/Firefox are fine. `navigator.vendor` is
 * "Apple Computer, Inc." for Safari + all iOS browsers, "Google Inc." for Chrome.
 */
export function isWebkit(): boolean {
	return (
		typeof navigator !== "undefined" &&
		navigator.vendor === "Apple Computer, Inc."
	);
}

const noop = (_e: PointerEvent<HTMLElement>) => {};

/**
 * Pointer-tracked specular: updates `--mx` / `--my` on the hovered element so the
 * `.material-spot` highlight follows the cursor (smoothed by the `@property`
 * values in material.css). On leave it eases back to a top-centre rest.
 *
 * Pass `enabled = false` to get inert handlers (e.g. on WebKit, where tracking a
 * live-blur layer flickers — the highlight then stays put). Returns ready-to-
 * spread handlers that read `e.currentTarget`, so no ref is needed.
 */
export function useSpecular(enabled = true) {
	return useMemo(() => {
		if (!enabled) return { onPointerMove: noop, onPointerLeave: noop };
		return {
			onPointerMove: (e: PointerEvent<HTMLElement>) => {
				const el = e.currentTarget;
				const r = el.getBoundingClientRect();
				el.style.setProperty(
					"--mx",
					`${((e.clientX - r.left) / r.width) * 100}%`,
				);
				el.style.setProperty(
					"--my",
					`${((e.clientY - r.top) / r.height) * 100}%`,
				);
			},
			onPointerLeave: (e: PointerEvent<HTMLElement>) => {
				const el = e.currentTarget;
				el.style.setProperty("--mx", "50%");
				el.style.setProperty("--my", "30%");
			},
		};
	}, [enabled]);
}
