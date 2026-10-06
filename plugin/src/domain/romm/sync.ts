// The pure half of keeping saves on a RomM server. Which side wins is RomM's call for a game's
// own saves (`/api/sync/negotiate`, paired on the ROM and the slot); this module says what to
// tell it. A save's slot is its unit name, the same on every host. Memory cards every game
// shares have no negotiation; their versions are compared here.
import type { HostUnit } from "../../services/host.js";
import type { ClientSave } from "./client.js";

/** Size, file count and newest change: moves whenever the save does. */
export const stampOf = (u: Pick<HostUnit, "size" | "files" | "modified">) =>
	`${u.size}:${u.files}:${u.modified}`;

/** What both sides last agreed on for one slot. */
export interface Anchor {
	/** The unit's stamp right after that sync. */
	readonly stamp: string;
	/** The server row's `updated_at` then. */
	readonly at: string;
	readonly md5: string;
}

/** A game's own save units: not states, not a card every game shares. */
export const ownSaves = (units: ReadonlyArray<HostUnit>) =>
	units.filter((u) => u.kind !== "state" && !u.shared);

/**
 * The unit as this host reports it. Unchanged since the last sync, it carries that sync's time,
 * so RomM sees no change on this side; changed, its own, and never earlier than just after that
 * sync, so a host clock behind the server's can't hide the change. A unit the emulator writes at
 * a game's first start that this host never synced is left out: it is that empty save, not
 * progress.
 */
export const report = (
	u: HostUnit,
	romId: number,
	emulator: string,
	anchor: Anchor | undefined,
	md5: string | undefined,
): ClientSave | undefined => {
	if (u.written_at_start && !anchor) return undefined;
	const same = anchor && anchor.stamp === stampOf(u);
	const hash = same ? anchor.md5 : md5;
	if (!hash) return undefined;
	return {
		rom_id: romId,
		file_name: u.name,
		slot: u.name,
		emulator,
		content_hash: hash,
		updated_at: same
			? anchor.at
			: new Date(
					Math.max(
						u.modified,
						anchor ? (Date.parse(anchor.at) || 0) + 1000 : 0,
					),
				).toISOString(),
		file_size_bytes: u.size,
	};
};

/**
 * RomM's verdict, checked against what this host last agreed on. Each upload is a new row on the
 * server and a device's sync time belongs to one row, so after another host's upload RomM falls
 * back to clocks: a download over a save that changed here, or an upload over a server copy that
 * moved since, is a conflict instead.
 */
export const guard = (
	action: "upload" | "download" | "conflict" | "no_op",
	p: {
		unit?: HostUnit;
		anchor?: Anchor;
		/** This host's MD5 of the unit, when known. */
		md5?: string;
		serverHash?: string | null;
		serverExists: boolean;
	},
): "upload" | "download" | "conflict" | "no_op" => {
	if (action === "download" && p.unit) {
		const changedHere = p.anchor
			? p.anchor.stamp !== stampOf(p.unit)
			: !p.unit.written_at_start && p.md5 !== p.serverHash;
		if (changedHere) return "conflict";
	}
	if (
		action === "upload" &&
		p.serverExists &&
		p.anchor &&
		p.serverHash &&
		p.serverHash !== p.anchor.md5
	) {
		return "conflict";
	}
	return action;
};

/** What a card's last sync agreed on. */
export interface CardAnchor {
	readonly version: number;
	readonly stamp: string;
}

/**
 * A shared memory card before a session. `pull` when the server has a version this host has not
 * seen and the card here is unchanged since the last one (or absent); `conflict` when both moved
 * or neither side was ever synced and both have one; else `nothing`.
 */
export const decideCardPull = (p: {
	local?: string;
	server?: number;
	anchor?: CardAnchor;
}): "pull" | "conflict" | "nothing" => {
	if (p.server === undefined || p.server === p.anchor?.version)
		return "nothing";
	if (p.local === undefined) return "pull";
	if (!p.anchor) return "conflict";
	return p.local === p.anchor.stamp ? "pull" : "conflict";
};

/** After a session that changed the card: `push` unless the server moved meanwhile. */
export const decideCardPush = (p: {
	server?: number;
	anchor?: CardAnchor;
}): "push" | "conflict" =>
	p.server === undefined || p.server === p.anchor?.version
		? "push"
		: "conflict";
