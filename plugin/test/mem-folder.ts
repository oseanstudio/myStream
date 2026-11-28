// A network folder in memory: answers as the host's file service does, with no host. `down`
// makes every call fail as a share that doesn't answer; `calls` records each listing and change.
import * as path from "node:path";
import { Readable, Writable } from "node:stream";
import {
	type FolderError,
	type FolderFs,
	FolderMissing,
	FolderUnreachable,
	type TreeEntry,
} from "@punktfunk/plugin-kit";
import { Effect } from "effect";

export const memFolder = (files: Record<string, string> = {}) => {
	const data = new Map<string, Buffer>();
	const dirs = new Set<string>();
	const addDir = (d: string) => {
		for (let at = d; at !== path.dirname(at); at = path.dirname(at))
			dirs.add(at);
	};
	const put = (p: string, b: Buffer) => {
		data.set(p, b);
		addDir(path.dirname(p));
	};
	for (const [p, text] of Object.entries(files)) put(p, Buffer.from(text));
	const state: {
		down?: "signed_out" | "offline";
		calls: string[];
	} = { calls: [] };
	const unreachable = (p: string) =>
		state.down ? new FolderUnreachable({ path: p, reason: state.down }) : null;
	const run = <A>(p: string, f: () => A): Effect.Effect<A, FolderError> =>
		Effect.suspend(() => {
			const down = unreachable(p);
			if (down) return Effect.fail(down);
			return Effect.try({ try: f, catch: (e) => e as FolderError });
		});
	const below = (dir: string, p: string) => {
		const rel = path.relative(dir, p);
		return rel && !rel.startsWith("..") ? rel.split(path.sep) : undefined;
	};
	const bytes = (p: string) => {
		const b = data.get(p);
		if (!b) throw new FolderMissing({ path: p });
		return b;
	};

	const folder: FolderFs = {
		network: true,
		tree: (dir, depth = 1) =>
			Effect.andThen(
				Effect.sync(() => state.calls.push(`tree ${dir}`)),
				run(dir, () => {
					if (!dirs.has(dir)) {
						if (data.has(dir)) return { entries: [], truncated: false };
						throw new FolderMissing({ path: dir });
					}
					const entries: TreeEntry[] = [];
					for (const d of dirs) {
						const parts = below(dir, d);
						if (parts && parts.length <= depth)
							entries.push({
								path: parts.join("/"),
								dir: true,
								size: 0,
								mtimeMs: 0,
							});
					}
					for (const [f, b] of data) {
						const parts = below(dir, f);
						if (parts && parts.length <= depth)
							entries.push({
								path: parts.join("/"),
								dir: false,
								size: b.length,
								mtimeMs: 0,
							});
					}
					return { entries, truncated: false };
				}),
			),
		stat: (p) =>
			run(p, () =>
				dirs.has(p)
					? { kind: "dir" as const, size: 0, mtimeMs: 0 }
					: data.has(p)
						? { kind: "file" as const, size: bytes(p).length, mtimeMs: 0 }
						: undefined,
			),
		free: (dir) => run(dir, () => 1e12),
		readFile: (p) => run(p, () => new Uint8Array(bytes(p))),
		readText: (p, max) =>
			run(p, () => {
				state.calls.push(`read ${p}`);
				return bytes(p).subarray(0, max).toString("utf8");
			}),
		writeFile: (p, d) => run(p, () => put(p, Buffer.from(d))),
		mkdir: (d) => run(d, () => addDir(d)),
		rm: (p) =>
			run(p, () => {
				state.calls.push(`rm ${p}`);
				for (const f of [...data.keys()])
					if (f === p || below(p, f)) data.delete(f);
				for (const d of [...dirs]) if (d === p || below(p, d)) dirs.delete(d);
			}),
		rename: (from, to) =>
			run(from, () => {
				state.calls.push(`rename ${from} ${to}`);
				put(to, bytes(from));
				data.delete(from);
			}),
		createReadStream: (p) => Readable.from([bytes(p)]),
		createWriteStream: (p, o) => {
			let started = false;
			const start = () => {
				if (started) return;
				started = true;
				if (!o?.append || !data.has(p)) put(p, Buffer.alloc(0));
			};
			return new Writable({
				write(chunk: Buffer, _encoding, done) {
					const down = unreachable(p);
					if (down) return done(down);
					start();
					put(p, Buffer.concat([bytes(p), chunk]));
					done();
				},
				final(done) {
					start();
					done();
				},
			});
		},
	};
	return { folder, data, state };
};
