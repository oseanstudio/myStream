import type { SoundDef, SoundTheme } from "./types";

const buttonsSrc = new URL(
	"../assets/sounds/762132__ienba__ui-buttons.wav",
	import.meta.url,
).href;
const uiSetSrc = new URL(
	"../assets/sounds/842498__newlocknew__uimvmt_game-user-interface-sound-set.mp3",
	import.meta.url,
).href;

const buttonsSpriteMap = {
	click1: [0, 1000],
	click2: [2750, 1000],
	click3: [5200, 1000],
	click4: [7700, 1000],
} satisfies Record<string, [number, number]>;

const uiSetSpriteMap = {
	smooth1: [0, 1200],
	smooth2: [7800, 1400],
	lobbyCreated: [53800, 3500],
	gameStart: [62000, 4000],
} satisfies Record<string, [number, number]>;

const fromButtons = (
	sprite: keyof typeof buttonsSpriteMap,
	extra?: Partial<SoundDef>,
): SoundDef => ({
	src: buttonsSrc,
	sprite,
	spriteMap: buttonsSpriteMap,
	...extra,
});

const fromUiSet = (
	sprite: keyof typeof uiSetSpriteMap,
	extra?: Partial<SoundDef>,
): SoundDef => ({
	src: uiSetSrc,
	sprite,
	spriteMap: uiSetSpriteMap,
	...extra,
});

export const defaultSoundTheme: SoundTheme = {
	volume: 1,
	muted: false,
	custom: {},
	tokens: {
		click: fromButtons("click1", { pool: 4, interrupt: true }),
		hover: fromButtons("click2", { pool: 4, interrupt: true, volume: 0.6 }),
		toggle: fromButtons("click2", { pool: 2 }),
		focus: fromButtons("click2", { pool: 1, volume: 0.5 }),
		selectOpen: fromButtons("click3"),
		selectClose: fromButtons("click4"),
		lobbyCreated: fromUiSet("lobbyCreated"),
		gameStart: fromUiSet("gameStart"),
		gameWon: fromUiSet("gameStart"),
		roundSuccess: fromUiSet("smooth1"),
		userJoined: fromUiSet("smooth1", { volume: 0.7 }),
		userLeft: fromUiSet("smooth2", { volume: 0.7 }),
		error: fromButtons("click4", { volume: 0.8 }),
		submit: fromButtons("click3"),
		vote: fromButtons("click2"),
	},
};
