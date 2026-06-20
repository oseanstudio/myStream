import type { Howl as HowlType } from "howler";
import type { SoundDef } from "./types";

let howlerPromise: Promise<typeof import("howler")> | null = null;
const loadHowler = () => (howlerPromise ??= import("howler"));

function howlKey(def: SoundDef): string {
	const src = Array.isArray(def.src) ? def.src.join("|") : def.src;
	if (!def.spriteMap) return src;
	const fp = Object.entries(def.spriteMap)
		.map(([k, [a, b]]) => `${k}:${a},${b}`)
		.sort()
		.join(";");
	return `${src}#${fp}`;
}

const howlCache = new Map<string, Promise<HowlType>>();

export function getHowl(def: SoundDef): Promise<HowlType> {
	const key = howlKey(def);
	const cached = howlCache.get(key);
	if (cached) return cached;
	const created = loadHowler().then(
		({ Howl }) =>
			new Howl({
				src: typeof def.src === "string" ? [def.src] : def.src,
				sprite: def.spriteMap as
					| Record<string, [number, number]>
					| undefined,
				preload: true,
				pool: def.pool ?? 1,
			}),
	);
	howlCache.set(key, created);
	return created;
}

const URL_CACHE_MAX = 32;
const urlCache = new Map<string, Promise<HowlType>>();

export function getUrlHowl(url: string): Promise<HowlType> {
	const cached = urlCache.get(url);
	if (cached) return cached;
	if (urlCache.size >= URL_CACHE_MAX) {
		const oldest = urlCache.keys().next().value;
		if (oldest) {
			urlCache
				.get(oldest)
				?.then((h) => h.unload())
				.catch(() => {});
			urlCache.delete(oldest);
		}
	}
	const created = loadHowler().then(
		({ Howl }) =>
			new Howl({ src: [url], html5: true, preload: false, pool: 1 }),
	);
	urlCache.set(url, created);
	return created;
}

export function playDef(
	def: SoundDef,
	masterVolume: number,
	callOpts?: { volume?: number; rate?: number },
): void {
	getHowl(def)
		.then((howl) => {
			if (def.interrupt) howl.stop();
			const id = def.sprite ? howl.play(def.sprite) : howl.play();
			howl.volume((callOpts?.volume ?? def.volume ?? 1) * masterVolume, id);
			const rate = callOpts?.rate ?? def.rate;
			if (rate) howl.rate(rate, id);
		})
		.catch(() => {});
}

export function stopDef(def: SoundDef): void {
	getHowl(def)
		.then((howl) => howl.stop())
		.catch(() => {});
}

export function stopAll(): void {
	loadHowler()
		.then(({ Howler }) => Howler.stop())
		.catch(() => {});
}
