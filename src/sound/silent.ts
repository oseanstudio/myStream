import type { SoundTheme } from "./types";

/**
 * The zero-asset theme. Used as the context default so that importing any
 * sound-aware component (e.g. Button) never drags audio assets into a
 * consumer's bundle. Mount a <SoundProvider> with a real theme (or
 * `loadTheme`) to opt into sound.
 */
export const silentSoundTheme: SoundTheme = {
	tokens: {},
	volume: 1,
	muted: false,
	custom: {},
};
