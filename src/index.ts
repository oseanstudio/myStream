// The plugin entry. A play opens when the host sees a launched game running and closes when it
// exits; a minute's tick against `/status` closes plays whose exit event never arrived. Each
// game's page shows its totals in a tab.
import * as fs from "node:fs";
import {
	atomicWriteFile,
	definePluginKit,
	ensureStateDir,
	HostClient,
	serveUi,
	statePath,
} from "@punktfunk/plugin-kit";
import { Effect, Layer, Queue, Schema, Semaphore } from "effect";
import pkg from "../package.json" with { type: "json" };
import {
	EMPTY,
	finish,
	type History,
	lines,
	parse,
	reconcile,
	setRecording,
	start,
} from "./history.js";

export const PLUGIN_NAME = "play-history";

const Section = Schema.Struct({
	record: Schema.Boolean.annotate({
		title: "Record play time",
		description:
			"Count how long this game runs and on which device. Turning it off keeps what was recorded.",
	}),
});

type LoopEvent =
	| {
			readonly kind: "running";
			readonly app: string;
			readonly title: string;
			readonly fingerprint: string;
			readonly client: string;
			readonly atMs: number;
	  }
	| { readonly kind: "exited"; readonly app: string; readonly atMs: number }
	| { readonly kind: "check" };

interface StatusGame {
	readonly app_id?: string | null;
	readonly state: string;
}

const load = (file: string): History => {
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
		const file = statePath(PLUGIN_NAME, "history.json");
		let history = load(file);
		const lock = yield* Semaphore.make(1);
		const mutate = (f: (h: History) => History) =>
			lock.withPermits(1)(
				Effect.gen(function* () {
					const next = f(history);
					if (next === history) return;
					yield* atomicWriteFile(file, JSON.stringify(next));
					history = next;
				}),
			);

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

		const check = runningApps.pipe(
			Effect.flatMap((running) =>
				mutate((h) => reconcile(h, running, Date.now())),
			),
			Effect.catch((e) =>
				Effect.logWarning(`play-history: check deferred — ${String(e)}`),
			),
		);

		// Game events name a native client by fingerprint prefix; `/native/clients` has its name.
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

		const queue = yield* Queue.unbounded<LoopEvent>();
		const events = host.facade.events;
		const offs = [
			events.on("game.running", (ev) => {
				if (ev.game.app)
					Queue.offerUnsafe(queue, {
						kind: "running",
						app: ev.game.app,
						title: ev.game.title,
						fingerprint: ev.game.fingerprint ?? "",
						client: ev.game.client,
						atMs: ev.ts_ms,
					});
			}),
			events.on("game.exited", (ev) => {
				if (ev.game.app)
					Queue.offerUnsafe(queue, {
						kind: "exited",
						app: ev.game.app,
						atMs: ev.ts_ms,
					});
			}),
			// A missed `game.exited` may be among what was dropped.
			events.on("dropped", () => Queue.offerUnsafe(queue, { kind: "check" })),
		];
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				for (const off of offs) off();
			}),
		);
		// ponytail: a minute's tick bounds how much a missed exit overcounts; shorter if that matters.
		yield* Effect.forkScoped(
			Effect.forever(
				Effect.sleep("60 seconds").pipe(
					Effect.andThen(Queue.offer(queue, { kind: "check" })),
				),
			),
		);

		yield* check;

		yield* serveUi({
			title: "Play history",
			game: {
				schema: Section,
				load: (id) =>
					Effect.sync(() =>
						history.games[id] || history.open[id] || history.off.includes(id)
							? { record: !history.off.includes(id) }
							: undefined,
					),
				// The kit decoded the body against `Section` before this runs.
				save: (id, value) =>
					mutate((h) =>
						setRecording(h, id, (value as typeof Section.Type).record),
					),
				status: (id) => Effect.sync(() => lines(history, id, Date.now())),
			},
		});
		yield* Effect.logInfo("play-history: ready");

		while (true) {
			const ev = yield* Queue.take(queue);
			switch (ev.kind) {
				case "running": {
					const anonymous = !ev.fingerprint;
					const device = anonymous
						? ev.client || "An unpaired device"
						: yield* deviceName(ev.fingerprint, ev.client);
					yield* mutate((h) =>
						start(h, ev.app, {
							title: ev.title,
							fingerprint: anonymous ? "anonymous" : ev.fingerprint,
							device,
							startMs: ev.atMs,
							seenMs: ev.atMs,
						}),
					);
					break;
				}
				case "exited":
					yield* mutate((h) => finish(h, ev.app, ev.atMs));
					break;
				case "check":
					if (Object.keys(history.open).length > 0) yield* check;
					break;
			}
		}
	}),
});

export default plugin;
