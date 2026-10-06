// The routes: five pages, and a game's sheet as one segment `game.<base64url id>`. One segment
// keeps the relative asset base working under the console's `/plugin-ui/<id>/<route>`, and the
// console mirrors it into its own address bar through `postNavigate`.
import { postNavigate } from "@punktfunk/plugin-kit/react";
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

const encode = (s: string) =>
	btoa(String.fromCharCode(...new TextEncoder().encode(s)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");

const decode = (s: string): string | undefined => {
	try {
		const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
		return new TextDecoder().decode(
			Uint8Array.from(bin, (c) => c.charCodeAt(0)),
		);
	} catch {
		return undefined;
	}
};

export const gameRoute = (id: string): Route => `game.${encode(id)}`;

export const gameOf = (route: Route): string | undefined =>
	route.startsWith("game.") ? decode(route.slice(5)) : undefined;

const parse = (segment: string): Route | undefined => {
	if ((PAGES as ReadonlyArray<string>).includes(segment))
		return segment as Page;
	if (OLD[segment]) return OLD[segment];
	if (segment.startsWith("game.") && decode(segment.slice(5)))
		return segment as Route;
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
