import { type ClassValue, clsx } from "clsx";
import type { Ref, RefCallback } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export function getRandomInt(min: number, max: number) {
	const ceiledMin = Math.ceil(min);
	const flooredMax = Math.floor(max);

	return Math.floor(Math.random() * (flooredMax - ceiledMin) + ceiledMin);
}

/** One ref callback that feeds several refs: a component's own and the one it was handed. */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
	return (node) => {
		for (const ref of refs) {
			if (typeof ref === "function") ref(node);
			else if (ref) ref.current = node;
		}
	};
}
