// The plugin entry the runner discovers. Startup order: restore first (a previous life may have
// died mid-stream with its cap in place), subscribe, log any setup step still missing, then park.
import { definePluginKit, HostClient } from "@punktfunk/plugin-kit";
import { Effect, Layer, Queue } from "effect";
import pkg from "../package.json" with { type: "json" };
import { rtssRunning, setupChecks, writable } from "./checks.js";
import { RtssConfig } from "./config.js";
import { globalTemplate, RtssLimiter } from "./limiter.js";
import { capFor, describe, parseRefresh } from "./profile.js";

export const PLUGIN_NAME = "rtss";

export type RtssServices = RtssConfig | RtssLimiter;
export const rtssLayer: Layer.Layer<
	RtssServices,
	never,
	import("@punktfunk/plugin-kit").PluginInfo
> = RtssLimiter.layer.pipe(Layer.provideMerge(RtssConfig.layer));

type LoopEvent =
	| { readonly kind: "started"; readonly key: string; readonly mode: string }
	| { readonly kind: "stopped"; readonly key: string }
	| { readonly kind: "dropped" };

/** A stream's identity across its start/stop pair — the wire has no id; plane+client holds for its lifetime. */
const keyOf = (s: { readonly client: string; readonly plane: string }) =>
	`${s.plane}:${s.client}`;

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: rtssLayer,
	main: Effect.gen(function* () {
		if (process.platform !== "win32") {
			yield* Effect.logWarning(
				"rtss: RivaTuner Statistics Server is Windows-only — idle on this host",
			);
			return yield* Effect.never;
		}
		const limiter = yield* RtssLimiter;
		const config = yield* RtssConfig;
		const host = yield* HostClient;

		const left = yield* limiter.restoreAll.pipe(
			Effect.catch((e) =>
				Effect.logError(`rtss: startup restore failed — ${e.message}`).pipe(
					Effect.as(undefined),
				),
			),
		);
		if (left !== undefined)
			yield* Effect.logInfo(
				`rtss: restored ${describe(left)} left by a previous run`,
			);
		yield* Effect.addFinalizer(() =>
			limiter.restoreAll.pipe(
				Effect.catch((e) =>
					Effect.logError(`rtss: shutdown restore failed — ${e.message}`),
				),
				Effect.asVoid,
			),
		);

		const queue = yield* Queue.unbounded<LoopEvent>();
		const offs = [
			host.facade.events.on("stream.started", (ev) =>
				Queue.offerUnsafe(queue, {
					kind: "started",
					key: keyOf(ev.stream),
					mode: ev.stream.mode,
				}),
			),
			host.facade.events.on("stream.stopped", (ev) =>
				Queue.offerUnsafe(queue, { kind: "stopped", key: keyOf(ev.stream) }),
			),
			host.facade.events.on("dropped", () =>
				Queue.offerUnsafe(queue, { kind: "dropped" }),
			),
		];
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				for (const off of offs) off();
			}),
		);
		// The runner IS LocalService, so a real write probe answers the ACL question here.
		const profile = yield* limiter.profile;
		const { installDir } = yield* config.load;
		const failed = setupChecks(
			installDir,
			profile,
			globalTemplate(installDir),
			writable(profile),
		).filter(({ ok }) => ok === false);
		for (const { label, remedy } of failed)
			yield* Effect.logError(`rtss: FAIL ${label} → ${remedy}`);
		yield* Effect.logInfo(
			failed.length === 0
				? `rtss: ready — ${profile}`
				: "rtss: streams won't be capped until the FAIL lines above are fixed",
		);

		while (true) {
			const ev = yield* Queue.take(queue);
			const step = Effect.gen(function* () {
				switch (ev.kind) {
					case "started": {
						// Re-read per event: a saved config change applies to the next stream, no restart.
						const { enabled, offset } = yield* config.load;
						if (!enabled) return "disabled — leaving RTSS alone";
						const hz = parseRefresh(ev.mode);
						if (hz === undefined)
							return `no refresh in mode "${ev.mode}" — leaving RTSS alone`;
						const capped = yield* limiter.apply(ev.key, capFor(hz, offset));
						if ((yield* Effect.promise(rtssRunning)) === false)
							yield* Effect.logWarning(
								"rtss: RTSS isn't running, so the cap does nothing until it starts",
							);
						return capped;
					}
					case "stopped":
						return yield* limiter.release(ev.key);
					case "dropped": {
						// The host evicted events we never read — a stop may be among them. Give the
						// limit back; a stream still running is re-capped by nothing, which is the safe side.
						yield* limiter.restoreAll;
						return "event backlog dropped — restored the operator's limit";
					}
				}
			});
			yield* step.pipe(
				Effect.flatMap((detail) => Effect.logInfo(`rtss: ${detail}`)),
				Effect.catch((e) => Effect.logError(`rtss: ${e.message}`)),
			);
		}
	}),
});

export default plugin;
