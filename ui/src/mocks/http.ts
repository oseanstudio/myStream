// The mock transport: a full in-memory implementation of the RomManagerApi surface as
// an HttpClient layer, plus the SSE stand-in ticker. Importing this module REGISTERS
// both (see mocks/register.ts); only main.tsx (behind import.meta.env.DEV) and
// Storybook's preview import it, so production app chunks never contain fixtures.
import type { EngineStatus, RawConfig } from "@rom-manager/contract";
import { Duration, Effect, Layer } from "effect";
import {
	HttpClient,
	type HttpClientRequest,
	HttpClientResponse,
} from "effect/unstable/http";
import { Atom, type AtomRegistry } from "effect/unstable/reactivity";
import * as fx from "./fixtures";
import { registerMocks } from "./register";
import { type Scenario, scenarioAtom } from "./scenario";

/** PUT /api/config lands here so config edits round-trip within a registry.
 *  keepAlive: written/read outside the reactive graph — see mocks/scenario.ts. */
const mockRawConfigAtom = Atom.keepAlive(Atom.make<RawConfig | null>(null));

const currentRawConfig = (
	registry: AtomRegistry.AtomRegistry,
	scenario: Scenario,
): RawConfig => registry.get(mockRawConfigAtom) ?? fx.configFor(scenario);

const requestJson = (request: HttpClientRequest.HttpClientRequest): unknown => {
	const body = request.body;
	if (body._tag === "Uint8Array") {
		return JSON.parse(new TextDecoder().decode(body.body));
	}
	if (body._tag === "Raw") return body.body;
	return undefined;
};

export const mockHttpClientLayer = (
	get: Atom.AtomContext,
): Layer.Layer<HttpClient.HttpClient> => {
	const registry = get.registry;
	return Layer.succeed(HttpClient.HttpClient)(
		HttpClient.make((request, url) =>
			Effect.gen(function* () {
				// Real-ish latency so skeletons/spinners are honest in dev + Storybook.
				yield* Effect.sleep(Duration.millis(150 + Math.random() * 250));
				const scenario = registry.get(scenarioAtom);
				const json = (body: unknown, status = 200) =>
					HttpClientResponse.fromWeb(request, Response.json(body, { status }));

				switch (`${request.method} ${url.pathname}`) {
					case "GET /api/status":
						return json(fx.statusFor(scenario));

					case "GET /api/config":
						return json({ raw: currentRawConfig(registry, scenario) });

					case "PUT /api/config": {
						if (scenario === "errors") {
							return json(
								{
									_tag: "ConfigInvalid",
									issues: 'roots[1].platform: unknown platform id "n65"',
								},
								400,
							);
						}
						const raw = requestJson(request) as RawConfig;
						registry.set(mockRawConfigAtom, raw);
						return json({ raw });
					}

					case "GET /api/preview": {
						if (scenario === "errors") {
							return json(
								{
									_tag: "ScanFailed",
									message: "scan failed: /roms/n64: permission denied",
								},
								500,
							);
						}
						return json(
							fx.previewFor(scenario, currentRawConfig(registry, scenario)),
						);
					}

					case "GET /api/platforms":
						return json(fx.PLATFORMS);

					case "GET /api/emulators":
						return json(fx.emulatorsFor(scenario));

					case "POST /api/access": {
						const body = requestJson(request) as {
							paths?: string[];
						};
						return json({
							outcomes: (body.paths ?? []).map((path) => ({
								path,
								outcome: "pending",
							})),
						});
					}

					case "POST /api/detect": {
						if (scenario === "errors") {
							return json(
								{
									_tag: "DetectFailed",
									message: "detection failed: PATH probe timed out",
								},
								500,
							);
						}
						return json({
							...fx.emulatorsFor(scenario),
							detectedAt: Date.now(),
						});
					}

					case "POST /api/art/search": {
						// A believable picker needs believable ambiguity: the wrong-cover bug is
						// several plausible games for one term, so the mock returns several.
						const term =
							((requestJson(request) ?? {}) as { term?: string }).term ?? "";
						// firstRun has no SteamGridDB key, so the active provider is keyless
						// libretro — which has no searchable catalogue at all.
						if (scenario === "firstRun") {
							return json({ provider: null, candidates: [] });
						}
						// Distinct covers, and one candidate with none — the picker has to stay
						// aligned when a provider returns a game it has no art for.
						return json({
							provider: "steamgriddb",
							candidates: [
								{
									id: "steamgriddb:5407",
									name: term || "Unknown",
									thumb: fx.candidateThumb(term || "Unknown", 0),
								},
								{
									id: "steamgriddb:5408",
									name: `${term} II`,
									thumb: fx.candidateThumb(`${term} II`, 1),
								},
								{
									id: "steamgriddb:5409",
									name: `${term} (Remaster)`,
									thumb: fx.candidateThumb(`${term} (Remaster)`, 2),
								},
								{
									id: "steamgriddb:5410",
									name: `${term} (Prototype)`,
									thumb: null,
								},
							],
						});
					}

					case "POST /api/sync": {
						if (scenario === "syncing") {
							return json({ _tag: "SyncInProgress" }, 409);
						}
						return json(
							fx.reportFor(scenario, currentRawConfig(registry, scenario)),
						);
					}

					default:
						return json(
							{ error: `mock: unhandled ${request.method} ${url.pathname}` },
							404,
						);
				}
			}),
		),
	);
};

/** The SSE stand-in: cycles fixture frames (~2s steps) per the active scenario. */
export const mockStatusStreamAtom: Atom.Atom<EngineStatus | undefined> =
	Atom.make((get) => {
		const frames = fx.tickerFrames(get(scenarioAtom));
		if (frames.length > 1) {
			let i = 0;
			const timer = setInterval(() => {
				i += 1;
				get.setSelf(frames[i % frames.length]);
			}, 2000);
			get.addFinalizer(() => clearInterval(timer));
		}
		return frames[0];
	});

registerMocks({
	httpLayer: mockHttpClientLayer,
	statusStream: mockStatusStreamAtom,
});
