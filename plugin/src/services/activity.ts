// What happened, kept: a downloaded title, a save sent or restored, a firmware file placed, a
// source that did not answer. The page shows it from before it was opened, and the event stream
// carries each new line. A file of the last lines in the plugin's state folder; nothing else.
import * as fs from "node:fs";
import * as path from "node:path";

export interface ActivityLine {
	readonly at: number;
	readonly text: string;
	readonly level: "info" | "warn";
	/** The title it is about, by external id. */
	readonly game?: string;
}

const KEEP = 300;

export interface Activity {
	readonly add: (line: Omit<ActivityLine, "at">) => void;
	/** Newest first; `before` (a time) pages back. */
	readonly list: (before?: number, limit?: number) => ActivityLine[];
	readonly listen: (f: (line: ActivityLine) => void) => () => void;
}

export const makeActivity = (dir: string | undefined): Activity => {
	const file = dir ? path.join(dir, "activity.json") : undefined;
	let lines: ActivityLine[] = [];
	try {
		if (file)
			lines = JSON.parse(fs.readFileSync(file, "utf8")) as ActivityLine[];
	} catch {
		lines = [];
	}
	const listeners = new Set<(line: ActivityLine) => void>();
	let pending: ReturnType<typeof setTimeout> | undefined;
	const persist = () => {
		if (!file || pending) return;
		pending = setTimeout(() => {
			pending = undefined;
			try {
				fs.mkdirSync(path.dirname(file), { recursive: true });
				fs.writeFileSync(`${file}.tmp`, JSON.stringify(lines));
				fs.renameSync(`${file}.tmp`, file);
			} catch {
				// A log line lost to a full disk is no reason to stop.
			}
		}, 500);
	};
	return {
		add: (l) => {
			const line = { ...l, at: Date.now() };
			lines = [line, ...lines].slice(0, KEEP);
			persist();
			for (const f of listeners) f(line);
		},
		list: (before, limit = 50) =>
			lines
				.filter((l) => before === undefined || l.at < before)
				.slice(0, limit),
		listen: (f) => {
			listeners.add(f);
			return () => listeners.delete(f);
		},
	};
};
