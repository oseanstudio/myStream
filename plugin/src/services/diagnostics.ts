// The precondition ladder (design §12) and the status snapshot — ONE implementation, used
// by both the `doctor` CLI command and the console's Diagnostics panel. Half this plugin's
// value is explaining a two-sided setup's failures, so a check without a remedy is a bug.
import type {
	ClientHealth,
	Config,
	PluginStatus,
	Precondition,
} from "@virtualhere/contract";
import { Effect, Stream } from "effect";
import { describeMatch, resolveMatch } from "../domain/match.js";
import { listSaysNotAService, parseDeviceList } from "../domain/parse.js";
import type { VhIpcService } from "../ipc/index.js";
import type { BinderService } from "./binder.js";

const ok = (id: string, label: string, detail: string): Precondition => ({
	id,
	label,
	ok: true,
	detail,
});

const bad = (
	id: string,
	label: string,
	detail: string,
	remedy: string,
): Precondition => ({ id, label, ok: false, detail, remedy });

/**
 * `LIST LICENSES` is free-form vendor text and we do not parse it into a verdict — claiming
 * a licence is or isn't valid on our reading of their output would be worse than useless.
 * Collapse it to one line and let the operator read it.
 */
export const summariseLicences = (reply: string): string => {
	const lines = reply
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l !== "");
	if (lines.length === 0) return "none reported";
	return lines.join("; ");
};

/**
 * Walk the ladder in order. It deliberately does NOT stop at the first failure: an operator
 * debugging a two-sided setup wants the whole picture, and a later check often explains an
 * earlier one (no devices visible *because* the client isn't running).
 */
export const runDiagnostics = (
	ipc: VhIpcService,
	config: Config,
): Effect.Effect<Precondition[]> =>
	Effect.gen(function* () {
		const checks: Precondition[] = [
			ok(
				"transport",
				"Transport",
				ipc.kind === "pipe"
					? `named pipe \\\\.\\pipe\\vhclient (${process.platform})`
					: `VirtualHere client CLI (${process.platform})`,
			),
		];

		const reply = yield* ipc.send("LIST").pipe(
			Effect.map((r) => ({ ok: true as const, text: r })),
			Effect.catch((e) =>
				Effect.succeed({ ok: false as const, text: e.message }),
			),
		);

		if (!reply.ok) {
			checks.push(
				bad(
					"client",
					"VirtualHere client",
					reply.text,
					ipc.kind === "pipe"
						? "Install the VirtualHere client for Windows and make sure it is running (ideally as a service)."
						: "Install the VirtualHere client, start it (`vhclientx86_64 -n`), or set `clientBinary` to its absolute path.",
				),
			);
			// Everything below depends on a reachable client; saying more would be noise.
			return checks;
		}

		checks.push(ok("client", "VirtualHere client", "responds to LIST"));

		if (listSaysNotAService(reply.text)) {
			checks.push(
				bad(
					"service",
					"Running as a service",
					"the client is not installed as a service",
					"A client tied to a desktop session dies with it, which looks like random mid-session strands. Install it as a service — note VirtualHere requires a purchased server licence for that.",
				),
			);
		} else {
			checks.push(ok("service", "Running as a service", "yes"));
		}

		// Licence state, read-only and informational. Surfaced HERE rather than left to
		// surface at bind time, because the free tier's limits (one shared device; and a
		// client-as-a-service that VirtualHere documents as requiring a purchased server)
		// otherwise present as an inexplicable failure halfway through a game.
		const licences = yield* ipc.send("LIST LICENSES").pipe(
			Effect.map((t) => t.trim()),
			Effect.catch(() => Effect.succeed("")),
		);
		if (licences !== "") {
			checks.push(
				ok("licences", "VirtualHere licences", summariseLicences(licences)),
			);
		}

		const devices = parseDeviceList(reply.text);
		checks.push(
			devices.length > 0
				? ok("devices", "Visible devices", `${devices.length} shared device(s)`)
				: bad(
						"devices",
						"Visible devices",
						"no shared devices are visible",
						"Start a VirtualHere USB *server* on the couch and share the device. Same-LAN servers are found automatically; otherwise add one with `MANUAL HUB ADD,<couch-ip>:7575`, or use EasyFind for a couch on another network. There is no VirtualHere server for iOS or tvOS.",
					),
		);

		const enabled = config.rules.filter((r) => r.enabled);
		if (enabled.length === 0) {
			checks.push(
				bad(
					"rules",
					"Rules",
					"no enabled rules are configured",
					"Add a rule naming the device to hand over — the Devices tab can write one for you.",
				),
			);
		}

		for (const rule of enabled) {
			const res = resolveMatch(rule.match, devices);
			const label = `Rule "${rule.id}"`;
			const id = `rule:${rule.id}`;
			switch (res.kind) {
				case "resolved":
					checks.push(
						ok(id, label, `${describeMatch(rule.match)} → ${res.device.name}`),
					);
					break;
				case "address":
					checks.push(
						ok(
							id,
							label,
							`${res.address} (not visible right now — fine if the couch is asleep)`,
						),
					);
					break;
				case "ambiguous":
					checks.push(
						bad(
							id,
							label,
							`${describeMatch(rule.match)} matches ${res.candidates.length} devices`,
							`Narrow the rule — it currently matches ${res.candidates.map((d) => d.name).join(", ")}. Binding the wrong device is worse than binding none, so nothing is bound while this is ambiguous.`,
						),
					);
					break;
				default:
					checks.push(
						bad(
							id,
							label,
							res.detail,
							"Check the device is shared by the couch, or fix the rule's match.",
						),
					);
			}
		}

		return checks;
	});

/** The status snapshot behind `GET /api/status` and every SSE frame. */
export const snapshot = (
	ipc: VhIpcService,
	binder: BinderService,
	config: Config,
): Effect.Effect<PluginStatus> =>
	Effect.gen(function* () {
		const held = yield* binder.held;
		const client: ClientHealth = yield* ipc.health;
		return {
			transport: ipc.kind,
			platform: process.platform,
			bindOn: config.bindOn,
			held,
			client,
			enabledRules: config.rules.filter((r) => r.enabled).length,
		};
	});

/**
 * The SSE feed: the current state immediately (so a freshly opened panel is never blank),
 * then one frame per real transition.
 */
export const statusStream = (
	ipc: VhIpcService,
	binder: BinderService,
	loadConfig: Effect.Effect<Config>,
): Stream.Stream<PluginStatus> =>
	Stream.merge(Stream.make(undefined), binder.changes).pipe(
		Stream.mapEffect(() =>
			loadConfig.pipe(
				Effect.flatMap((config) => snapshot(ipc, binder, config)),
			),
		),
	);
