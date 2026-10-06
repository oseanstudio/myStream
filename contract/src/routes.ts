// A game's sheet in the page, as one route segment: `game.<base64url of its id>`. The page reads
// it, and the plugin hands it to the console's tab on the entry page. One segment keeps the
// page's relative asset base working under `/plugin-ui/<id>/<route>`.

const encode = (s: string) =>
	btoa(String.fromCharCode(...new TextEncoder().encode(s)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");

const decode = (s: string): string | undefined => {
	try {
		const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
		return new TextDecoder("utf-8", { fatal: true }).decode(
			Uint8Array.from(bin, (c) => c.charCodeAt(0)),
		);
	} catch {
		return undefined;
	}
};

export const gameRoute = (id: string): `game.${string}` => `game.${encode(id)}`;

/** The game id in a `game.<…>` route, or `undefined` for any other route. */
export const gameOfRoute = (route: string): string | undefined =>
	route.startsWith("game.") ? decode(route.slice(5)) : undefined;
