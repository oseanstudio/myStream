// Parsing VirtualHere's `LIST` reply into devices.
//
// ⚠ The empty-listing shape below is verbatim from the M0 spike (client v6.0.2). The
// populated shape is written against VirtualHere's documented format ("Value in brackets =
// address") and is deliberately TOLERANT: we anchor on the address token, which is the one
// thing every verb consumes, and treat everything before it as the name. It has NOT yet been
// confirmed against a real shared device — that is owed on glass before M1 is called done.
//
// An empty listing looks like:
//
//   VirtualHere Client IPC, below are the available devices:
//   (Value in brackets = address, * = Auto-Use)
//
//
//   Auto-Find currently on
//   Auto-Use All currently off
//   ...
//
// A populated one nests devices under their server:
//
//   COUCH-DECK
//       --> DualSense Wireless Controller (couch-deck.11)
//     * --> Fanatec CSL DD (couch-deck.4) (In use by you)
import type { VhDevice } from "@virtualhere/contract";
import { ADDRESS_RE } from "@virtualhere/contract";

/** Trailing status the client appends to a device line. */
/**
 * The in-use suffix. VirtualHere writes it HYPHENATED ("In-use by you"); accept the spaced
 * form too rather than betting on one. Getting this wrong does not merely lose the field —
 * the suffix would be read as the address, the address check would fail, and the device
 * would vanish from the listing entirely.
 */
const IN_USE_RE = /\(In[- ]use by ([^)]*)\)\s*$/i;

/** Lines that are client state, not devices. `VirtualHere…` covers both the header
 *  ("VirtualHere Client IPC, below are…") and the running-as-a-service trailer, whose
 *  wording differs between client versions ("VirtualHere Client is…" / "VirtualHere is…"). */
const TRAILER_RE =
	/^(Auto-Find|Auto-Use|Reverse|VirtualHere\b|\(Value in brackets|\(Number in brackets)/i;

const stripDecoration = (s: string): string =>
	s
		// leading auto-use marker and tree arrow
		.replace(/^[\s*]*(-->)?\s*/, "")
		.trim();

/**
 * A server header: a non-indented, non-device line that is not a trailer. VirtualHere prints
 * the hub above its devices — `28 (labpc:7575)` — so we carry it onto each device beneath.
 * Note the hub's own address uses a COLON (`host:port`) where a device uses a dot
 * (`server.port`), which is what keeps the two apart.
 */
const isServerHeader = (raw: string): boolean =>
	raw.length > 0 && !/^\s/.test(raw) && !TRAILER_RE.test(raw);

/** `28 (labpc:7575)` → `28`. The hub's address is not part of its name. */
const serverName = (line: string): string =>
	line.replace(/\s*\([^()]*\)\s*$/, "").trim();

export const parseDeviceList = (reply: string): VhDevice[] => {
	const devices: VhDevice[] = [];
	let server: string | undefined;

	for (const raw of reply.split(/\r?\n/)) {
		const line = raw.trimEnd();
		if (line.trim() === "") continue;
		if (TRAILER_RE.test(line.trim())) continue;

		// The address is the last parenthesised token that looks like `server.port`.
		let rest = line;
		let inUseBy: string | undefined;
		const inUse = rest.match(IN_USE_RE);
		if (inUse) {
			inUseBy = inUse[1]?.trim();
			rest = rest.slice(0, inUse.index).trimEnd();
		}

		const addr = rest.match(/\(([^()]+)\)\s*$/);
		const address = addr?.[1]?.trim();
		if (address === undefined || !ADDRESS_RE.test(address)) {
			if (isServerHeader(line)) server = serverName(line) || undefined;
			continue;
		}

		const name = stripDecoration(rest.slice(0, addr?.index ?? rest.length));
		devices.push({
			address,
			name,
			...(server !== undefined ? { server } : {}),
			...(inUseBy !== undefined ? { inUseBy } : {}),
		});
	}

	return devices;
};

/**
 * Does this `LIST` reply come from a client that is NOT running as a service? VirtualHere
 * prints that as a trailer, and it matters: a client tied to a desktop session dies with it,
 * which presents to the user as random mid-session strands (design §12.3).
 */
export const listSaysNotAService = (reply: string): boolean =>
	/VirtualHere Client not running as a service/i.test(reply);
