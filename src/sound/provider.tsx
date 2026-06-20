"use client";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { defaultSoundTheme } from "./defaults";
import { mergeTheme } from "./merge";
import { getUrlHowl, playDef, stopAll as stopAllPlayers, stopDef } from "./player";
import type {
	AnySoundKey,
	CoreSoundKey,
	PartialSoundTheme,
	PlayOptions,
	PlayUrlOptions,
	SoundController,
	SoundDef,
	SoundTheme,
} from "./types";

const SoundContext = createContext<SoundTheme>(defaultSoundTheme);
const ControllerContext = createContext<SoundController | null>(null);

type PersistedSettings = { volume?: number; muted?: boolean };

function readPersisted(key: string): PersistedSettings | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = window.localStorage.getItem(key);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return null;
		return parsed as PersistedSettings;
	} catch {
		return null;
	}
}

function writePersisted(key: string, value: PersistedSettings) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// quota / disabled — ignore
	}
}

export type SoundProviderProps = {
	theme: PartialSoundTheme;
	/** When set, volume/mute persist to localStorage under this key. */
	persistKey?: string;
	children: ReactNode;
};

export function SoundProvider({
	theme,
	persistKey,
	children,
}: SoundProviderProps) {
	const parent = useContext(SoundContext);

	// Default for SSR + the FIRST hydration render so server and client agree.
	// Reading localStorage here instead would render e.g. the muted icon on the
	// client but the unmuted icon on the server → React #418 (which regenerates
	// the document and wipes the theme class). Persisted settings are applied
	// only AFTER mount, one tick later.
	const [overrides, setOverrides] = useState<
		Pick<PartialSoundTheme, "volume" | "muted">
	>({});
	const [hydrated, setHydrated] = useState(false);

	useEffect(() => {
		if (persistKey) {
			const persisted = readPersisted(persistKey);
			if (persisted) setOverrides(persisted);
		}
		setHydrated(true);
	}, [persistKey]);

	useEffect(() => {
		// Don't persist until after the first read, or the initial {} clobbers it.
		if (!persistKey || !hydrated) return;
		writePersisted(persistKey, {
			volume: overrides.volume,
			muted: overrides.muted,
		});
	}, [persistKey, hydrated, overrides.volume, overrides.muted]);

	const merged = useMemo(
		() => mergeTheme(parent, { ...theme, ...overrides }),
		[parent, theme, overrides],
	);

	// Stable themeRef so controller callbacks never need to re-create.
	const themeRef = useRef(merged);
	themeRef.current = merged;

	const controller = useMemo<SoundController>(() => {
		const resolve = (key: string): SoundDef | null => {
			const t = themeRef.current;
			if (key in t.tokens) return t.tokens[key as CoreSoundKey];
			return t.custom[key] ?? null;
		};
		return {
			resolve,
			play: (key, opts?: PlayOptions) => {
				const t = themeRef.current;
				if (t.muted) return;
				const def = resolve(key as string);
				if (!def) return;
				playDef(def, t.volume, opts);
			},
			playUrl: (url, opts?: PlayUrlOptions) => {
				const t = themeRef.current;
				if (t.muted) return;
				getUrlHowl(url)
					.then((howl) => {
						if (opts?.stopOthers) howl.stop();
						const id = howl.play();
						howl.volume((opts?.volume ?? 1) * t.volume, id);
						if (opts?.rate) howl.rate(opts.rate, id);
					})
					.catch(() => {});
			},
			stop: (key) => {
				const def = resolve(key as string);
				if (!def) return;
				stopDef(def);
			},
			stopAll: () => stopAllPlayers(),
			setVolume: (v) =>
				setOverrides((o) => ({ ...o, volume: Math.max(0, Math.min(1, v)) })),
			setMuted: (m) => setOverrides((o) => ({ ...o, muted: m })),
			get volume() {
				return themeRef.current.volume;
			},
			get muted() {
				return themeRef.current.muted;
			},
		};
	}, []);

	return (
		<SoundContext.Provider value={merged}>
			<ControllerContext.Provider value={controller}>
				{children}
			</ControllerContext.Provider>
		</SoundContext.Provider>
	);
}

const noopController: SoundController = {
	resolve: () => null,
	play: () => {},
	playUrl: () => {},
	stop: () => {},
	stopAll: () => {},
	setVolume: () => {},
	setMuted: () => {},
	volume: 1,
	muted: false,
};

export function useSoundController(): SoundController {
	return useContext(ControllerContext) ?? noopController;
}

export function useSoundTheme(): SoundTheme {
	return useContext(SoundContext);
}

/** Subscribe to a single token; returns referentially-stable `play`/`stop`. */
export function useSound(key: AnySoundKey | (string & {})) {
	const ctrl = useSoundController();
	return useMemo(
		() => ({
			play: (opts?: PlayOptions) => ctrl.play(key, opts),
			stop: () => ctrl.stop(key),
		}),
		[ctrl, key],
	);
}

/** Subscribe to the live master volume/mute values (for settings UIs that need to react). */
export function useSoundSettings() {
	const theme = useSoundTheme();
	const ctrl = useSoundController();
	return useMemo(
		() => ({
			volume: theme.volume,
			muted: theme.muted,
			setVolume: ctrl.setVolume,
			setMuted: ctrl.setMuted,
		}),
		[theme.volume, theme.muted, ctrl],
	);
}
