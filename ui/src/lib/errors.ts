// One place to turn a typed API error, or a transport failure, into a sentence.
export const errorText = (error: unknown): string => {
	if (typeof error === "object" && error !== null) {
		const e = error as { _tag?: string; message?: string; what?: string };
		if (e._tag === "SyncInProgress") return "A sync is already running.";
		if (e._tag === "NotFound") return `That ${e.what ?? "item"} is gone.`;
		if (typeof e.message === "string" && e.message.length > 0) return e.message;
		if (e._tag === "RequestError" || e._tag === "ResponseError")
			return "The plugin didn't answer. Check that it is running.";
		if (typeof e._tag === "string") return e._tag;
	}
	return String(error);
};
