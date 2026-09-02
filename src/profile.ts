// RTSS keeps each profile as a plain INI under `<install>\Profiles`; `Global` is the one every
// title inherits. Only `[Framerate] Limit` and `LimitDenominator` are touched — every other
// line, and the file's CRLF, goes back byte for byte.

export interface Framerate {
	readonly limit: number;
	readonly denominator: number;
}

/** `Limit=0` is how RTSS spells "no cap". */
export const UNCAPPED: Framerate = { limit: 0, denominator: 1 };

/** The refresh in a wire mode string (`3840x2160@120` → 120). */
export const parseRefresh = (mode: string): number | undefined => {
	const m = /@(\d+(?:\.\d+)?)\s*$/.exec(mode);
	const hz = m?.[1] === undefined ? Number.NaN : Number(m[1]);
	return hz > 0 ? hz : undefined;
};

/** An integer cap stays `60/1`; a fractional one becomes `59990/1000`, the form RTSS's GUI writes. */
export const capFor = (hz: number, offset: number): Framerate => {
	const fps = hz + offset;
	if (!(fps > 0)) return UNCAPPED;
	return Number.isInteger(fps)
		? { limit: fps, denominator: 1 }
		: { limit: Math.round(fps * 1000), denominator: 1000 };
};

export const describe = (fr: Framerate): string =>
	fr.limit === 0 ? "no cap" : `${fr.limit / fr.denominator} fps`;

const SECTION = "[framerate]";
const isSection = (line: string) => line.startsWith("[");
const keyOf = (line: string): string | undefined => {
	const eq = line.indexOf("=");
	return eq < 0 ? undefined : line.slice(0, eq).trim().toLowerCase();
};

export const readFramerate = (text: string): Framerate => {
	let inSection = false;
	let limit = 0;
	let denominator = 1;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (isSection(line)) {
			inSection = line.toLowerCase() === SECTION;
			continue;
		}
		if (!inSection) continue;
		const key = keyOf(line);
		const value = Number.parseInt(line.slice(line.indexOf("=") + 1).trim(), 10);
		if (Number.isNaN(value)) continue;
		if (key === "limit") limit = value;
		else if (key === "limitdenominator") denominator = value;
	}
	return { limit, denominator: denominator > 0 ? denominator : 1 };
};

export const writeFramerate = (text: string, fr: Framerate): string => {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);
	// A file ending in a newline splits into a trailing "" — it goes back last so it stays one.
	const trailing = lines.at(-1) === "" ? lines.pop() : undefined;
	const out: string[] = [];
	let inSection = false;
	let seen = false;
	let wroteLimit = false;
	let wroteDenom = false;
	const fill = () => {
		if (!wroteLimit) out.push(`Limit=${fr.limit}`);
		if (!wroteDenom) out.push(`LimitDenominator=${fr.denominator}`);
		wroteLimit = true;
		wroteDenom = true;
	};
	for (const raw of lines) {
		const line = raw.trim();
		if (isSection(line)) {
			if (inSection) fill();
			inSection = line.toLowerCase() === SECTION;
			seen ||= inSection;
			out.push(raw);
			continue;
		}
		const key = inSection ? keyOf(line) : undefined;
		if (key === "limit") {
			out.push(`Limit=${fr.limit}`);
			wroteLimit = true;
		} else if (key === "limitdenominator") {
			out.push(`LimitDenominator=${fr.denominator}`);
			wroteDenom = true;
		} else out.push(raw);
	}
	if (!seen) out.push("[Framerate]");
	if (!seen || inSection) fill();
	if (trailing !== undefined) out.push(trailing);
	return out.join(eol);
};
