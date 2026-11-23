// Slot storage and the swap itself, in plain node:fs so it tests on a temp tree.
//
// Under the plugin's state dir:
//   slots/<app>/journal.json        the swap in progress, if any
//   slots/<app>/note.json           the last thing worth telling the operator
//   slots/<app>/<slot>/meta.json    whose slot this is
//   slots/<app>/<slot>/<path id>    one copy per tracked path
// `local` is the host's own files, kept there while a device's slot is in place.
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const LOCAL = "local";
const STAGE = ".pf-slot-incoming";
const OLD = ".pf-slot-old";

/** A swap in progress. Written before the first file moves; gone once the host's files are back. */
export interface Journal {
	readonly slot: string;
	readonly fingerprint: string;
	readonly device: string;
	readonly preset?: string;
	readonly paths: readonly string[];
	readonly since: number;
	/** The slot's files are in place. */
	readonly staged: boolean;
	/** Restore copied the device's files back into its slot. */
	readonly saved?: boolean;
	/** The host saw the game run. */
	readonly running?: boolean;
}

export interface SlotMeta {
	readonly device: string;
	readonly preset?: string;
	readonly updated: number;
}

export interface Launch {
	readonly app: string;
	readonly slot: string;
	readonly fingerprint: string;
	readonly device: string;
	readonly preset?: string;
	readonly paths: readonly string[];
}

export interface StatusLine {
	readonly level: "info" | "warn";
	readonly text: string;
}

/** A device's slot, or one per device and preset when the entry splits by preset. */
export const slotKey = (
	fingerprint: string,
	presetId: string | undefined,
	splitByPreset: boolean,
): string =>
	splitByPreset && presetId ? `${fingerprint}+${presetId}` : fingerprint;

const exists = (p: string): Promise<boolean> =>
	fs.lstat(p).then(
		() => true,
		() => false,
	);

const isScratch = (p: string): boolean => {
	const name = path.basename(p);
	return name === STAGE || name === OLD;
};

const rmrf = (p: string) => fs.rm(p, { recursive: true, force: true });

/**
 * Copy `src` to a fresh `dst`, keeping file times, folder modes and links, and skipping scratch
 * dirs, pipes and sockets. A tracked path that is a link or junction stands for its target, so
 * `place` writes the same files back. Not `fs.cp`: it stats every parent of `dst`, and the
 * Windows sandbox grants none above our paths.
 */
const copy = async (src: string, dst: string, top = true): Promise<void> => {
	const st = top ? await fs.stat(src) : await fs.lstat(src);
	if (st.isDirectory()) {
		await fs.mkdir(dst);
		for (const name of await fs.readdir(src)) {
			const from = path.join(src, name);
			if (!isScratch(from)) await copy(from, path.join(dst, name), false);
		}
		if (process.platform !== "win32") await fs.chmod(dst, st.mode);
	} else if (st.isSymbolicLink()) {
		const dir = (await fs.stat(src).catch(() => undefined))?.isDirectory();
		await fs.symlink(await fs.readlink(src), dst, dir ? "dir" : "file");
	} else if (st.isFile()) {
		await fs.copyFile(src, dst);
		await fs.utimes(dst, st.atime, st.mtime);
	}
};

/** Copy a tracked path into the state dir through a temp: `dst` is the old copy or the new one. */
const snapshot = async (src: string, dst: string): Promise<void> => {
	const tmp = `${dst}.tmp`;
	await rmrf(tmp);
	await fs.mkdir(path.dirname(dst), { recursive: true });
	await copy(src, tmp);
	await rmrf(dst);
	await fs.rename(tmp, dst);
};

/**
 * Put `src` at the tracked path `real`. The grant covers that path and not its parent, so a
 * directory swaps its children through two scratch dirs inside it and a file is overwritten in
 * place. A crash midway is repaired by running it again: `src` stays until the journal clears.
 */
const place = async (src: string, real: string): Promise<void> => {
	if ((await fs.stat(real)).isDirectory()) {
		const stage = path.join(real, STAGE);
		const old = path.join(real, OLD);
		await rmrf(stage);
		await rmrf(old);
		await copy(src, stage);
		await fs.mkdir(old);
		for (const name of await fs.readdir(real)) {
			if (name === STAGE || name === OLD) continue;
			await fs.rename(path.join(real, name), path.join(old, name));
		}
		for (const name of await fs.readdir(stage)) {
			await fs.rename(path.join(stage, name), path.join(real, name));
		}
		await rmrf(stage);
		await rmrf(old);
		return;
	}
	await fs.copyFile(src, real);
	const { atime, mtime } = await fs.stat(src);
	await fs.utimes(real, atime, mtime);
};

const clock = (ms: number): string => new Date(ms).toTimeString().slice(0, 5);

const stamp = (ms: number): string =>
	new Date(ms).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});

export class Slots {
	/** `root` is `<state dir>/slots`. */
	constructor(readonly root: string) {}

	private dir(app: string, ...rest: string[]): string {
		return path.join(this.root, encodeURIComponent(app), ...rest);
	}

	/** Where slot `slot` keeps its copy of tracked path `p`. */
	copyOf(app: string, slot: string, p: string): string {
		const id = createHash("sha256").update(p).digest("hex").slice(0, 16);
		return this.dir(app, encodeURIComponent(slot), id);
	}

	private async readJson<T>(file: string): Promise<T | undefined> {
		try {
			return JSON.parse(await fs.readFile(file, "utf8")) as T;
		} catch {
			return undefined;
		}
	}

	private async writeJson(file: string, value: unknown): Promise<void> {
		await fs.mkdir(path.dirname(file), { recursive: true });
		const tmp = `${file}.tmp`;
		await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
		await fs.rename(tmp, file);
	}

	journal(app: string): Promise<Journal | undefined> {
		return this.readJson<Journal>(this.dir(app, "journal.json"));
	}

	private setJournal(app: string, j: Journal): Promise<void> {
		return this.writeJson(this.dir(app, "journal.json"), j);
	}

	/** Every app with a swap in progress. */
	async pending(): Promise<string[]> {
		const apps = await fs.readdir(this.root).catch(() => [] as string[]);
		const out: string[] = [];
		for (const enc of apps) {
			const app = decodeURIComponent(enc);
			if (await this.journal(app)) out.push(app);
		}
		return out;
	}

	note(app: string, text: string, at = Date.now()): Promise<void> {
		return this.writeJson(this.dir(app, "note.json"), { text, at });
	}

	/**
	 * Put the launching device's slot in place. The journal goes first; the host's own files are
	 * copied aside unless a copy survives from a swap that never finished. A device without a slot
	 * starts from the host's files and gets its slot at restore.
	 */
	async swapIn(l: Launch, now = Date.now()): Promise<string> {
		if (await this.journal(l.app)) await this.restore(l.app, now);
		const j: Journal = {
			slot: l.slot,
			fingerprint: l.fingerprint,
			device: l.device,
			...(l.preset ? { preset: l.preset } : {}),
			paths: l.paths,
			since: now,
			staged: false,
		};
		await this.setJournal(l.app, j);
		for (const p of l.paths) {
			const local = this.copyOf(l.app, LOCAL, p);
			if (!(await exists(local)) && (await exists(p))) await snapshot(p, local);
		}
		let placed = 0;
		for (const p of l.paths) {
			const mine = this.copyOf(l.app, l.slot, p);
			if ((await exists(mine)) && (await exists(p))) {
				await place(mine, p);
				placed++;
			}
		}
		await this.setJournal(l.app, { ...j, staged: true });
		await rmrf(this.dir(l.app, "note.json"));
		const who = l.preset ? `${l.device} · ${l.preset}` : l.device;
		return placed > 0
			? `${who}'s slot is in place`
			: `${who} has no slot yet and starts from the host's files`;
	}

	/** The host saw the game run: a session ending now leaves the slot for `game.exited`. */
	async markRunning(app: string): Promise<void> {
		const j = await this.journal(app);
		if (j && !j.running) await this.setJournal(app, { ...j, running: true });
	}

	/**
	 * Save the device's files into its slot and put the host's back. Skips the save when the swap
	 * never finished, so a half-placed slot is never kept.
	 */
	async restore(app: string, now = Date.now()): Promise<string | undefined> {
		let j = await this.journal(app);
		if (!j) return undefined;
		if (j.staged && !j.saved) {
			for (const p of j.paths) {
				if (await exists(p)) await snapshot(p, this.copyOf(app, j.slot, p));
			}
			const meta: SlotMeta = {
				device: j.device,
				...(j.preset ? { preset: j.preset } : {}),
				updated: now,
			};
			await this.writeJson(
				this.dir(app, encodeURIComponent(j.slot), "meta.json"),
				meta,
			);
			j = { ...j, saved: true };
			await this.setJournal(app, j);
		}
		for (const p of j.paths) {
			const local = this.copyOf(app, LOCAL, p);
			if (!(await exists(local))) continue;
			if (await exists(p)) await place(local, p);
			await rmrf(local);
		}
		await rmrf(this.dir(app, "journal.json"));
		const who = j.preset ? `${j.device} · ${j.preset}` : j.device;
		return j.saved
			? `saved ${who}'s slot and put the host's files back`
			: `put the host's files back; ${who}'s swap never finished`;
	}

	/**
	 * The lines under the plugin's tab on the game's page: the swap in place, then each slot with
	 * the tracked paths it holds a copy of and when it was last saved.
	 */
	async status(app: string, paths: readonly string[]): Promise<StatusLine[]> {
		const lines: StatusLine[] = [];
		const j = await this.journal(app);
		if (j) {
			const who = j.preset ? `${j.device} · ${j.preset}` : j.device;
			lines.push({
				level: "info",
				text: `In place: ${who}, since ${clock(j.since)}`,
			});
		}
		const slots: string[] = [];
		const entries = await fs
			.readdir(this.dir(app), { withFileTypes: true })
			.catch(() => []);
		for (const e of entries) {
			if (!e.isDirectory() || e.name === LOCAL) continue;
			const meta = await this.readJson<SlotMeta>(
				this.dir(app, e.name, "meta.json"),
			);
			if (!meta) continue;
			const slot = decodeURIComponent(e.name);
			const held: string[] = [];
			for (const p of paths) {
				if (await exists(this.copyOf(app, slot, p)))
					held.push(path.basename(p));
			}
			const who = meta.preset ? `${meta.device} · ${meta.preset}` : meta.device;
			const what = held.join(", ") || "no copy of these paths yet";
			slots.push(`${who}: ${what} — saved ${stamp(meta.updated)}`);
		}
		for (const text of slots.sort()) lines.push({ level: "info", text });
		const note = await this.readJson<{ text: string; at: number }>(
			this.dir(app, "note.json"),
		);
		if (note)
			lines.push({ level: "warn", text: `${clock(note.at)} ${note.text}` });
		for (const p of paths) {
			if (!(await exists(p)))
				lines.push({
					level: "warn",
					text: `Can't reach ${p}. Check the path.`,
				});
		}
		return lines;
	}
}
