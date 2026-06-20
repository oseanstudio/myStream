import type { AnimationTheme, PartialAnimationTheme } from "./types";

function setMerged<K extends keyof AnimationTheme>(
	out: AnimationTheme,
	key: K,
	base: AnimationTheme,
	partial: Partial<AnimationTheme[K]>,
) {
	// Shallow per-token merge: token fields replace wholesale.
	// Deep-merging variants/transitions would create surprising hybrids.
	out[key] = { ...base[key], ...partial };
}

export function mergeTheme(
	base: AnimationTheme,
	override: PartialAnimationTheme,
): AnimationTheme {
	const out = { ...base } as AnimationTheme;
	for (const key of Object.keys(override) as (keyof AnimationTheme)[]) {
		const partial = override[key];
		if (!partial) continue;
		setMerged(out, key, base, partial);
	}
	return out;
}
