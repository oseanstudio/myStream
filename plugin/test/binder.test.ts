// The binder — the never-strand promise (design §8) under test.
//
// These are the most important tests in the plugin. Everything else being wrong costs a
// feature; this being wrong costs somebody their controller until they notice and go
// unplug it. Each test names the failure it prevents.
import { describe, expect, test } from "bun:test";
import type { BindingOwner, Held, VhRule } from "@virtualhere/contract";
import { Effect, Layer } from "effect";
import { VhIpc, VhIpcError, type VhIpcService } from "../src/ipc/index.js";
import { type BinderService, VhBinder } from "../src/services/binder.js";
import { type JournalService, VhJournal } from "../src/services/journal.js";

const LIST_REPLY = `VirtualHere Client IPC, below are the available devices:
(Value in brackets = address, * = Auto-Use)

COUCH-DECK
    --> DualSense Wireless Controller (couch-deck.11)
    --> Fanatec CSL DD (couch-deck.4)

Auto-Find currently on`;

const owner: BindingOwner = { trigger: "stream", client: "Living Room" };
const padRule: VhRule = {
	id: "pad",
	match: { name: "DualSense" },
	enabled: true,
};

/** Records every verb, so ORDER (journal before USE) is observable. */
type Recorder = {
	readonly verbs: string[];
	readonly journalWrites: Held[][];
	readonly trace: string[];
};

const makeHarness = (
	opts: {
		readonly initial?: Held[];
		readonly failVerb?: (verb: string) => boolean;
		readonly list?: string;
	} = {},
) => {
	const rec: Recorder = { verbs: [], journalWrites: [], trace: [] };
	let stored: Held[] = opts.initial ?? [];

	// Record inside Effect.suspend, NOT when send() is called: the binder builds its
	// `devices` Effect once at construction, so a stub that records on call would log a
	// LIST that never actually runs — and every ordering assertion below would be measuring
	// construction order instead of execution order.
	const ipc: VhIpcService = {
		kind: "pipe",
		send: (verb) =>
			Effect.suspend(() => {
				rec.verbs.push(verb);
				rec.trace.push(`verb:${verb}`);
				return verb === "LIST"
					? Effect.succeed(opts.list ?? LIST_REPLY)
					: Effect.succeed("OK");
			}),
		command: (verb) =>
			Effect.suspend(() => {
				rec.verbs.push(verb);
				rec.trace.push(`verb:${verb}`);
				return opts.failVerb?.(verb) === true
					? Effect.fail(new VhIpcError({ verb, reason: "device is gone" }))
					: Effect.succeed("OK");
			}),
		health: Effect.succeed({ ok: true }),
	};

	const journal: JournalService = {
		path: "/tmp/held.json",
		read: Effect.sync(() => [...stored]),
		write: (held) =>
			Effect.sync(() => {
				stored = [...held];
				rec.journalWrites.push([...held]);
				rec.trace.push(
					`journal:${held.map((h) => h.ruleId).join(",") || "empty"}`,
				);
			}),
	};

	const layer = VhBinder.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				Layer.succeed(VhIpc)(ipc),
				Layer.succeed(VhJournal)(journal),
			),
		),
	);

	const run = <A>(f: (binder: BinderService) => Effect.Effect<A>): Promise<A> =>
		Effect.runPromise(
			Effect.gen(function* () {
				const binder = yield* VhBinder;
				return yield* f(binder);
			}).pipe(Effect.provide(layer)) as Effect.Effect<A>,
		);

	return { rec, run, stored: () => stored };
};

describe("bind", () => {
	test("journals BEFORE the USE — a crash between them must leave a superset", async () => {
		// If this order ever flips, a crash right after USE leaves a device bound with no
		// journal entry, and nothing will ever hand it back.
		const h = makeHarness();
		await h.run((b) => b.bind(padRule, owner));

		const journalIdx = h.rec.trace.findIndex((t) =>
			t.startsWith("journal:pad"),
		);
		const useIdx = h.rec.trace.indexOf("verb:USE,couch-deck.11");
		expect(journalIdx).toBeGreaterThanOrEqual(0);
		expect(useIdx).toBeGreaterThanOrEqual(0);
		expect(journalIdx).toBeLessThan(useIdx);
	});

	test("resolves the name to an address at bind time", async () => {
		const h = makeHarness();
		const out = await h.run((b) => b.bind(padRule, owner));
		expect(out.ok).toBe(true);
		expect(h.rec.verbs).toContain("USE,couch-deck.11");
	});

	test("a failed USE rolls the journal entry back", async () => {
		// Otherwise every failed bind leaves a phantom entry, and the next startup issues a
		// STOP USING for a device we never had — noisy, and it erodes trust in the journal.
		const h = makeHarness({ failVerb: (v) => v.startsWith("USE") });
		const out = await h.run((b) => b.bind(padRule, owner));
		expect(out.ok).toBe(false);
		expect(h.stored()).toHaveLength(0);
	});

	test("binding the same rule twice is idempotent", async () => {
		const h = makeHarness();
		await h.run((b) => b.bind(padRule, owner));
		const second = await h.run((b) => b.bind(padRule, owner));
		expect(second.detail).toBe("already held");
		expect(h.rec.verbs.filter((v) => v.startsWith("USE,")).length).toBe(1);
	});

	test("an ambiguous match binds NOTHING and says why", async () => {
		const h = makeHarness();
		const out = await h.run((b) =>
			b.bind({ id: "any", match: { name: "e" }, enabled: true }, owner),
		);
		expect(out.ok).toBe(false);
		expect(out.detail).toContain("narrow the rule");
		expect(h.rec.verbs.some((v) => v.startsWith("USE,"))).toBe(false);
		expect(h.stored()).toHaveLength(0);
	});

	test("a device the couch is not sharing binds nothing", async () => {
		const h = makeHarness({ list: "Auto-Find currently on" });
		const out = await h.run((b) => b.bind(padRule, owner));
		expect(out.ok).toBe(false);
		expect(h.stored()).toHaveLength(0);
	});
});

describe("release", () => {
	const heldPad: Held = {
		ruleId: "pad",
		address: "couch-deck.11",
		owner,
		boundAtMs: 1,
	};
	const heldWheel: Held = {
		ruleId: "wheel",
		address: "couch-deck.4",
		owner: { trigger: "stream", client: "Bedroom" },
		boundAtMs: 1,
	};

	test("releases exactly the owning entry, not everything", async () => {
		const h = makeHarness({ initial: [heldPad, heldWheel] });
		await h.run((b) => b.release(heldPad, "test"));
		expect(h.stored().map((x) => x.ruleId)).toEqual(["wheel"]);
		expect(h.rec.verbs).toContain("STOP USING,couch-deck.11");
		expect(h.rec.verbs).not.toContain("STOP USING,couch-deck.4");
	});

	test("a refused STOP USING still drops our claim", async () => {
		// The device is already gone (couch rebooted). Keeping the entry would make us
		// re-issue STOP USING forever and report a binding that does not exist.
		const h = makeHarness({
			initial: [heldPad],
			failVerb: (v) => v.startsWith("STOP USING"),
		});
		const out = await h.run((b) => b.release(heldPad, "test"));
		expect(out.ok).toBe(false);
		expect(h.stored()).toHaveLength(0);
	});

	test("releaseAll empties the journal", async () => {
		const h = makeHarness({ initial: [heldPad, heldWheel] });
		await h.run((b) => b.releaseAll("test"));
		expect(h.stored()).toHaveLength(0);
	});
});

describe("reconcile on start", () => {
	test("hands back everything a previous life left journalled, then clears", async () => {
		// THE core guarantee: kill -9 mid-stream, restart, the couch gets its device back.
		const stale: Held[] = [
			{ ruleId: "pad", address: "couch-deck.11", owner, boundAtMs: 1 },
			{ ruleId: "wheel", address: "couch-deck.4", owner, boundAtMs: 1 },
		];
		const h = makeHarness({ initial: stale });
		const n = await h.run((b) => b.reconcile);
		expect(n).toBe(2);
		expect(h.rec.verbs).toContain("STOP USING,couch-deck.11");
		expect(h.rec.verbs).toContain("STOP USING,couch-deck.4");
		expect(h.stored()).toHaveLength(0);
	});

	test("a device we no longer hold is not an error", async () => {
		// The expected case after a host reboot: VirtualHere answers FAILED and we move on.
		const h = makeHarness({
			initial: [
				{ ruleId: "pad", address: "couch-deck.11", owner, boundAtMs: 1 },
			],
			failVerb: (v) => v.startsWith("STOP USING"),
		});
		const n = await h.run((b) => b.reconcile);
		expect(n).toBe(1);
		expect(h.stored()).toHaveLength(0);
	});

	test("an empty journal issues no verbs at all", async () => {
		const h = makeHarness();
		const n = await h.run((b) => b.reconcile);
		expect(n).toBe(0);
		expect(h.rec.verbs).toHaveLength(0);
	});
});

describe("watchdog", () => {
	test("drops the claim when the device vanished from VirtualHere", async () => {
		const h = makeHarness({
			initial: [{ ruleId: "pad", address: "gone.9", owner, boundAtMs: 1 }],
		});
		await h.run((b) => b.watchdogTick);
		expect(h.stored()).toHaveLength(0);
	});

	test("keeps the claim while the device is still listed", async () => {
		const h = makeHarness({
			initial: [
				{ ruleId: "pad", address: "couch-deck.11", owner, boundAtMs: 1 },
			],
		});
		await h.run((b) => b.watchdogTick);
		expect(h.stored()).toHaveLength(1);
	});

	test("an unreachable client changes nothing — absence of evidence is not evidence", async () => {
		// If a failed LIST were treated as "the device is gone", a brief client hiccup would
		// silently drop a live binding and the device would never be handed back properly.
		const h = makeHarness({
			initial: [
				{ ruleId: "pad", address: "couch-deck.11", owner, boundAtMs: 1 },
			],
			list: "",
		});
		await h.run((b) => b.watchdogTick);
		expect(h.stored()).toHaveLength(1);
	});
});
