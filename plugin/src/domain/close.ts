// "Close the emulator when the stream ends" (design §6, default off). We attach a per-title `prep`
// whose `undo` kills the emulator at session end so a fullscreen emulator doesn't squat the desktop
// after streaming. `do` is a no-op (prep requires one; `undo` is skipped when `do` fails, so the do
// must succeed). Best-effort by process image name / Flatpak app id — targeted PID tracking is a
// stretch item.

import * as nodePath from "node:path";
import type { DetectedEmulator } from "./emulators.js";
import { type Os, quoteFor } from "./quote.js";
import type { PrepStep } from "@punktfunk/plugin-kit/wire";

/** A command that always exits 0, for `prep.do`. */
const noop = (os: Os): string => (os === "windows" ? "cd ." : "true");

/**
 * A prep step that kills the emulator at session end, or `null` if we can't derive a safe kill target
 * (e.g. a detectionless custom emulator). Kill is by image name (`pkill -x` / `taskkill /IM`) or
 * `flatpak kill` — coarse but adequate for a single-session streaming box.
 */
export const killPrep = (
	det: DetectedEmulator | undefined,
	os: Os,
): PrepStep | null => {
	if (!det) return null;
	if (det.via === "flatpak" && det.appId) {
		return { do: noop(os), undo: `flatpak kill ${det.appId}` };
	}
	if (!det.exePath) return null;
	const image = nodePath.basename(det.exePath);
	if (os === "windows") {
		const q = quoteFor("windows")(image);
		if (!q.ok) return null;
		return { do: noop(os), undo: `taskkill /IM ${q.value} /F` };
	}
	const q = quoteFor("linux")(image);
	if (!q.ok) return null;
	return { do: noop(os), undo: `pkill -x ${q.value}` };
};
