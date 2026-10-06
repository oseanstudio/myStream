// The routes: five pages, and a game's sheet as the one segment the contract spells. The console
// mirrors the route into its own address bar through `postNavigate`.
import { postNavigate } from "@punktfunk/plugin-kit/react";
import { gameOfRoute } from "@rom-manager/contract";
import { useEffect, useState } from "react";

export const PAGES = [
	"home",
	"games",
	"systems",
	"sources",
	"settings",
] as const;
export type Page = (typeof PAGES)[number];
export type Route = Page | `game.${string}`;

/** The 0.12 route names, so a pinned console link still lands. */
const OLD: Record<string, Page> = {
	overview: "home",
	library: "games",
	emulators: "systems",
};

export { gameOfRoute as gameOf, gameRoute } from "@rom-manager/contract";

const parse = (segment: string): Route | undefined => {
	if ((PAGES as ReadonlyArray<string>).includes(segment))
		return segment as Page;
	if (OLD[segment]) return OLD[segment];
	if (gameOfRoute(segment)) return segment as Route;
	return undefined;
};

const fromHash = () => parse(window.location.hash.replace(/^#\/?/, ""));

const initial = (): Route =>
	parse(window.location.pathname.split("/").filter(Boolean).at(-1) ?? "") ??
	fromHash() ??
	"home";

export const useRoute = () => {
	const [route, setRoute] = useState<Route>(initial);
	useEffect(() => {
		const onHash = () => {
			const r = fromHash();
			if (r) setRoute(r);
		};
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);
	const navigate = (r: Route) => {
		setRoute(r);
		window.location.hash = `/${r}`;
		postNavigate(r);
	};
	return { route, navigate };
};

export type PageProps = {
	readonly navigate: (route: Route) => void;
};
