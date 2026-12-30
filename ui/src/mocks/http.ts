// The mock transport: the whole RomManagerApi over an in-memory world, as an HttpClient layer.
// Importing this module registers it (see register.ts); only main.tsx (dev) and Storybook do.
import type { SourceView } from "@rom-manager/contract";
import { Duration, Effect, Layer } from "effect";
import {
	HttpClient,
	type HttpClientRequest,
	HttpClientResponse,
} from "effect/http";
import { Atom, type AtomRegistry } from "effect/reactivity";
import { gameViewOf, problemsOf, type World, worldFor } from "./fixtures";
import { registerMocks } from "./register";
import { scenarioAtom } from "./scenario";

/** The world actions change, per registry; a new scenario starts a fresh one. */
const worldAtom = Atom.keepAlive(Atom.make<World | null>(null));

const worldOf = (registry: AtomRegistry.AtomRegistry): World => {
	const scenario = registry.get(scenarioAtom);
	const w = registry.get(worldAtom);
	if (w && w.scenario === scenario) return w;
	const fresh = worldFor(scenario);
	registry.set(worldAtom, fresh);
	return fresh;
};

// biome-ignore lint/suspicious/noExplicitAny: each route casts the body it expects
const body = (request: HttpClientRequest.HttpClientRequest): any => {
	const b = request.body;
	if (b._tag === "Uint8Array")
		return JSON.parse(new TextDecoder().decode(b.body));
	if (b._tag === "Raw") return b.body;
	return {};
};

const PLATFORMS = [
	["3do", "3DO"],
	["gba", "Game Boy Advance"],
	["gb", "Game Boy"],
	["gc", "GameCube"],
	["genesis", "Mega Drive"],
	["n64", "Nintendo 64"],
	["nds", "Nintendo DS"],
	["psx", "PlayStation"],
	["ps2", "PlayStation 2"],
	["ps3", "PlayStation 3"],
	["snes", "Super Nintendo"],
	["switch", "Nintendo Switch"],
].map(([id, name]) => ({ id, name }));

const sourceView = (w: World, s: SourceView): SourceView => {
	const mine = w.games.filter(
		(g) => g.source === s.id && g.state !== "skipped",
	);
	return {
		...s,
		games: mine.length,
		systems: new Set(mine.map((g) => g.system)).size,
	};
};

export const mockHttpClientLayer = (
	get: Atom.AtomContext,
): Layer.Layer<HttpClient.HttpClient> => {
	const registry = get.registry;
	return Layer.succeed(HttpClient.HttpClient)(
		HttpClient.make((request, url) =>
			Effect.gen(function* () {
				// Real-ish latency so skeletons and spinners are honest.
				yield* Effect.sleep(Duration.millis(120 + Math.random() * 200));
				const w = worldOf(registry);
				const json = (b: unknown, status = 200) =>
					HttpClientResponse.fromWeb(
						request,
						b === undefined
							? new Response(null, { status: 204 })
							: Response.json(b, { status }),
					);
				const missing = (what: string) => json({ _tag: "NotFound", what }, 404);
				const path = url.pathname;
				const m = (re: RegExp) => re.exec(path);
				const method = request.method;

				if (method === "GET" && path === "/api/home")
					return json({
						problems: problemsOf(w),
						sources: w.sources.map((s) => sourceView(w, s)),
						games: w.games.filter(
							(g) => g.state !== "skipped" && g.state !== "hidden",
						).length,
						systems: new Set(w.games.map((g) => g.system)).size,
						syncing: false,
						lastSync: w.lastSync,
					});
				if (method === "GET" && path === "/api/activity")
					return json(w.activity);
				if (method === "GET" && path === "/api/status")
					return json({
						rootsConfigured: w.sources.length,
						os: "linux",
						syncing: false,
						lastSync: null,
						lastReport: null,
						detectedAt: null,
						paths: {
							dir: "/s",
							config: w.settings.paths.config,
							cache: w.settings.paths.cache,
						},
					});
				if (method === "POST" && path === "/api/sync") {
					w.lastSync = Date.now();
					return json({
						considered: w.games.length,
						included: w.games.filter((g) => g.state !== "skipped").length,
						skipped: [],
						excluded: [],
						warnings: [],
						truncated: 0,
						perPlatform: {},
						overWarn: false,
					});
				}

				if (method === "GET" && path === "/api/games") {
					const q = url.searchParams;
					const text = q.get("q")?.toLowerCase();
					const rows = w.games
						.filter((g) => !text || g.title.toLowerCase().includes(text))
						.filter((g) => !q.get("system") || g.system === q.get("system"))
						.filter((g) => !q.get("source") || g.source === q.get("source"))
						.filter((g) => !q.get("state") || g.state === q.get("state"))
						.sort((a, b) => a.title.localeCompare(b.title));
					const systems = new Map<
						string,
						{ id: string; name: string; games: number }
					>();
					for (const g of w.games) {
						const s = systems.get(g.system) ?? {
							id: g.system,
							name: g.systemName,
							games: 0,
						};
						s.games++;
						systems.set(g.system, s);
					}
					return json({
						total: rows.length,
						items: rows.slice(0, Number(q.get("limit") ?? 100)),
						systems: [...systems.values()].sort((a, b) =>
							a.name.localeCompare(b.name),
						),
						sources: [...new Set(w.games.map((g) => g.source))],
						problems: w.notices,
					});
				}
				const gm = m(/^\/api\/games\/(.+)$/);
				if (gm) {
					const id = decodeURIComponent(gm[1] ?? "");
					const g = w.games.find((x) => x.id === id);
					if (!g) return missing("game");
					if (method === "PATCH") {
						const p = body(request) as {
							hidden?: boolean;
							emulator?: string | null;
							extraArgs?: string | null;
						};
						if (p.hidden !== undefined) g.state = p.hidden ? "hidden" : "ready";
						const c = { ...w.choices[id] };
						if (p.emulator !== undefined) c.emulator = p.emulator ?? undefined;
						if (p.extraArgs !== undefined)
							c.extraArgs = p.extraArgs ?? undefined;
						w.choices[id] = c;
					}
					return json(gameViewOf(w, g));
				}
				const cm = m(/^\/api\/conflicts\/(.+)\/resolve$/);
				if (cm && method === "POST") {
					for (const [id, saves] of Object.entries(w.saves)) {
						w.saves[id] = saves.map((s) =>
							s.conflict === cm[1]
								? { ...s, conflict: null, synced: Date.now() }
								: s,
						);
						const g = w.games.find((x) => x.id === id);
						if (g) g.conflicts = 0;
					}
					return json(undefined);
				}

				if (method === "GET" && path === "/api/systems") return json(w.systems);
				if (method === "GET" && path === "/api/platforms")
					return json(PLATFORMS);
				const sm = m(/^\/api\/systems\/([^/]+)(\/install)?$/);
				if (sm) {
					const s = w.systems.find((x) => x.id === sm[1]);
					if (!s) return missing("system");
					if (sm[2]) {
						const { emulator } = body(request) as { emulator: string };
						s.emulators = s.emulators.map((e) =>
							e.id === emulator ? { ...e, request: "pending" } : e,
						);
						s.emulator = emulator;
						return json({ outcome: "pending" });
					}
					const p = body(request) as {
						emulator?: string | null;
						extraArgs?: string | null;
					};
					if (p.emulator !== undefined) {
						s.chosen = p.emulator !== null;
						s.emulator =
							p.emulator ??
							s.emulators.find((e) => e.copy)?.id ??
							s.emulators[0]?.id ??
							"";
					}
					if (p.extraArgs !== undefined) s.extraArgs = p.extraArgs;
					return json(s);
				}

				if (path === "/api/sources" && method === "GET")
					return json(w.sources.map((s) => sourceView(w, s)));
				if (path === "/api/sources" && method === "POST") {
					const p = body(request) as {
						kind: "folder" | "server";
						value: string;
						platform?: string | null;
					};
					const n = w.sources.filter((s) => s.kind === p.kind).length;
					const s: SourceView = {
						id: `${p.kind}:${n}`,
						kind: p.kind,
						name: p.value,
						enabled: true,
						games: 0,
						systems: 0,
						platform: p.platform ?? null,
						version: p.kind === "server" ? "5.3.1" : null,
						signedIn: p.kind === "folder",
						user: null,
						downloadFolder: null,
						libraryFolder: null,
						saves: p.kind === "server",
						allVersions: false,
						collections: [],
						onHost: 0,
						onHostBytes: 0,
						freeBytes: null,
						listedAt: null,
						error: null,
						signIn: null,
						accounts: [],
					};
					w.sources.push(s);
					return json(s);
				}
				const acm = m(
					/^\/api\/sources\/([^/]+)\/accounts\/([^/]+)(\/sign-in)?$/,
				);
				if (acm) {
					const s = w.sources.find(
						(x) => x.id === decodeURIComponent(acm[1] ?? ""),
					);
					if (!s) return missing("source");
					const profile = decodeURIComponent(acm[2] ?? "");
					const set = (p: Partial<SourceView["accounts"][number]>) => {
						s.accounts = s.accounts.map((a) =>
							a.profile === profile ? { ...a, ...p } : a,
						);
					};
					if (acm[3]) {
						set({
							signIn: {
								code: "R2D2-C3PO",
								url: `${s.name}/device?code=R2D2-C3PO`,
								expiresAt: Date.now() + 600_000,
							},
						});
						// Approved in RomM a few seconds later.
						setTimeout(
							() => set({ signIn: null, signedIn: true, user: profile }),
							6000,
						);
					} else set({ signedIn: false, user: null });
					return json(sourceView(w, s));
				}
				const srcm = m(
					/^\/api\/sources\/([^/]+)(\/test|\/sign-in|\/collections)?$/,
				);
				if (srcm) {
					const id = decodeURIComponent(srcm[1] ?? "");
					const s = w.sources.find((x) => x.id === id);
					if (!s) return missing("source");
					if (srcm[2] === "/collections")
						return s.error
							? json({ _tag: "ActionFailed", message: s.error }, 400)
							: json(w.collections);
					if (srcm[2] === "/test")
						return json(
							s.error
								? {
										ok: false,
										version: null,
										text: "RomM didn't answer. Check that the server is running.",
									}
								: {
										ok: true,
										version: s.version,
										text: `RomM ${s.version ?? ""} answered.`,
									},
						);
					if (srcm[2] === "/sign-in") {
						s.signIn = {
							code: "K7QX-2M4P",
							url: `${s.name}/device?code=K7QX-2M4P`,
							expiresAt: Date.now() + 600_000,
						};
						// Approved in RomM a few seconds later.
						setTimeout(() => {
							s.signIn = null;
							s.signedIn = true;
							s.user = "player";
						}, 6000);
						return json(s);
					}
					if (method === "DELETE") {
						w.sources = w.sources.filter((x) => x !== s);
						w.games = w.games.filter((g) => g.source !== id);
						return json(undefined);
					}
					const p = body(request) as Partial<SourceView> & { token?: string };
					const { token, ...rest } = p;
					Object.assign(s, rest, token ? { signedIn: true } : {});
					return json(sourceView(w, s));
				}

				if (path === "/api/settings") {
					if (method === "PATCH") {
						const p = body(request) as Partial<World["settings"]>;
						w.settings = { ...w.settings, ...p };
					}
					return json(w.settings);
				}

				return json({ error: `mock: unhandled ${method} ${path}` }, 404);
			}),
		),
	);
};

registerMocks(mockHttpClientLayer);
