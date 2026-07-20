import type { MaterialTheme } from "./types";

/**
 * Everything OFF by default. With no <MaterialProvider> mounted (every game that
 * hasn't opted in), components read this and render exactly as before — so the
 * material is a zero-regression, opt-in feature. A game enables the components
 * it wants by passing a partial theme to <MaterialProvider>.
 */
export const defaultMaterialTheme: MaterialTheme = {
	button: {},
	card: {},
	dialog: {},
	tabs: {},
	select: {},
	input: {},
	checkbox: {},
	switch: {},
	toast: {},
};
