"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { ResponsiveHoverConfig } from "./types";

export function useResponsiveHover<T extends HTMLElement = HTMLElement>(
	config: ResponsiveHoverConfig | undefined,
) {
	const ref = useRef<T | null>(null);
	const [scale, setScale] = useState<number>(config?.maxScale ?? 1.05);

	// Read the config out here rather than inside the effect: callers pass an object
	// literal, so depending on `config` itself would re-run on every render. These
	// primitives are the effect's real inputs and they compare by value.
	const enabled = config !== undefined;
	const {
		minScale = 1.01,
		maxScale = 1.05,
		referenceWidth = 80,
	} = config ?? {};

	useLayoutEffect(() => {
		const node = ref.current;
		if (!enabled || !node || typeof ResizeObserver === "undefined") return;
		const maxDelta = maxScale - 1;
		const minDelta = minScale - 1;

		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			const width = entry.contentRect.width || referenceWidth;
			const delta = (referenceWidth / width) * maxDelta;
			const clamped = Math.min(Math.max(delta, minDelta), maxDelta);
			setScale(1 + clamped);
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, [enabled, minScale, maxScale, referenceWidth]);

	return { ref, scale };
}
