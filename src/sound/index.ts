// NOTE: `defaultSoundTheme` is deliberately NOT re-exported here — it is the
// only module referencing the (multi-MB) audio assets and must stay behind the
// `@unom/ui/sound/default-theme` subpath so component imports stay asset-free.
export { mergeTheme } from "./merge";
export {
	SoundProvider,
	type SoundProviderProps,
	useSound,
	useSoundController,
	useSoundSettings,
	useSoundTheme,
} from "./provider";
export { silentSoundTheme } from "./silent";
export {
	type AnySoundKey,
	type CoreSoundKey,
	type CustomSoundKey,
	type PartialSoundTheme,
	type PlayOptions,
	type PlayUrlOptions,
	type SoundController,
	type SoundCustomTokens,
	type SoundDef,
	type SoundTheme,
	WIN_SOUND_VOLUME,
} from "./types";
