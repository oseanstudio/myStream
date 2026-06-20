"use client";

let installed = false;

/**
 * Reload once when a dynamic import of a route/chunk fails. This happens when a
 * client still running a *previous* build navigates after a new deploy has
 * replaced the hashed chunk files — the lazy import 404s with "Importing a
 * module script failed". Vite dispatches `vite:preloadError`; we reload so the
 * user picks up the fresh build instead of crashing.
 *
 * - No-op on the server (guards `window`).
 * - Idempotent — safe to call more than once; only the first registers.
 * - Time-guarded (`graceMs`, default 10s): if a chunk is genuinely missing the
 *   reload won't loop, but a later deploy in the same session can reload again.
 *
 * Call once at client startup, e.g. at module scope in the app's `router.tsx`.
 */
export function reloadOnStaleChunk(graceMs = 10_000): void {
	if (typeof window === "undefined" || installed) return;
	installed = true;
	window.addEventListener("vite:preloadError", () => {
		const KEY = "vite:preloadReloadedAt";
		const last = Number(sessionStorage.getItem(KEY) ?? 0);
		if (Date.now() - last < graceMs) return;
		sessionStorage.setItem(KEY, String(Date.now()));
		window.location.reload();
	});
}
