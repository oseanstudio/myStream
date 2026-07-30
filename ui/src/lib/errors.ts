// One place to turn a typed API error (or any transport failure) into a sentence.
// The tags mirror @virtualhere/contract's errors.ts.
export const errorText = (error: unknown): string => {
	if (typeof error === "object" && error !== null) {
		const e = error as {
			_tag?: string;
			issues?: string;
			detail?: string;
			ruleId?: string;
			candidates?: readonly string[];
			message?: string;
		};
		if (e._tag === "ConfigInvalid" && typeof e.issues === "string") {
			return e.issues;
		}
		if (e._tag === "ClientUnreachable") {
			return `The VirtualHere client could not be reached${e.detail !== undefined ? ` — ${e.detail}` : ""}`;
		}
		if (e._tag === "RuleNotFound") {
			return `No rule called "${e.ruleId ?? "?"}"`;
		}
		if (e._tag === "DeviceAmbiguous") {
			return `That rule matches more than one device (${(e.candidates ?? []).join(", ")}) — narrow it before binding`;
		}
		if (typeof e.message === "string" && e.message.length > 0) return e.message;
		if (typeof e._tag === "string") return e._tag;
	}
	return String(error);
};
