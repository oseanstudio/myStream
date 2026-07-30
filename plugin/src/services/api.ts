// The HttpApi implementation + SSE route, composed as the Layer `serveUi` mounts. Built
// from live service VALUES (not layers) so the handler runtime shares the plugin runtime's
// singletons — one binder, one journal, one config service. Two runtimes here would mean two
// views of what is bound, which is exactly the bug the journal exists to prevent.
import {
	type ConfigService,
	httpApiEnv,
	sseRoute,
} from "@punktfunk/plugin-kit";
import {
	ClientUnreachable,
	ConfigInvalid,
	EVENTS_EVENT,
	EVENTS_PATH,
	RuleNotFound,
	resolveConfig,
	type VhConfigSchema,
	VirtualHereApi,
} from "@virtualhere/contract";
import { Effect, Layer } from "effect";
import type { HttpRouter } from "effect/unstable/http";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { listSaysNotAService, parseDeviceList } from "../domain/parse.js";
import type { VhIpcService } from "../ipc/index.js";
import { type BinderService, ruleById } from "./binder.js";
import { runDiagnostics, snapshot, statusStream } from "./diagnostics.js";

export interface ApiDeps {
	readonly ipc: VhIpcService;
	readonly binder: BinderService;
	readonly config: ConfigService<typeof VhConfigSchema>;
}

/** A config that failed to parse must not blank the UI — fall back to defaults so the
 *  Diagnostics panel can still render and explain itself. */
const configOrDefaults = (deps: ApiDeps) =>
	deps.config.load.pipe(Effect.orElseSucceed(() => resolveConfig({})));

export const makeApi = (
	deps: ApiDeps,
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
	const statusGroup = HttpApiBuilder.group(VirtualHereApi, "status", (h) =>
		h.handle("get", () =>
			configOrDefaults(deps).pipe(
				Effect.flatMap((config) => snapshot(deps.ipc, deps.binder, config)),
			),
		),
	);

	const devicesGroup = HttpApiBuilder.group(VirtualHereApi, "devices", (h) =>
		h
			.handle("list", () =>
				deps.ipc.send("LIST").pipe(
					Effect.map((reply) => ({
						devices: parseDeviceList(reply),
						notRunningAsService: listSaysNotAService(reply),
					})),
					Effect.mapError((e) => new ClientUnreachable({ detail: e.message })),
				),
			)
			.handle("diagnostics", () =>
				configOrDefaults(deps).pipe(
					Effect.flatMap((config) => runDiagnostics(deps.ipc, config)),
					Effect.map((checks) => ({ checks })),
				),
			),
	);

	const configGroup = HttpApiBuilder.group(VirtualHereApi, "config", (h) =>
		h
			.handle("get", () =>
				deps.config.loadRaw.pipe(
					Effect.map((raw) => ({ raw: raw as unknown })),
					Effect.orDie,
				),
			)
			.handle("put", ({ payload }) =>
				deps.config.saveRaw(payload).pipe(
					Effect.mapError((e) => new ConfigInvalid({ issues: String(e) })),
					Effect.map(() => ({ raw: payload as unknown })),
				),
			),
	);

	const bindingGroup = HttpApiBuilder.group(VirtualHereApi, "binding", (h) =>
		h
			.handle("bind", ({ payload }) =>
				configOrDefaults(deps).pipe(
					Effect.flatMap((config) => {
						const rule = ruleById(config, payload.ruleId);
						return rule === undefined
							? Effect.fail(new RuleNotFound({ ruleId: payload.ruleId }))
							: deps.binder.bind(rule, {
									trigger: config.bindOn,
									client: "(console)",
								});
					}),
				),
			)
			.handle("release", ({ payload }) =>
				Effect.gen(function* () {
					const held = yield* deps.binder.held;
					const targets =
						payload.ruleId === undefined
							? held
							: held.filter((h) => h.ruleId === payload.ruleId);
					if (targets.length === 0) {
						return { ok: true, detail: "nothing to release" };
					}
					for (const h of targets) {
						yield* deps.binder.release(h, "released from the console");
					}
					return {
						ok: true,
						detail: `released ${targets.length} binding(s)`,
					};
				}),
			),
	);

	return Layer.mergeAll(
		HttpApiBuilder.layer(VirtualHereApi).pipe(
			Layer.provide(
				Layer.mergeAll(statusGroup, devicesGroup, configGroup, bindingGroup),
			),
			Layer.provide(httpApiEnv),
		),
		sseRoute(
			EVENTS_PATH,
			statusStream(deps.ipc, deps.binder, configOrDefaults(deps)),
			{ event: EVENTS_EVENT },
		),
	);
};
