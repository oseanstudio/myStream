// The play history as data: plays open while a game runs, totals per game and device, and the
// lines a game's tab shows. Pure, so the rules are tested without a host.

/** A game running now. `seenMs` is the last time the host still listed it. */
export interface Play {
	readonly title: string;
	readonly fingerprint: string;
	readonly device: string;
	readonly startMs: number;
	readonly seenMs: number;
}

export interface GameStats {
	readonly title: string;
	readonly totalMs: number;
	readonly plays: number;
	/** When the last counted play ended, how long it ran and where. */
	readonly lastEndMs: number;
	readonly lastMs: number;
	readonly lastDevice: string;
	/** Per device fingerprint: its latest name and its total. */
	readonly devices: Readonly<Record<string, { name: string; ms: number }>>;
}

export interface History {
	readonly games: Readonly<Record<string, GameStats>>;
	/** Keyed by library id: the host runs one launch of a title at a time. */
	readonly open: Readonly<Record<string, Play>>;
	/** Library ids the operator stopped recording. */
	readonly off: ReadonlyArray<string>;
}

export const EMPTY: History = { games: {}, open: {}, off: [] };

/** A launch that ends within a minute is a crash or a misclick, not a play. */
export const MIN_PLAY_MS = 60_000;

export const parse = (text: string): History => {
	const raw = JSON.parse(text) as Partial<History>;
	return {
		games: raw.games ?? {},
		open: raw.open ?? {},
		off: Array.isArray(raw.off) ? raw.off : [],
	};
};

export const start = (h: History, app: string, play: Play): History =>
	h.off.includes(app) || h.open[app]
		? h
		: { ...h, open: { ...h.open, [app]: play } };

/** Close `app`'s play at `endMs` and count it, unless it was too short. */
export const finish = (h: History, app: string, endMs: number): History => {
	const play = h.open[app];
	if (!play) return h;
	const { [app]: _, ...open } = h.open;
	const ms = endMs - play.startMs;
	if (ms < MIN_PLAY_MS) return { ...h, open };
	const prev = h.games[app];
	const device = prev?.devices[play.fingerprint];
	const stats: GameStats = {
		title: play.title,
		totalMs: (prev?.totalMs ?? 0) + ms,
		plays: (prev?.plays ?? 0) + 1,
		lastEndMs: endMs,
		lastMs: ms,
		lastDevice: play.device,
		devices: {
			...(prev?.devices ?? {}),
			[play.fingerprint]: { name: play.device, ms: (device?.ms ?? 0) + ms },
		},
	};
	return { ...h, open, games: { ...h.games, [app]: stats } };
};

/**
 * Match the open plays against what the host lists as running: a listed one was seen now, and
 * one no longer listed ended when it was last seen. That closes plays whose exit event was missed.
 */
export const reconcile = (
	h: History,
	running: ReadonlySet<string>,
	nowMs: number,
): History => {
	let out = h;
	for (const [app, play] of Object.entries(h.open)) {
		out = running.has(app)
			? { ...out, open: { ...out.open, [app]: { ...play, seenMs: nowMs } } }
			: finish(out, app, play.seenMs);
	}
	return out;
};

export const setRecording = (
	h: History,
	app: string,
	record: boolean,
): History => {
	const off = h.off.filter((a) => a !== app);
	if (record) return { ...h, off };
	const { [app]: _, ...open } = h.open;
	return { ...h, off: [...off, app], open };
};

/** `42 min`, `3 h`, `14 h 20 min`. Under a minute reads `1 min`. */
export const duration = (ms: number): string => {
	const mins = Math.max(1, Math.round(ms / 60_000));
	const h = Math.floor(mins / 60);
	const m = mins % 60;
	if (h === 0) return `${m} min`;
	return m === 0 ? `${h} h` : `${h} h ${m} min`;
};

const dayStart = (ms: number): number => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** Fixed names: ICU data differs between runtimes (`Sep` vs `Sept`). */
const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** `today`, `yesterday`, `on 20 Sep`, or `on 20 Sep 2025` for another year. */
export const when = (ms: number, nowMs: number): string => {
	const days = Math.round((dayStart(nowMs) - dayStart(ms)) / 86_400_000);
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	const d = new Date(ms);
	const year =
		d.getFullYear() === new Date(nowMs).getFullYear()
			? ""
			: ` ${d.getFullYear()}`;
	return `on ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
};

export interface Line {
	readonly level: "info" | "warn";
	readonly text: string;
}

/** The tab's lines: now playing, the total, the last play, then each device's share. */
export const lines = (h: History, app: string, nowMs: number): Line[] => {
	const out: Line[] = [];
	if (h.off.includes(app)) {
		out.push({ level: "info", text: "Not recording play time for this game." });
	}
	const play = h.open[app];
	if (play) {
		out.push({
			level: "info",
			text: `Playing now on ${play.device}, for ${duration(nowMs - play.startMs)} so far.`,
		});
	}
	const g = h.games[app];
	if (!g) return out;
	out.push({
		level: "info",
		text: `Played ${duration(g.totalMs)} over ${g.plays} ${g.plays === 1 ? "session" : "sessions"}.`,
	});
	out.push({
		level: "info",
		text: `Last played ${when(g.lastEndMs, nowMs)} on ${g.lastDevice}, for ${duration(g.lastMs)}.`,
	});
	const devices = Object.values(g.devices).sort((a, b) => b.ms - a.ms);
	if (devices.length > 1) {
		for (const d of devices.slice(0, 8 - out.length)) {
			out.push({ level: "info", text: `${d.name}: ${duration(d.ms)}` });
		}
	}
	return out;
};
