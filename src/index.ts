// The plugin entry. Every stream event, and a minute's tick, compares what the host streams with
// what its stats capture records, then starts, rotates or stops the capture this plugin owns and
// deletes its own recordings past the newest twenty.
import * as fs from "node:fs";
import {
	atomicWriteFile,
	definePluginKit,
	ensureStateDir,
	HostClient,
	statePath,
} from "@punktfunk/plugin-kit";
import { Effect, Layer, Queue } from "effect";
import pkg from "../package.json" with { type: "json" };
import {
	type Capture,
	decide,
	EMPTY,
	parse,
	prune,
	type Recording,
	type State,
} from "./rules.js";

export const PLUGIN_NAME = "stats-black-box";

const load = (file: string): State => {
	try {
		return parse(fs.readFileSync(file, "utf8"));
	} catch {
		return EMPTY;
	}
};

const plugin = definePluginKit({
	name: PLUGIN_NAME,
	version: pkg.version,
	layer: Layer.empty,
	main: Effect.gen(function* () {
		const host = yield* HostClient;
		yield* ensureStateDir(PLUGIN_NAME);
		const file = statePath(PLUGIN_NAME, "state.json");
		let state = load(file);
		const save = (next: State) =>
			next === state
				? Effect.void
				: atomicWriteFile(file, JSON.stringify(next)).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								state = next;
							}),
						),
					);

		const start = host
			.request("POST", "/stats/capture/start")
			.pipe(
				Effect.flatMap((c) =>
					save({ ...state, armed: (c as Capture).started_unix_ms }),
				),
			);

		// A 204 means nothing was recording; the capture is gone either way.
		const stop = Effect.gen(function* () {
			const meta = (yield* host.request("POST", "/stats/capture/stop")) as
				| Recording
				| undefined;
			const { armed: _, ...rest } = state;
			const ours = meta?.id ? [...state.ours, meta.id] : state.ours;
			const onDisk = (yield* host.request(
				"GET",
				"/stats/recordings",
			)) as Recording[];
			const { kept, drop } = prune(ours, Array.isArray(onDisk) ? onDisk : []);
			for (const id of drop) {
				yield* host
					.request("DELETE", `/stats/recordings/${encodeURIComponent(id)}`)
					.pipe(
						Effect.catch((e) =>
							Effect.logWarning(
								`stats-black-box: recording ${id} not deleted — ${String(e)}`,
							),
						),
					);
			}
			yield* save({ ...rest, ours: kept });
			if (meta?.id) yield* Effect.logInfo(`stats-black-box: saved ${meta.id}`);
		});

		const check = Effect.gen(function* () {
			const status = (yield* host.request("GET", "/status")) as {
				video_streaming?: boolean;
			};
			const cap = (yield* host.request(
				"GET",
				"/stats/capture/status",
			)) as Capture;
			const { step, state: next } = decide(
				state,
				status.video_streaming === true,
				cap,
			);
			yield* save(next);
			if (step === "start") yield* start;
			else if (step === "stop") yield* stop;
			else if (step === "rotate") yield* stop.pipe(Effect.andThen(start));
		}).pipe(
			Effect.catch((e) =>
				Effect.logWarning(`stats-black-box: check deferred — ${String(e)}`),
			),
		);

		const queue = yield* Queue.unbounded<"check">();
		const nudge = () => Queue.offerUnsafe(queue, "check");
		const events = host.facade.events;
		const offs = [
			events.on("stream.started", nudge),
			events.on("stream.stopped", nudge),
			events.on("dropped", nudge),
		];
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				for (const off of offs) off();
			}),
		);
		// The tick catches a missed event and rotates before the host's sample cap.
		yield* Effect.forkScoped(
			Effect.forever(
				Effect.sleep("60 seconds").pipe(
					Effect.andThen(Queue.offer(queue, "check")),
				),
			),
		);

		yield* Effect.logInfo("stats-black-box: ready");
		yield* check;
		while (true) {
			yield* Queue.take(queue);
			yield* check;
		}
	}),
});

export default plugin;
