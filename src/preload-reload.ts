"use client";

let installed = false;

/**
 * Recover when a dynamic import of a route/chunk fails. This happens when a
 * client still running a *previous* build navigates after a new deploy has
 * replaced the hashed chunk files — the lazy import 404s with "Importing a
 * module script failed". Vite dispatches `vite:preloadError`; we do a full page
 * load so the user picks up the fresh build instead of crashing.
 *
 * Vite's preload helper wraps both the dependency preloads and the module import
 * itself (`baseModule().catch(handlePreloadError)`), so this fires before the
 * router ever sees the rejection — whatever router sits on top is irrelevant.
 *
 * Deliberately does NOT `preventDefault()` the event: it is `cancelable`, and
 * cancelling suppresses Vite's rethrow so the import resolves with `undefined`,
 * handing the caller a broken module instead of an error.
 *
 * - No-op on the server (guards `window`).
 * - Idempotent — safe to call more than once; only the first registers.
 * - Time-guarded (`graceMs`, default 10s): if a chunk is genuinely missing the
 *   reload won't loop, but a later deploy in the same session can reload again.
 *
 * @param graceMs How long to wait before a second reload is allowed.
 * @param resolveTarget Optional. Return the URL the app was navigating to, and
 *   the recovery lands there instead of reloading in place — so the click that
 *   tripped this still reaches the page the user asked for. Called at event
 *   time, inside the guard, so it can read live router state. Return
 *   `null`/`undefined` (or throw) to fall back to reloading the current page.
 *   Routers usually expose an origin-relative href, which is what
 *   `location.href` expects; a localized app should return an absolute URL.
 *
 * Call once at client startup, e.g. at module scope in the app's `router.tsx`.
 */
export function reloadOnStaleChunk(
	graceMs = 10_000,
	resolveTarget?: () => string | null | undefined,
): void {
	if (typeof window === "undefined" || installed) return;
	installed = true;
	window.addEventListener("vite:preloadError", () => {
		const KEY = "vite:preloadReloadedAt";
		try {
			const last = Number(sessionStorage.getItem(KEY) ?? 0);
			if (Date.now() - last < graceMs) return;
			sessionStorage.setItem(KEY, String(Date.now()));
		} catch {
			// Storage can be blocked outright (private mode, cookie policy) and then
			// even reading it throws. Losing the loop guard is survivable; letting the
			// throw escape would leave the tab on the dead page this exists to fix.
		}

		let target: string | null | undefined;
		try {
			target = resolveTarget?.();
		} catch {
			target = null;
		}

		if (target) window.location.href = target;
		else window.location.reload();
	});
}
