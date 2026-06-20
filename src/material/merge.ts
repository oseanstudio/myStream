import type { MaterialTheme, PartialMaterialTheme } from "./types";

function setMerged<K extends keyof MaterialTheme>(
	out: MaterialTheme,
	key: K,
	base: MaterialTheme,
	partial: Partial<MaterialTheme[K]>,
) {
	// Shallow per-token merge, matching the animation provider.
	out[key] = { ...base[key], ...partial };
}

export function mergeMaterialTheme(
	base: MaterialTheme,
	override: PartialMaterialTheme,
): MaterialTheme {
	const out = { ...base } as MaterialTheme;
	for (const key of Object.keys(override) as (keyof MaterialTheme)[]) {
		const partial = override[key];
		if (!partial) continue;
		setMerged(out, key, base, partial);
	}
	return out;
}
