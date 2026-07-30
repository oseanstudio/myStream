// `held.json` — what we believe we hold, written BEFORE the `USE` that creates it.
//
// This ordering is the whole guarantee (design §8): a crash always leaves a SUPERSET of
// reality, never a subset. Reconcile-on-start then issues `STOP USING` for every entry,
// which is idempotent — a device we no longer hold simply answers FAILED. Worst case the
// couch gets its device back one runner restart later, automatically.
import * as fs from "node:fs";
import {
	atomicWriteFile,
	type ConfigWriteError,
	ensureStateDir,
	PluginInfo,
	statePath,
} from "@punktfunk/plugin-kit";
import { type Held, Journal } from "@virtualhere/contract";
import { Context, Effect, Layer, Schema } from "effect";

export const JOURNAL_FILE = "held.json";

export interface JournalService {
	readonly read: Effect.Effect<Held[]>;
	readonly write: (
		held: readonly Held[],
	) => Effect.Effect<void, ConfigWriteError>;
	readonly path: string;
}

const decode = Schema.decodeUnknownSync(Journal);

export class VhJournal extends Context.Service<VhJournal, JournalService>()(
	"virtualhere/VhJournal",
) {
	static readonly layer: Layer.Layer<VhJournal, never, PluginInfo> =
		Layer.effect(VhJournal)(
			Effect.gen(function* () {
				const { name } = yield* PluginInfo;
				const file = statePath(name, JOURNAL_FILE);

				return {
					path: file,
					// A corrupt or absent journal is an empty one: it must never keep the plugin
					// from starting, because starting is what returns a stranded device.
					read: Effect.sync(() => {
						try {
							if (!fs.existsSync(file)) return [];
							return [
								...decode(JSON.parse(fs.readFileSync(file, "utf8"))).held,
							];
						} catch {
							return [];
						}
					}),
					write: (held) =>
						ensureStateDir(name).pipe(
							Effect.andThen(() =>
								atomicWriteFile(file, JSON.stringify({ held }, null, "\t")),
							),
						),
				} satisfies JournalService;
			}),
		);
}
