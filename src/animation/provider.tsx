"use client";
import {
	createContext,
	type ReactNode,
	useContext,
	useMemo,
} from "react";
import { defaultAnimationTheme } from "./defaults";
import { mergeTheme } from "./merge";
import type { AnimationTheme, PartialAnimationTheme } from "./types";

const AnimationContext = createContext<AnimationTheme>(defaultAnimationTheme);

export type AnimationProviderProps = {
	theme: PartialAnimationTheme;
	children: ReactNode;
};

export function AnimationProvider({
	theme,
	children,
}: AnimationProviderProps) {
	const parent = useContext(AnimationContext);
	const merged = useMemo(() => mergeTheme(parent, theme), [parent, theme]);
	return (
		<AnimationContext.Provider value={merged}>
			{children}
		</AnimationContext.Provider>
	);
}

export function useAnimation<K extends keyof AnimationTheme>(
	key: K,
): AnimationTheme[K] {
	return useContext(AnimationContext)[key];
}

export function useAnimationTheme(): AnimationTheme {
	return useContext(AnimationContext);
}
