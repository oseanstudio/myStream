// The plugin-local REST/SSE API — a pure `(Request) => Response | undefined` the UI talks to. Paths
// arrive prefix-stripped (the console proxy already removed `/plugin-ui/playnite`), so we match
// `/api/...` directly; a non-`/api` path returns `undefined` to fall through to the static SPA. The
// same router backs both the console-proxied server and the standalone fallback.

import { type RawConfig, resolveConfig } from "../config.js";
import type { Engine, EngineStatus } from "../engine/index.js";
import { loadConfig, saveRawConfig } from "../state.js";

const json = (data: unknown, status = 200): Response =>
	Response.json(data, { status });

/** A Server-Sent-Events stream that pushes the engine status on every change. */
const sse = (engine: Engine): Response => {
	const enc = new TextEncoder();
	let unsubscribe = () => {};
	let ping: ReturnType<typeof setInterval> | undefined;
	const stream = new ReadableStream({
		start(controller) {
			const send = (status: EngineStatus) => {
				try {
					controller.enqueue(
						enc.encode(`event: status\ndata: ${JSON.stringify(status)}\n\n`),
					);
				} catch {
					// stream already closed
				}
			};
			send(engine.status());
			unsubscribe = engine.subscribe(send);
			ping = setInterval(() => {
				try {
					controller.enqueue(enc.encode(": ping\n\n"));
				} catch {
					// ignore
				}
			}, 15_000);
			(ping as { unref?: () => void }).unref?.();
		},
		cancel() {
			unsubscribe();
			if (ping) clearInterval(ping);
		},
	});
	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
			connection: "keep-alive",
		},
	});
};

/** Build the plugin-local API router bound to an engine. */
export const makeRouter =
	(engine: Engine) =>
	async (req: Request): Promise<Response | undefined> => {
		const { pathname } = new URL(req.url);
		const method = req.method;
		if (!pathname.startsWith("/api/")) return undefined; // static SPA handles it

		try {
			if (pathname === "/api/status" && method === "GET") {
				return json(engine.status());
			}
			if (pathname === "/api/config" && method === "GET") {
				return json(loadConfig());
			}
			if (pathname === "/api/config" && method === "PUT") {
				const body = (await req.json()) as RawConfig;
				// Persist the authored shape; re-resolve so the response echoes defaults.
				saveRawConfig(body);
				const resolved = resolveConfig(body);
				await engine.reconfigure();
				return json(resolved);
			}
			if (pathname === "/api/preview" && method === "GET") {
				return json(engine.computeDry());
			}
			if (pathname === "/api/sync" && method === "POST") {
				const report = await engine.sync("ui");
				return report ? json(report) : json({ status: engine.status() }, 200);
			}
			if (pathname === "/api/events" && method === "GET") {
				return sse(engine);
			}
			return json({ error: "not found" }, 404);
		} catch (e) {
			return json({ error: String(e) }, 500);
		}
	};
