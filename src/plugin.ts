// The Libretro source: box art from libretro-thumbnails and details from libretro-database for
// every entry that carries `ids.libretro` — which ROM Manager sets from the file's No-Intro name.
// It matches nothing else, so it never guesses.
import * as nodePath from "node:path";
import { pluginStateDir } from "@punktfunk/plugin-kit";
import { defineMetadataPlugin } from "@punktfunk/plugin-kit/metadata";
import { Effect, Schema } from "effect";
import { diskDatFetcher, LibretroDb } from "./db.js";
import { findBoxart } from "./thumbs.js";
import { splitLibretroId } from "./titles.js";

const db = new LibretroDb(
	diskDatFetcher(nodePath.join(pluginStateDir("libretro"), "libretro-db")),
);

export const plugin = defineMetadataPlugin({
	name: "libretro",
	title: "Libretro",
	configSchema: Schema.Struct({}),
	matching: "exact",
	// A higher number asks again for every game already looked up. 3 added age ratings.
	matcherVersion: 3,
	offers: {
		art: ["portrait"],
		meta: [
			"developer",
			"publisher",
			"genres",
			"release_year",
			"players",
			"age_ratings",
		],
	},
	match: (entry) => {
		const key = entry.ids?.libretro;
		const parsed = key ? splitLibretroId(key) : undefined;
		return Effect.succeed(
			key && parsed ? { key, label: parsed.name.full } : null,
		);
	},
	fetch: (match) =>
		Effect.tryPromise({
			try: async () => {
				const parsed = splitLibretroId(match.key);
				if (!parsed) return {};
				const [portrait, meta] = await Promise.all([
					findBoxart(parsed.system, parsed.name),
					db.lookup(parsed.system, parsed.name),
				]);
				return {
					...(portrait ? { art: { portrait } } : {}),
					...(meta ? { meta } : {}),
				};
			},
			// As thrown, so the kit sees a rate limit and stops the round.
			catch: (e) => e,
		}),
});
