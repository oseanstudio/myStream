// The dev-only seam between the shipped data layer and the mock transport. client.ts reads
// this tiny module; mocks/http.ts registers itself here, and only main.tsx (behind
// `import.meta.env.DEV`) and Storybook import that, so production chunks carry no fixtures.
import type { Layer } from "effect";
import type { HttpClient } from "effect/unstable/http";
import type { Atom } from "effect/unstable/reactivity";

export type MockHttpLayerFactory = (
	get: Atom.AtomContext,
) => Layer.Layer<HttpClient.HttpClient>;

let registered: MockHttpLayerFactory | undefined;

export const registerMocks = (layer: MockHttpLayerFactory): void => {
	registered = layer;
};

/** The mock HttpClient layer, once mocks/http.ts has been imported. */
export const installedMockHttpLayer = (
	get: Atom.AtomContext,
): Layer.Layer<HttpClient.HttpClient> | undefined => registered?.(get);
