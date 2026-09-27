// When the black box starts, rotates or stops the host's stats capture, and which of its own
// recordings it keeps. Pure, so the rules are tested without a host. The capture is one per host
// and shared with the console's record button: a capture this plugin did not start is never its.

/** What the plugin remembers across restarts. */
export interface State {
	/** `started_unix_ms` of the capture this plugin armed, while it runs. */
	readonly armed?: number;
	/** Ids of the recordings this plugin saved, oldest first. */
	readonly ours: ReadonlyArray<string>;
	/** Someone stopped this plugin's capture mid-stream: leave it off until streaming ends. */
	readonly paused: boolean;
}

export const EMPTY: State = { ours: [], paused: false };

/** `GET /stats/capture/status`, the fields used here. */
export interface Capture {
	readonly armed: boolean;
	readonly started_unix_ms: number;
	readonly sample_count: number;
}

/** `GET /stats/recordings` rows, the fields used here. */
export interface Recording {
	readonly id: string;
	readonly started_unix_ms: number;
}

export type Step = "start" | "stop" | "rotate" | "none";

/** The host keeps 5400 samples and drops the rest; rotating short of that keeps the end. */
export const ROTATE_AT = 5000;
/** ponytail: a fixed count, a setting if someone needs more than about 50 MB of history. */
export const KEEP = 20;

export const parse = (text: string): State => {
	const raw = JSON.parse(text) as Partial<State>;
	return {
		...(typeof raw.armed === "number" ? { armed: raw.armed } : {}),
		ours: Array.isArray(raw.ours) ? raw.ours : [],
		paused: raw.paused === true,
	};
};

export const decide = (
	s: State,
	streaming: boolean,
	cap: Capture,
): { readonly step: Step; readonly state: State } => {
	const ours =
		s.armed !== undefined && cap.armed && cap.started_unix_ms === s.armed;
	let state = s;
	if (s.armed !== undefined && !ours) {
		// Stopped or replaced from the console: that recording is the operator's now.
		const { armed: _, ...rest } = s;
		state = { ...rest, paused: streaming };
	}
	if (!streaming) {
		return { step: ours ? "stop" : "none", state: { ...state, paused: false } };
	}
	if (ours) {
		return { step: cap.sample_count >= ROTATE_AT ? "rotate" : "none", state };
	}
	if (state.paused || cap.armed) return { step: "none", state };
	return { step: "start", state };
};

/** Which of its own recordings to delete: all but the newest `keep` still on disk. */
export const prune = (
	ours: ReadonlyArray<string>,
	onDisk: ReadonlyArray<Recording>,
	keep = KEEP,
): { readonly kept: string[]; readonly drop: string[] } => {
	const mine = new Set(ours);
	const present = onDisk
		.filter((r) => mine.has(r.id))
		.sort((a, b) => b.started_unix_ms - a.started_unix_ms);
	return {
		kept: present
			.slice(0, keep)
			.map((r) => r.id)
			.reverse(),
		drop: present.slice(keep).map((r) => r.id),
	};
};
