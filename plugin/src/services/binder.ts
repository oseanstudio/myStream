// The binder: the ONLY thing in the plugin that mutates VirtualHere state, and the only
// writer of the journal. Everything else observes (design §3).
//
// Its promise is §8: never strand a device on the host. Five layers, cheapest first —
//   1. journal before act        (a crash leaves a superset, never a subset)
//   2. reconcile on start        (unconditional STOP USING for every journal entry)
//   3. watchdog while holding    (VirtualHere lost it / we lost track → converge)
//   4. idle sweep                (holding with nothing active → release)
//   5. scoped finalizer          (clean shutdown hands everything back)
import type {
	BindingOwner,
	Config,
	Held,
	VhDevice,
	VhRule,
} from "@virtualhere/contract";
import { Context, Effect, Layer, PubSub, Ref, Stream } from "effect";
import { describeMatch, resolveMatch } from "../domain/match.js";
import { parseDeviceList } from "../domain/parse.js";
import { VhIpc } from "../ipc/index.js";
import { VhJournal } from "./journal.js";

export interface BindOutcome {
	readonly ok: boolean;
	readonly detail: string;
}

export interface BinderService {
	readonly held: Effect.Effect<Held[]>;
	readonly devices: Effect.Effect<VhDevice[]>;
	/**
	 * Fires once per state change. The SSE feed is driven by this rather than a poll, so
	 * the UI reflects a bind the instant it happens and costs nothing while idle.
	 */
	readonly changes: Stream.Stream<void>;
	/** Resolve + `USE` + journal. Idempotent per rule id. */
	readonly bind: (
		rule: VhRule,
		owner: BindingOwner,
	) => Effect.Effect<BindOutcome>;
	/** `STOP USING` + drop the journal entry. Idempotent. */
	readonly release: (held: Held, why: string) => Effect.Effect<BindOutcome>;
	/** Release everything we hold. */
	readonly releaseAll: (why: string) => Effect.Effect<void>;
	/** Startup pass: hand back anything a previous life may have left bound. */
	readonly reconcile: Effect.Effect<number>;
	/** One watchdog tick: converge our belief with VirtualHere's. */
	readonly watchdogTick: Effect.Effect<void>;
}

export class VhBinder extends Context.Service<VhBinder, BinderService>()(
	"virtualhere/VhBinder",
) {
	static readonly layer: Layer.Layer<VhBinder, never, VhIpc | VhJournal> =
		Layer.effect(VhBinder)(
			Effect.gen(function* () {
				const ipc = yield* VhIpc;
				const journal = yield* VhJournal;

				// The journal on disk is the source of truth across restarts; this Ref is the
				// in-memory mirror. Every mutation writes the file first, then the Ref.
				const initial = yield* journal.read;
				const state = yield* Ref.make<Held[]>(initial);
				const signal = yield* PubSub.unbounded<void>();

				const persist = (next: Held[]) =>
					journal.write(next).pipe(
						Effect.catch((e) =>
							// A journal we cannot write is a device we might strand. Loud, but not
							// fatal — the in-memory state still releases on clean shutdown.
							Effect.logError(
								`journal: could not persist held state (${e.path}) — a crash could strand a device: ${String(e.cause)}`,
							),
						),
						Effect.andThen(() => Ref.set(state, next)),
						// Publish AFTER the state is durable, so a subscriber never sees a change
						// that a crash could un-do.
						Effect.andThen(() => PubSub.publish(signal, undefined)),
						Effect.asVoid,
					);

				// `LIST` is the cheapest full view of the world VirtualHere offers. A client we
				// cannot reach yields an empty view rather than an error: every caller already
				// has to handle "the device isn't there", and failing the whole binder because
				// the couch is asleep would be worse.
				const devices: Effect.Effect<VhDevice[]> = ipc.send("LIST").pipe(
					Effect.map(parseDeviceList),
					Effect.catch((e) =>
						Effect.logWarning(`list: ${e.message}`).pipe(
							Effect.as([] as VhDevice[]),
						),
					),
				);

				const bind = (
					rule: VhRule,
					owner: BindingOwner,
				): Effect.Effect<BindOutcome> =>
					Effect.gen(function* () {
						const current = yield* Ref.get(state);
						if (current.some((h) => h.ruleId === rule.id)) {
							return { ok: true, detail: "already held" };
						}

						const seen = yield* devices;
						const res = resolveMatch(rule.match, seen);
						if (res.kind === "invalid" || res.kind === "not-found") {
							return { ok: false, detail: res.detail };
						}
						if (res.kind === "ambiguous") {
							return {
								ok: false,
								detail: `${describeMatch(rule.match)} matches ${res.candidates.length} devices (${res.candidates
									.map((d) => `${d.name} [${d.address}]`)
									.join(", ")}) — narrow the rule`,
							};
						}

						const address =
							res.kind === "address" ? res.address : res.device.address;
						const deviceName =
							res.kind === "resolved" ? res.device.name : undefined;

						// Journal BEFORE the USE — see the header. A crash between these two lines
						// leaves an entry for a device we do not hold, which reconcile handles
						// harmlessly; the reverse order could strand a device forever.
						const entry: Held = {
							ruleId: rule.id,
							address,
							...(deviceName !== undefined ? { deviceName } : {}),
							owner,
							boundAtMs: Date.now(),
						};
						yield* persist([...current, entry]);

						// No retry: re-sending a USE that actually succeeded risks binding a device
						// we then fail to account for (design §5).
						const used = yield* ipc.command(`USE,${address}`).pipe(
							Effect.as({ ok: true, detail: `bound ${address}` }),
							Effect.catch((e) =>
								Effect.succeed({ ok: false, detail: e.message }),
							),
						);

						if (!used.ok) {
							// The USE failed, so drop the speculative entry again.
							const after = yield* Ref.get(state);
							yield* persist(after.filter((h) => h.ruleId !== rule.id));
						}
						return used;
					});

				const release = (held: Held, why: string): Effect.Effect<BindOutcome> =>
					Effect.gen(function* () {
						// STOP USING is idempotent and is the outcome we care most about, so unlike
						// USE it is safe (and worth it) to be forgiving here.
						const stopped = yield* ipc
							.command(`STOP USING,${held.address}`)
							.pipe(
								Effect.as({
									ok: true,
									detail: `released ${held.address} (${why})`,
								}),
								Effect.catch((e) =>
									Effect.succeed({ ok: false, detail: e.message }),
								),
							);
						const current = yield* Ref.get(state);
						yield* persist(current.filter((h) => h.ruleId !== held.ruleId));
						return stopped;
					});

				const releaseAll = (why: string) =>
					Ref.get(state).pipe(
						Effect.flatMap((current) =>
							Effect.forEach(current, (h) =>
								release(h, why).pipe(
									Effect.flatMap((o) =>
										o.ok
											? Effect.logInfo(`binder: ${o.detail}`)
											: Effect.logWarning(`binder: ${o.detail}`),
									),
								),
							),
						),
						Effect.asVoid,
					);

				const reconcile = Effect.gen(function* () {
					const stale = yield* journal.read;
					if (stale.length === 0) return 0;
					yield* Effect.logWarning(
						`binder: ${stale.length} binding(s) survived the last run — handing them back`,
					);
					for (const h of stale) {
						// Unconditional and failure-tolerant: a device we no longer hold answers
						// FAILED, which is the expected case and only worth a debug line.
						yield* ipc.command(`STOP USING,${h.address}`).pipe(
							Effect.flatMap(() =>
								Effect.logInfo(
									`binder: reconciled ${h.address} back to the couch`,
								),
							),
							Effect.catch((e) =>
								Effect.logDebug(`binder: reconcile ${h.address}: ${e.message}`),
							),
						);
					}
					yield* persist([]);
					return stale.length;
				});

				const watchdogTick = Effect.gen(function* () {
					const current = yield* Ref.get(state);
					if (current.length === 0) return;
					const seen = yield* devices;
					if (seen.length === 0) return; // client unreachable — say nothing, retry next tick
					for (const h of current) {
						const live = seen.find((d) => d.address === h.address);
						if (live === undefined) {
							yield* Effect.logWarning(
								`binder: ${h.address} vanished from VirtualHere while we held it — dropping our claim`,
							);
							const after = yield* Ref.get(state);
							yield* persist(after.filter((x) => x.ruleId !== h.ruleId));
						}
					}
				});

				return {
					held: Ref.get(state),
					devices,
					changes: Stream.fromPubSub(signal),
					bind,
					release,
					releaseAll,
					reconcile,
					watchdogTick,
				} satisfies BinderService;
			}),
		);
}

/** Rules that would apply right now, for the CLI's `bind` command. */
export const ruleById = (config: Config, id: string): VhRule | undefined =>
	config.rules.find((r) => r.id === id);
