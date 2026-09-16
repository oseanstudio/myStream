// Quoting for the two places a path still becomes part of a command STRING: the `exeToken` the UI
// shows, and `close.ts`'s taskkill/pkill lines. Launch itself no longer builds a string — the host
// assembles the argv from the manifest template, so a ROM filename is one argument there.
//
//   - POSIX (`sh -c`): single-quote wrapping is *fully general* — inside single quotes every byte is
//     literal, and the one escape needed is the single quote itself (`'` → `'\''`). Nothing is ever
//     refused (a NUL can't appear in an argv anyway; we reject it defensively).
//   - Windows (`cmd.exe /c`): there is **no** fully-safe general quoting, so we double-quote AND
//     refuse a hostile-character list (`" % ! ^ & | < >` + control chars). A refused ROM is skipped
//     with a loud warning rather than risking command injection (design §6).

export type Os = "linux" | "windows";

/** The current host OS in this module's terms (macOS is not a punktfunk host, so anything non-win32 is POSIX). */
export const currentOs = (): Os =>
	process.platform === "win32" ? "windows" : "linux";

export type QuoteResult =
	| { ok: true; value: string }
	| { ok: false; reason: string };

/** POSIX single-quote escaping — total, never refuses (except an impossible embedded NUL). */
export const quotePosix = (s: string): QuoteResult => {
	if (s.includes("\0"))
		return { ok: false, reason: "path contains a NUL byte" };
	// Close the quote, emit an escaped literal quote, reopen: 'it'\''s' → it's
	return { ok: true, value: `'${s.replace(/'/g, "'\\''")}'` };
};

// `cmd.exe /c` metacharacters we cannot neutralise by quoting: env expansion (`%`), delayed
// expansion (`!`), the escape char (`^`), redirection/piping (`& | < >`), and the quote itself.
const WINDOWS_HOSTILE = /["%!^&|<>]/;

/** True if `s` contains any C0 control character (< 0x20) — refused on Windows command lines. */
const hasControlChar = (s: string): boolean => {
	for (let i = 0; i < s.length; i++) {
		if (s.charCodeAt(i) < 0x20) return true;
	}
	return false;
};

/**
 * Windows double-quoting with a hostile-name refusal list. Returns `{ok:false}` for any name that
 * `cmd.exe` could interpret — the caller skips that ROM and surfaces the reason.
 */
export const quoteWindows = (s: string): QuoteResult => {
	if (hasControlChar(s)) {
		return { ok: false, reason: "path contains control characters" };
	}
	const m = WINDOWS_HOSTILE.exec(s);
	if (m) {
		return {
			ok: false,
			reason: `path contains a character unsafe for cmd.exe (${JSON.stringify(m[0])})`,
		};
	}
	// A run of backslashes immediately before the closing quote must be doubled, or the CRT argv
	// parser reads `\"` as an escaped quote and the argument never terminates (MSDN "Parsing C
	// Command-Line Arguments"). Paths rarely end in `\`, but be correct anyway.
	const trailing = /\\+$/.exec(s);
	const body = trailing
		? s.slice(0, -trailing[0].length) + trailing[0].repeat(2)
		: s;
	return { ok: true, value: `"${body}"` };
};

/** The quoting function for a given host OS. */
export const quoteFor = (os: Os): ((s: string) => QuoteResult) =>
	os === "windows" ? quoteWindows : quotePosix;
