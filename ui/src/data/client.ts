// The one place the UI talks HTTP: a typed client + atom factory derived from the
// SHARED HttpApi contract via AtomHttpApi. No hand-mirrored types, no fetch calls in
// pages — endpoints, payloads, and errors all flow from @rom-manager/contract.

import { resolvePluginBase } from "@punktfunk/plugin-kit/react";
import { RomManagerApi } from "@rom-manager/contract";
import {
	FetchHttpClient,
	HttpClient,
	HttpClientRequest,
} from "effect/unstable/http";
import { AtomHttpApi } from "effect/unstable/reactivity";
import { installedMockHttpLayer } from "@/mocks/register";
import { apiModeAtom } from "@/mocks/scenario";

/**
 * "/plugin-ui/<id>" behind the console proxy, "" in dev — Vite serves at "/", so
 * relative fetches hit the dev-server proxy (live mode) or the mock layer (mock mode).
 */
export const prefix = resolvePluginBase();

export class Api extends AtomHttpApi.Service<Api>()("RomApi", {
	api: RomManagerApi,
	// Mock mode swaps the transport UNDER the same typed client, so pages cannot tell
	// fixtures from a live host. The mock layer arrives via mocks/register (dev-only
	// import); if it is not installed we fall through to fetch — a loud, honest failure.
	httpClient: (get) => {
		if (get(apiModeAtom) === "mock") {
			const mock = installedMockHttpLayer(get);
			if (mock !== undefined) return mock;
		}
		return FetchHttpClient.layer;
	},
	// prependUrl("") breaks URL joining — only install the transform when proxied.
	...(prefix !== ""
		? {
				transformClient: HttpClient.mapRequest(
					HttpClientRequest.prependUrl(prefix),
				),
			}
		: {}),
}) {}
