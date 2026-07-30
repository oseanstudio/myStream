// The plugin entry — the default export the runner discovers.
//
// Order matters on startup: reconcile FIRST (hand back anything a previous life stranded),
// then subscribe, then park. A plugin that died mid-stream returns the couch's device within
// one runner restart, before it does anything else (design §8).
import { definePluginKit, HostClient, serveUi } from "@punktfunk/plugin-kit";
import { Effect, Fiber, Queue, Ref, Schedule } from "effect";
import pkg from "../package.json" with { type: "json" };
import { intentsFor, type PolicyEvent } from "./domain/policy.js";
import { VhIpc } from "./ipc/index.js";
import { vhLayer } from "./layer.js";
import { makeApi } from "./services/api.js";
import { VhBinder } from "./services/binder.js";
import { VhConfig } from "./services/config.js";
import { idleSweepTick } from "./services/idle.js";

export const PLUGIN_NAME = "virtualhere";
export const UI_TITLE = "VirtualHere";
export const UI_ICON = "usb";

/** The host event kinds we subscribe to — every trigger mode's start and end. */
const SUBSCRIBED = [
	"stream.started",
	"stream.stopped",
	"session.started",
	"session.ended",
	"client.connected",
	"client.disconnected",
] as const;

/**
 * What the loop consumes: a lifecycle event, or the host's marker that it evicted events we
 * never read (`events.rs` `LogPage.dropped`) — which invalidates our own bookkeeping.
 */
type LoopEvent = PolicyEvent | { readonly kind: "dropped" };

/** Narrow a host event to the fields policy needs. Unknown shapes are dropped. */
const toPolicyEvent = (kind: string, ev: unknown): PolicyEvent | undefined => {
	const e = ev as {
		client?: { name?: string };
		session?: { id?: number; client?: string };
		stream?: { client?: string; app?: string };
	};
	switch (kind) {
		case "stream.started":
		case "stream.stopped": {
			const client = e.stream?.client;
			if (client === undefined) return undefined;
			const app = e.stream?.app;
			return { kind, client, ...(app !== undefined ? { app } : {}) };
		}
		case "session.started":
		case "session.ended": {
			const client = e.session?.client;
			const sessionId = e.session?.id;
			if (client === undefined || sessionId === undefined) return undefined;
			return { kind, client, sessionId };
		}
		case "client.connected":
		case "client.disconnected": {
			const client = e.client?.name;
			if (client === undefined) return undefined;
			return { kind, client };
		}
		default:
			return undefined;
	}
};

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: vhLayer,
	main: Effect.gen(function* () {
		const binder = yield* VhBinder;
		const config = yield* VhConfig;
		const ipc = yield* VhIpc;
		const host = yield* HostClient;

		// 1. Never start while holding a ghost.
		yield* binder.reconcile.pipe(
			Effect.catchCause((cause) =>
				Effect.logError(`binder: reconcile failed on startup: ${cause}`).pipe(
					Effect.as(0),
				),
			),
		);

		// 2. Clean shutdown hands everything back (the kit runs scoped finalizers on
		//    SIGINT/SIGTERM within shutdownGraceMs).
		yield* Effect.addFinalizer(() => binder.releaseAll("plugin stopping"));

		// 3. Bridge the SDK's callback event surface into an Effect queue. The facade is a
		//    plain object, so no Effect value crosses the plugin boundary (kit's one rule).
		const queue = yield* Queue.unbounded<LoopEvent>();
		// Who is connected right now, by name. This is the ONLY signal for bindOn=client —
		// RuntimeStatus reports paired clients, not connected ones. Trusting our own
		// bookkeeping is sound because the SDK reconnects with `Last-Event-ID` and the host
		// replays from its ring; the one case that can desync is announced (see "dropped").
		const connected = yield* Ref.make(new Set<string>());
		const unsubscribes: Array<() => void> = [];
		for (const kind of SUBSCRIBED) {
			unsubscribes.push(
				host.facade.events.on(kind, (ev) => {
					const parsed = toPolicyEvent(kind, ev);
					if (parsed !== undefined) Queue.offerUnsafe(queue, parsed);
				}),
			);
		}
		// The host evicted events we never read, so our connected set may be wrong in either
		// direction. The documented contract is to resync from REST — which cannot tell us
		// who is connected — so we take the safe direction instead: hand everything back and
		// start the set empty. A couch that is still there re-binds on its next trigger; the
		// alternative is holding a device forever on stale bookkeeping.
		unsubscribes.push(
			host.facade.events.on("dropped", () => {
				Queue.offerUnsafe(queue, { kind: "dropped" });
			}),
		);
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				for (const off of unsubscribes) off();
			}),
		);

		const settings = yield* config.load;
		yield* Effect.logInfo(
			`virtualhere: ready — bindOn=${settings.bindOn}, ${settings.rules.filter((r) => r.enabled).length} enabled rule(s)`,
		);

		// 4. Watchdog + idle sweep share one background tick. Both re-read config each pass,
		//    so a saved change takes effect without a restart.
		if (settings.watchdogSecs > 0) {
			const tick = Effect.gen(function* () {
				yield* binder.watchdogTick;
				const current = yield* config.load;
				const live = yield* Ref.get(connected);
				yield* idleSweepTick(host, binder, current, live.size);
			});
			const background = yield* Effect.forkScoped(
				tick.pipe(
					// A failing tick must never kill the fiber — the next pass may well succeed,
					// and a dead sweep is a device that stays stranded.
					Effect.catchCause((cause) => Effect.logDebug(`watchdog: ${cause}`)),
					Effect.repeat(Schedule.spaced(`${settings.watchdogSecs} seconds`)),
				),
			);
			yield* Effect.addFinalizer(() => Fiber.interrupt(background));
		}

		// 5. The console surface. A UI that cannot come up must never stop the binder —
		//    handing devices back is the job that matters, the panel is a convenience.
		yield* serveUi({
			title: UI_TITLE,
			icon: UI_ICON,
			staticDir: new URL("./ui/", import.meta.url),
			api: makeApi({ ipc, binder, config }),
		}).pipe(
			Effect.catch((e) =>
				Effect.logWarning(
					`ui: could not serve the console surface (${e.cause}) — binding continues headless`,
				),
			),
		);

		// 6. The event loop: one intent at a time, in arrival order.
		yield* Effect.forever(
			Effect.gen(function* () {
				const ev = yield* Queue.take(queue);

				if (ev.kind === "dropped") {
					yield* Effect.logWarning(
						"events: the host evicted events we had not read — handing everything back and resyncing",
					);
					yield* Ref.set(connected, new Set<string>());
					yield* binder.releaseAll("event stream gap");
					return;
				}

				// Track presence for every event, whatever the current trigger, so switching
				// `bindOn` at runtime does not start from an empty set.
				if (ev.kind === "client.connected") {
					yield* Ref.update(connected, (s) => new Set(s).add(ev.client));
				} else if (ev.kind === "client.disconnected") {
					yield* Ref.update(connected, (s) => {
						const next = new Set(s);
						next.delete(ev.client);
						return next;
					});
				}

				const current = yield* config.load;
				const held = yield* binder.held;
				for (const intent of intentsFor(current, held, ev)) {
					if (intent.kind === "bind") {
						const outcome = yield* binder.bind(intent.rule, intent.owner);
						yield* outcome.ok
							? Effect.logInfo(
									`binder: ${intent.rule.id} → ${outcome.detail} for ${intent.owner.client}`,
								)
							: Effect.logWarning(
									`binder: ${intent.rule.id} did not bind — ${outcome.detail}`,
								);
					} else {
						const outcome = yield* binder.release(intent.held, intent.why);
						yield* outcome.ok
							? Effect.logInfo(`binder: ${outcome.detail}`)
							: Effect.logWarning(`binder: ${outcome.detail}`);
					}
				}
			}),
		);
	}),
});

export default plugin;
