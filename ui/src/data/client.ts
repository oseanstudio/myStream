// The one place the UI talks HTTP: a typed client + atom factory derived from the SHARED
// HttpApi contract via AtomHttpApi. No hand-mirrored types, no fetch calls in pages —
// endpoints, payloads and errors all flow from @virtualhere/contract.
import { resolvePluginBase } from "@punktfunk/plugin-kit/react";
import { VirtualHereApi } from "@virtualhere/contract";
import {
	FetchHttpClient,
	HttpClient,
	HttpClientRequest,
} from "effect/unstable/http";
import { AtomHttpApi } from "effect/unstable/reactivity";

/**
 * "/plugin-ui/<id>" behind the console proxy, "" in dev — Vite serves at "/", so relative
 * fetches hit the dev-server proxy.
 */
export const prefix = resolvePluginBase();

export class Api extends AtomHttpApi.Service<Api>()("VirtualHereApi", {
	api: VirtualHereApi,
	httpClient: () => FetchHttpClient.layer,
	// prependUrl("") breaks URL joining — only install the transform when proxied.
	...(prefix !== ""
		? {
				transformClient: HttpClient.mapRequest(
					HttpClientRequest.prependUrl(prefix),
				),
			}
		: {}),
}) {}
