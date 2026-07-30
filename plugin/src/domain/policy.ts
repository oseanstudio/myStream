// Events → intents. Pure, so the whole binding policy is unit-testable without a host, a
// VirtualHere client, or a clock (design §6/§7).
//
// The ownership rule this encodes: a binding is owned by the thing that caused it, and only
// the matching END of that same thing releases it. A second client's stream stopping must
// never hand back the first client's wheel.
import type { BindingOwner, Config, Held, VhRule } from "@virtualhere/contract";

/** The lifecycle events we act on, narrowed to the fields policy needs. */
export type PolicyEvent =
	| {
			readonly kind: "stream.started" | "stream.stopped";
			readonly client: string;
			readonly app?: string;
	  }
	| {
			readonly kind: "session.started" | "session.ended";
			readonly client: string;
			readonly sessionId: number;
	  }
	| {
			readonly kind: "client.connected" | "client.disconnected";
			readonly client: string;
	  };

export type Intent =
	| {
			readonly kind: "bind";
			readonly rule: VhRule;
			readonly owner: BindingOwner;
	  }
	| { readonly kind: "release"; readonly held: Held; readonly why: string };

const START_OF: Record<Config["bindOn"], PolicyEvent["kind"]> = {
	stream: "stream.started",
	session: "session.started",
	client: "client.connected",
};

const END_OF: Record<Config["bindOn"], PolicyEvent["kind"]> = {
	stream: "stream.stopped",
	session: "session.ended",
	client: "client.disconnected",
};

const appOf = (ev: PolicyEvent): string | undefined =>
	ev.kind === "stream.started" || ev.kind === "stream.stopped"
		? ev.app
		: undefined;

const sessionOf = (ev: PolicyEvent): number | undefined =>
	ev.kind === "session.started" || ev.kind === "session.ended"
		? ev.sessionId
		: undefined;

const ownerFor = (
	config: Config,
	ev: PolicyEvent,
	rule: VhRule,
): BindingOwner => {
	void rule;
	const app = appOf(ev);
	const sessionId = sessionOf(ev);
	return {
		trigger: config.bindOn,
		client: ev.client,
		...(sessionId !== undefined ? { sessionId } : {}),
		...(app !== undefined ? { app } : {}),
	};
};

/**
 * Does an END event own this binding? Same client always; plus the session id when the
 * trigger is `session`, so two concurrent sessions from one client stay independent.
 */
export const ownsHeld = (held: Held, ev: PolicyEvent): boolean => {
	if (held.owner.trigger !== triggerOfKind(ev.kind)) return false;
	if (held.owner.client !== ev.client) return false;
	const sessionId = sessionOf(ev);
	if (held.owner.sessionId !== undefined && sessionId !== undefined) {
		return held.owner.sessionId === sessionId;
	}
	return true;
};

const triggerOfKind = (kind: PolicyEvent["kind"]): Config["bindOn"] =>
	kind.startsWith("stream.")
		? "stream"
		: kind.startsWith("session.")
			? "session"
			: "client";

/**
 * What should happen because of this event, given the config and what we currently hold.
 * A rule already held is never re-bound (intents are idempotent).
 */
export const intentsFor = (
	config: Config,
	held: readonly Held[],
	ev: PolicyEvent,
): Intent[] => {
	if (ev.kind === START_OF[config.bindOn]) {
		const ctx = {
			client: ev.client,
			...(appOf(ev) !== undefined ? { app: appOf(ev) } : {}),
		};
		return config.rules
			.filter((r) => applies(r, ctx))
			.filter((r) => !held.some((h) => h.ruleId === r.id))
			.map((rule) => ({
				kind: "bind" as const,
				rule,
				owner: ownerFor(config, ev, rule),
			}));
	}

	if (ev.kind === END_OF[config.bindOn]) {
		return held
			.filter((h) => ownsHeld(h, ev))
			.map((h) => ({
				kind: "release" as const,
				held: h,
				why: `${ev.kind} for ${ev.client}`,
			}));
	}

	return [];
};

/** Local copy of the filter check, so this module stays dependency-free and pure. */
const applies = (
	rule: VhRule,
	ctx: { readonly client: string; readonly app?: string },
): boolean => {
	if (!rule.enabled) return false;
	if (rule.forClient !== undefined && rule.forClient !== ctx.client) {
		return false;
	}
	if (rule.forApp !== undefined && rule.forApp !== ctx.app) return false;
	return true;
};
