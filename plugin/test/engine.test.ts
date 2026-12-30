// The real engine service over a stubbed host: a set the host turns down is said on the page,
// which the kit's own loops only log.
import { afterAll, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	type CacheStore,
	type ConfigService,
	hostClientFromFacade,
	ProviderClient,
} from "@punktfunk/plugin-kit";
import { type RomConfigSchema, resolveConfig } from "@rom-manager/contract";
import { Effect, Layer, Stream } from "effect";
import {
	type Cache,
	type CacheSchema,
	RomCache,
} from "../src/services/cache.js";
import { RomConfig } from "../src/services/config.js";
import { RomSync } from "../src/services/engine.js";
import REGISTRY from "./fixtures/registry.json" with { type: "json" };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-engine-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(path.join(dir, "Zelda.sfc"), "x");
fs.writeFileSync(path.join(dir, "Metroid.sfc"), "x");

/** The engine over one folder and a host answering each reconcile with `put`. */
const engineWith = (put: () => unknown) => {
	let cache: Cache = {};
	const request = async (method: string, route: string) => {
		if (route === "/emulators/catalog") return REGISTRY;
		if (route === "/emulators") {
			return [{ id: "retroarch", detected: [{ exe: "/usr/bin/retroarch" }] }];
		}
		return method === "PUT" ? put() : [];
	};
	return Effect.runPromise(
		Effect.gen(function* () {
			const sync = yield* RomSync;
			const out: Array<string | undefined> = [];
			for (const reason of ["poll", "poll"] as const) {
				yield* sync.engine.sync(reason).pipe(Effect.ignore);
				out.push(yield* sync.failure);
			}
			return out;
		}).pipe(
			Effect.provide(
				RomSync.layer.pipe(
					Layer.provide(ProviderClient.layer),
					Layer.provide(hostClientFromFacade({ request } as never)),
					Layer.provide(
						Layer.succeed(RomConfig)({
							load: Effect.succeed(
								resolveConfig({ roots: [{ dir, platform: "snes" }] }),
							),
							changes: Stream.empty,
							path: path.join(dir, "config.json"),
						} as unknown as ConfigService<typeof RomConfigSchema>),
					),
					Layer.provide(
						Layer.succeed(RomCache)({
							get: Effect.sync(() => cache),
							update: (f: (c: Cache) => Cache) =>
								Effect.sync(() => {
									cache = f(cache);
								}),
							path: path.join(dir, "cache.json"),
						} as unknown as CacheStore<typeof CacheSchema>),
					),
				),
			),
		),
	);
};

test("a set the host turns down is said until one gets through", async () => {
	const answers = [
		() => {
			throw Object.assign(new Error("HTTP 413"), { status: 413 });
		},
		() => [],
	];
	const said = await engineWith(() => answers.shift()?.());
	expect(said[0]).toContain("2 games are more than this host takes at once");
	expect(said[1]).toBeUndefined();
});

test("a host that doesn't answer is said in its own words", async () => {
	const said = await engineWith(() => {
		throw new Error("connection refused.");
	});
	expect(said).toEqual([
		"The library didn't sync — connection refused. Your games stay as they were until a sync gets through.",
		"The library didn't sync — connection refused. Your games stay as they were until a sync gets through.",
	]);
});
