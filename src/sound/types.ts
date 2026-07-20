export type SoundDef = {
	/** Absolute URL (or array for fallback formats). */
	src: string | string[];
	/** Optional sprite name within `src`. If omitted, plays the whole file. */
	sprite?: string;
	/** Sprite map declared once per asset; merged across SoundDefs that share `src`. */
	spriteMap?: Record<string, [number, number]>;
	/** 0..1, multiplied with the master volume. Defaults to 1. */
	volume?: number;
	/** Howler playbackRate. Defaults to 1. */
	rate?: number;
	/** Concurrent instances allowed. Defaults to 1. */
	pool?: number;
	/** Stop any in-flight instance before playing. Useful for hover sounds. */
	interrupt?: boolean;
};

export type CoreSoundKey =
	| "click"
	| "hover"
	| "toggle"
	| "focus"
	| "selectOpen"
	| "selectClose"
	| "lobbyCreated"
	| "gameStart"
	| "gameWon"
	| "roundSuccess"
	| "userJoined"
	| "userLeft"
	| "error"
	| "submit"
	| "vote";

/** Games augment this via `declare module "@unom/ui/sound"` to register custom token names. */
// biome-ignore lint/suspicious/noEmptyInterface: must stay an interface — consumers extend it via declaration merging.
export interface SoundCustomTokens {}
export type CustomSoundKey = Extract<keyof SoundCustomTokens, string>;

export type SoundTheme = {
	/** Sparse: missing keys are simply silent. `null` explicitly silences a token. */
	tokens: Partial<Record<CoreSoundKey, SoundDef | null>>;
	volume: number;
	muted: boolean;
	custom: Record<string, SoundDef | null>;
};

export type PartialSoundTheme = {
	tokens?: Partial<Record<CoreSoundKey, SoundDef | null>>;
	volume?: number;
	muted?: boolean;
	custom?: Record<string, SoundDef | null>;
};

export type PlayOptions = {
	volume?: number;
	rate?: number;
};

export type PlayUrlOptions = PlayOptions & {
	/** Stop any in-flight instance of this URL before playing. */
	stopOthers?: boolean;
};

export type AnySoundKey = CoreSoundKey | CustomSoundKey;

export type SoundController = {
	resolve: (key: AnySoundKey | (string & {})) => SoundDef | null;
	play: (key: AnySoundKey | (string & {}), opts?: PlayOptions) => void;
	playUrl: (url: string, opts?: PlayUrlOptions) => void;
	stop: (key: AnySoundKey | (string & {})) => void;
	stopAll: () => void;
	setVolume: (v: number) => void;
	setMuted: (m: boolean) => void;
	readonly volume: number;
	readonly muted: boolean;
};

/** Shared default volume for user-uploaded "win" sounds. */
export const WIN_SOUND_VOLUME = 0.4;
