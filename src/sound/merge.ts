import type { PartialSoundTheme, SoundTheme } from "./types";

export function mergeTheme(
	base: SoundTheme,
	override: PartialSoundTheme,
): SoundTheme {
	// Both sides may be sparse — missing keys simply stay silent.
	const tokens = { ...(base.tokens ?? {}) };
	if (override.tokens) {
		for (const key of Object.keys(override.tokens) as (keyof typeof tokens)[]) {
			const next = override.tokens[key];
			// `undefined` inherits from parent; explicit `null` silences this token.
			if (next !== undefined) tokens[key] = next;
		}
	}
	return {
		tokens,
		volume: override.volume ?? base.volume,
		muted: override.muted ?? base.muted,
		custom: { ...(base.custom ?? {}), ...(override.custom ?? {}) },
	};
}
