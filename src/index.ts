// The plugin entry. It puts back what a previous run left swapped, then serves the tab on each
// game's page and the launch hold, then follows game exits and devices leaving.
import * as path from "node:path";
import type { GameRef } from "@punktfunk/host/core";
import {
	definePluginKit,
	HostClient,
	pluginStateDir,
	serveUi,
} from "@punktfunk/plugin-kit";
import { Effect, Queue, Semaphore } from "effect";
import pkg from "../package.json" with { type: "json" };
import { EMPTY, Entries, Section } from "./entries.js";
import { Slots, slotKey } from "./slots.js";

export const PLUGIN_NAME = "game-slots";

type LoopEvent =
	| { readonly kind: "running"; readonly app: string }
	| { readonly kind: "exited"; readonly app: string }
	| { readonly kind: "connected"; readonly fingerprint: string }
	| { readonly kind: "gone"; readonly fingerprint: string }
	| { readonly kind: "dropped" };

interface StatusGame {
	readonly app_id?: string | null;
	readonly state: string;
}

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: Entries.layer,
	main: Effect.gen(function* () {
		const entries = yield* Entries;
		const host = yield* HostClient;
		const slots = new Slots(path.join(pluginStateDir(PLUGIN_NAME), "slots"));
		// ponytail: one lock for every game; per-game locks if two swaps at once ever matter.
		const lock = yield* Semaphore.make(1);
		const locked = <A>(f: () => Promise<A>) =>
			lock.withPermits(1)(Effect.tryPromise(f));

		// Apps the host lists as launched and not yet exited, on any session.
		const runningApps = host.request("GET", "/status").pipe(
			Effect.map((s) => {
				const games = (s as { games?: StatusGame[] }).games ?? [];
				return new Set(
					games
						.filter((g) => g.app_id && g.state !== "exited")
						.map((g) => g.app_id as string),
				);
			}),
		);

		const deviceName = (fingerprint: string, fallback: string) =>
			host.request("GET", "/native/clients").pipe(
				Effect.map((rows) => {
					const all = Array.isArray(rows)
						? (rows as { fingerprint: string; name: string }[])
						: [];
					const me = all.find(
						(c) => c.fingerprint.toLowerCase() === fingerprint.toLowerCase(),
					);
					return me?.name || fallback || fingerprint.slice(0, 12);
				}),
				Effect.orElseSucceed(() => fallback || fingerprint.slice(0, 12)),
			);

		const note = (app: string, text: string) =>
			Effect.logWarning(`game-slots: ${app}: ${text}`).pipe(
				Effect.andThen(Effect.promise(() => slots.note(app, text))),
			);

		const swapIn = (game: GameRef) =>
			Effect.gen(function* () {
				const app = game.app;
				if (!app) return;
				const cfg = (yield* entries.load).entries[app];
				if (!cfg?.enabled || cfg.paths.length === 0) return;
				const fingerprint = game.fingerprint;
				if (!fingerprint) {
					return yield* note(
						app,
						"An unpaired device launched it. No slot applied.",
					);
				}
				const running = yield* runningApps.pipe(
					Effect.orElseSucceed(() => new Set<string>()),
				);
				if (running.has(app)) {
					return yield* note(app, "It was already running. No slot applied.");
				}
				const device = yield* deviceName(fingerprint, game.client);
				const detail = yield* locked(() =>
					slots.swapIn({
						app,
						slot: slotKey(fingerprint, game.preset?.id, cfg.splitByPreset),
						fingerprint,
						device,
						...(game.preset ? { preset: game.preset.name } : {}),
						paths: cfg.paths,
					}),
				);
				yield* Effect.logInfo(`game-slots: ${game.title}: ${detail}`);
			}).pipe(
				Effect.tapError((e) =>
					Effect.logError(
						`game-slots: ${game.title}: swap failed — ${String(e)}`,
					),
				),
				// The host may stop waiting; a half-placed slot must still finish or be journaled.
				Effect.uninterruptible,
			);

		const restore = (app: string) =>
			locked(() => slots.restore(app)).pipe(
				Effect.flatMap((detail) =>
					detail
						? Effect.logInfo(`game-slots: ${app}: ${detail}`)
						: Effect.void,
				),
				Effect.catch((e) =>
					Effect.logError(`game-slots: ${app}: restore failed — ${String(e)}`),
				),
			);

		// A swap still in place with its game gone is restored. `ranOnly` leaves a swap whose game
		// may still be starting. With the host unreachable, nothing is touched.
		const replay = (ranOnly: boolean) =>
			Effect.gen(function* () {
				const pending = yield* Effect.promise(() => slots.pending());
				if (pending.length === 0) return;
				const running = yield* runningApps;
				for (const app of pending) {
					const j = yield* Effect.promise(() => slots.journal(app));
					if (running.has(app))
						yield* Effect.promise(() => slots.markRunning(app));
					else if (!ranOnly || j?.running) yield* restore(app);
				}
			}).pipe(
				Effect.catch((e) =>
					Effect.logWarning(`game-slots: replay deferred — ${String(e)}`),
				),
			);

		const queue = yield* Queue.unbounded<LoopEvent>();
		const events = host.facade.events;
		const offs = [
			events.on("game.running", (ev) => {
				if (ev.game.app)
					Queue.offerUnsafe(queue, { kind: "running", app: ev.game.app });
			}),
			events.on("game.exited", (ev) => {
				if (ev.game.app)
					Queue.offerUnsafe(queue, { kind: "exited", app: ev.game.app });
			}),
			events.on("client.connected", (ev) => {
				const fingerprint = ev.client.fingerprint;
				if (fingerprint)
					Queue.offerUnsafe(queue, { kind: "connected", fingerprint });
			}),
			// Not `session.ended`: a connection that failed after the hold never had a session.
			events.on("client.disconnected", (ev) => {
				const fingerprint = ev.client.fingerprint;
				if (fingerprint)
					Queue.offerUnsafe(queue, { kind: "gone", fingerprint });
			}),
			events.on("dropped", () => Queue.offerUnsafe(queue, { kind: "dropped" })),
		];
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				for (const off of offs) off();
			}),
		);

		yield* replay(false);

		yield* serveUi({
			title: "Game slots",
			icon: "folder-sync",
			game: {
				schema: Section,
				load: (id) =>
					entries.loadRaw.pipe(
						Effect.map(
							(raw) =>
								(raw as { entries?: Record<string, unknown> }).entries?.[id] ??
								EMPTY,
						),
						Effect.orElseSucceed(() => EMPTY),
					),
				// A file that doesn't parse fails the save rather than lose the other games.
				save: (id, value) =>
					entries.loadRaw.pipe(
						Effect.flatMap((raw) => {
							const r = raw as { entries?: Record<string, unknown> };
							return entries.saveRaw({
								...r,
								entries: { ...(r.entries ?? {}), [id]: value },
							});
						}),
						Effect.asVoid,
					),
				status: (id) =>
					entries.load.pipe(
						Effect.map((c) => c.entries[id]?.paths ?? []),
						Effect.orElseSucceed(() => []),
						Effect.flatMap((paths) =>
							Effect.promise(() => slots.status(id, paths)),
						),
					),
			},
			holds: { "game.launching": swapIn },
			holdTimeoutMs: 120_000,
		});
		yield* Effect.logInfo("game-slots: ready");

		// Open connections per device. A reconnect overlaps the old connection, so its late
		// disconnect must not undo the swap the new one just made.
		const open = new Map<string, number>();

		while (true) {
			const ev = yield* Queue.take(queue);
			switch (ev.kind) {
				case "running":
					yield* Effect.promise(() => slots.markRunning(ev.app));
					break;
				case "exited":
					yield* restore(ev.app);
					break;
				case "connected": {
					const fp = ev.fingerprint.toLowerCase();
					open.set(fp, (open.get(fp) ?? 0) + 1);
					break;
				}
				case "gone": {
					const fp = ev.fingerprint.toLowerCase();
					const left = (open.get(fp) ?? 0) - 1;
					if (left > 0) {
						open.set(fp, left);
						break;
					}
					open.delete(fp);
					// A game that never reported running ends with the device that launched it.
					for (const app of yield* Effect.promise(() => slots.pending())) {
						const j = yield* Effect.promise(() => slots.journal(app));
						if (
							j &&
							!j.running &&
							j.fingerprint.toLowerCase() === ev.fingerprint.toLowerCase()
						)
							yield* restore(app);
					}
					break;
				}
				case "dropped":
					// A missed `game.exited` may be among what was dropped.
					yield* replay(true);
					break;
			}
		}
	}),
});

export default plugin;
