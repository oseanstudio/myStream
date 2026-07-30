// Turning a rule into the address a verb can take (design §6).
//
// Precedence: an explicit `address` passes straight through; otherwise `name` is resolved as
// a case-insensitive substring against what VirtualHere can currently see. Name is the
// durable handle — addresses churn when the couch reboots or the device changes port — so
// resolution happens at BIND time, never once at startup.
import type { DeviceMatch, VhDevice, VhRule } from "@virtualhere/contract";
import { isAddress } from "@virtualhere/contract";

export type Resolution =
	| { readonly kind: "resolved"; readonly device: VhDevice }
	| { readonly kind: "address"; readonly address: string }
	| { readonly kind: "not-found"; readonly detail: string }
	| { readonly kind: "ambiguous"; readonly candidates: readonly VhDevice[] }
	| { readonly kind: "invalid"; readonly detail: string };

export const describeMatch = (m: DeviceMatch): string =>
	m.address !== undefined
		? `address ${m.address}`
		: m.name !== undefined
			? `name ~"${m.name}"`
			: "(empty match)";

export const resolveMatch = (
	match: DeviceMatch,
	devices: readonly VhDevice[],
): Resolution => {
	if (match.address !== undefined && match.address !== "") {
		if (!isAddress(match.address)) {
			return {
				kind: "invalid",
				detail: `"${match.address}" is not a VirtualHere address (expected e.g. couch-deck.11)`,
			};
		}
		// An address the client can see gives us the name for logs; one it cannot is still
		// usable — the couch may be asleep and about to appear.
		const known = devices.find((d) => d.address === match.address);
		return known !== undefined
			? { kind: "resolved", device: known }
			: { kind: "address", address: match.address };
	}

	if (match.name === undefined || match.name.trim() === "") {
		return {
			kind: "invalid",
			detail: "a rule needs either match.address or match.name",
		};
	}

	const needle = match.name.toLowerCase();
	const hits = devices.filter((d) => d.name.toLowerCase().includes(needle));
	if (hits.length === 0) {
		return {
			kind: "not-found",
			detail: `no visible device matches "${match.name}" — is the couch sharing it?`,
		};
	}
	// Binding the wrong device is worse than binding nothing.
	if (hits.length > 1) return { kind: "ambiguous", candidates: hits };
	return { kind: "resolved", device: hits[0] as VhDevice };
};

/** Does this rule apply to a trigger carrying `client` / `app`? */
export const ruleApplies = (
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
