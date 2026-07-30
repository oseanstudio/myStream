// The HttpApi wiring, exercised end-to-end through a real web handler with stubbed
// services — no host, no VirtualHere client. This is what catches a contract/implementation
// mismatch (a renamed group, a payload that no longer decodes) before the console does.
import { describe, expect, test } from "bun:test";
import { httpApiEnv } from "@punktfunk/plugin-kit";
import type {
	DevicesPayload,
	DiagnosticsPayload,
	Held,
	PluginStatus,
	RawConfig,
} from "@virtualhere/contract";
import { resolveConfig } from "@virtualhere/contract";
import { Effect, Layer, Stream } from "effect";
import { HttpRouter } from "effect/unstable/http";
import type { VhIpcService } from "../src/ipc/index.js";
import { type ApiDeps, makeApi } from "../src/services/api.js";
import type { BinderService } from "../src/services/binder.js";

const LIST_REPLY = `VirtualHere Client IPC, below are the available devices:
(Value in brackets = address, * = Auto-Use)

COUCH-DECK
    --> DualSense Wireless Controller (couch-deck.11)

Auto-Find currently on
VirtualHere Client not running as a service`;

const heldPad: Held = {
	ruleId: "pad",
	address: "couch-deck.11",
	deviceName: "DualSense Wireless Controller",
	owner: { trigger: "stream", client: "Living Room" },
	boundAtMs: 1_000,
};

const stubIpc = (over: Partial<VhIpcService> = {}): VhIpcService => ({
	kind: "pipe",
	// Verb-aware: the ladder sends LIST *and* LIST LICENSES, and answering both with the
	// device listing would make the licence line nonsense.
	send: (verb) =>
		Effect.succeed(
			verb === "LIST LICENSES" ? "Unlimited device license" : LIST_REPLY,
		),
	command: () => Effect.succeed("OK"),
	health: Effect.succeed({ ok: true, lastOkMs: 1_000 }),
	...over,
});

const stubBinder = (held: Held[] = []): BinderService => ({
	held: Effect.succeed(held),
	devices: Effect.succeed([]),
	changes: Stream.empty,
	bind: () => Effect.succeed({ ok: true, detail: "bound" }),
	release: () => Effect.succeed({ ok: true, detail: "released" }),
	releaseAll: () => Effect.void,
	reconcile: Effect.succeed(0),
	watchdogTick: Effect.void,
});

const stubConfig = (raw: RawConfig): ApiDeps["config"] => ({
	load: Effect.succeed(resolveConfig(raw)),
	loadRaw: Effect.succeed(raw),
	saveRaw: (r: unknown) => Effect.succeed(resolveConfig(r)),
	changes: Stream.empty,
	path: "/tmp/config.json",
});

const handlerFor = (deps: ApiDeps) =>
	HttpRouter.toWebHandler(Layer.provide(makeApi(deps), httpApiEnv));

const RULES: RawConfig = {
	rules: [{ id: "pad", match: { name: "DualSense" } }],
};

const deps = (over: Partial<ApiDeps> = {}): ApiDeps => ({
	ipc: stubIpc(),
	binder: stubBinder(),
	config: stubConfig(RULES),
	...over,
});

const get = async <T>(
	d: ApiDeps,
	path: string,
): Promise<{ status: number; body: T }> => {
	const { handler, dispose } = handlerFor(d);
	const res = await handler(new Request(`http://x${path}`));
	const body = (res.status === 200 ? await res.json() : await res.text()) as T;
	await dispose();
	return { status: res.status, body };
};

describe("GET /api/status", () => {
	test("reports transport, trigger and what is held", async () => {
		const { status, body } = await get<PluginStatus>(
			deps({ binder: stubBinder([heldPad]) }),
			"/api/status",
		);
		expect(status).toBe(200);
		expect(body.transport).toBe("pipe");
		expect(body.bindOn).toBe("stream");
		expect(body.enabledRules).toBe(1);
		expect(body.client.ok).toBe(true);
		expect(body.held).toHaveLength(1);
		expect(body.held[0]?.address).toBe("couch-deck.11");
	});

	test("a config that does not parse still renders a status", async () => {
		// The panel must survive a broken file — otherwise the one screen that could
		// explain the breakage is the screen that goes blank.
		const broken: ApiDeps["config"] = {
			...stubConfig({}),
			load: Effect.fail(new Error("boom") as never),
		};
		const { status, body } = await get<PluginStatus>(
			deps({ config: broken }),
			"/api/status",
		);
		expect(status).toBe(200);
		expect(body.bindOn).toBe("stream");
		expect(body.enabledRules).toBe(0);
	});
});

describe("GET /api/devices", () => {
	test("parses the listing and flags a client that is not a service", async () => {
		const { status, body } = await get<DevicesPayload>(deps(), "/api/devices");
		expect(status).toBe(200);
		expect(body.devices).toHaveLength(1);
		expect(body.devices[0]?.name).toBe("DualSense Wireless Controller");
		expect(body.notRunningAsService).toBe(true);
	});

	test("an unreachable client is a typed 503, not a 500", async () => {
		const { status } = await get<string>(
			deps({
				ipc: stubIpc({
					send: () =>
						Effect.fail(
							new (class {
								readonly _tag = "VhIpcError";
								readonly message = "nope";
							})() as never,
						),
				}),
			}),
			"/api/devices",
		);
		expect(status).toBe(503);
	});
});

describe("GET /api/diagnostics", () => {
	test("every failing check carries a remedy", async () => {
		const { status, body } = await get<DiagnosticsPayload>(
			deps(),
			"/api/diagnostics",
		);
		expect(status).toBe(200);
		const failing = body.checks.filter((c) => !c.ok);
		// A check that says something is wrong without saying what to do is a bug.
		for (const c of failing) expect(typeof c.remedy).toBe("string");
		// The stub client reports it is not a service, so that check must be present.
		expect(body.checks.some((c) => c.id === "service")).toBe(true);
		// Licence state is surfaced up front, not left to fail at bind time.
		expect(body.checks.find((c) => c.id === "licences")?.detail).toBe(
			"Unlimited device license",
		);
	});
});

describe("POST /api/bind", () => {
	test("an unknown rule id is a typed 404", async () => {
		const { handler, dispose } = handlerFor(deps());
		const res = await handler(
			new Request("http://x/api/bind", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ ruleId: "nope" }),
			}),
		);
		expect(res.status).toBe(404);
		await dispose();
	});

	test("a known rule binds", async () => {
		const { handler, dispose } = handlerFor(deps());
		const res = await handler(
			new Request("http://x/api/bind", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ ruleId: "pad" }),
			}),
		);
		expect(res.status).toBe(200);
		expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
		await dispose();
	});
});
