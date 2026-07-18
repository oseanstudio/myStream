// The plugin-local REST/SSE API (design §9) — a pure `(Request) => Response | undefined` the UI talks
// to. Paths arrive prefix-stripped (the console proxy already removed `/plugin-ui/rom-manager`), so we
// match `/api/...` directly; a non-`/api` path returns `undefined` to fall through to the static SPA.
// The same router backs both the console-proxied server and the standalone fallback.

import { type RawConfig, resolveConfig } from "../config.js";
import { resolveEmulators } from "../emulators.js";
import type { Engine, EngineStatus } from "../engine/index.js";
import { resolvePlatforms } from "../platforms.js";
import { loadConfig, saveConfig } from "../state.js";

const json = (data: unknown, status = 200): Response =>
	Response.json(data, { status });

/** A Server-Sent-Events stream that pushes the engine status on every change (design §9 progress feed). */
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
			// Keep the connection warm through any buffering proxy.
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
				const resolved = resolveConfig(body);
				saveConfig(resolved);
				await engine.reconfigure();
				return json(resolved);
			}
			if (pathname === "/api/preview" && method === "GET") {
				return json(await engine.computeDry(false));
			}
			if (pathname === "/api/detect" && method === "POST") {
				return json(engine.detect(loadConfig(), true));
			}
			if (pathname === "/api/sync" && method === "POST") {
				const report = await engine.sync("ui");
				return report
					? json(report)
					: json({ error: "a sync is already running" }, 409);
			}
			if (pathname === "/api/platforms" && method === "GET") {
				return json([...resolvePlatforms(loadConfig().platforms).values()]);
			}
			if (pathname === "/api/emulators" && method === "GET") {
				const config = loadConfig();
				return json({
					defs: [...resolveEmulators(config.emulators).values()],
					detected: engine.detect(config, false),
				});
			}
			if (pathname === "/api/events" && method === "GET") {
				return sse(engine);
			}
			return json({ error: "not found" }, 404);
		} catch (e) {
			return json({ error: String(e) }, 500);
		}
	};
