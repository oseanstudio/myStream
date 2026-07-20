/** Which visual treatment a surface gets. */
export type MaterialPreset = "solid" | "neutral" | "none";

export type MaterialToken = {
	/** Master switch for this component. Default off → no material, no regression. */
	enabled?: boolean;
	/**
	 * Follow the pointer with the specular hot-spot. Components additionally gate
	 * this on `isWebkit()` for large surfaces (cards) where the live-blur repaint
	 * bug is visible. Default true when enabled.
	 */
	trackPointer?: boolean;
	/** Force a single preset regardless of the component's variant. */
	preset?: MaterialPreset;
	/** Per-variant preset overrides, keyed by the component's variant name. */
	variants?: Record<string, MaterialPreset>;
};

/** Flat record keyed by component, mirroring AnimationTheme. */
export type MaterialTheme = {
	button: MaterialToken;
	card: MaterialToken;
	dialog: MaterialToken;
	tabs: MaterialToken;
	select: MaterialToken;
	input: MaterialToken;
	checkbox: MaterialToken;
	switch: MaterialToken;
	toast: MaterialToken;
};

export type PartialMaterialTheme = {
	[K in keyof MaterialTheme]?: Partial<MaterialTheme[K]>;
};
