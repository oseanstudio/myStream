// The dev-only seam between the always-shipped data layer and the mock transport.
// client.ts/atoms.ts reference THIS module (tiny, fixture-free); mocks/http.ts calls
// `registerMocks` at import time and is only ever imported by main.tsx behind
// `import.meta.env.DEV` and by Storybook's preview — so production app chunks stay
// free of fixture code without any conditional imports in the data layer.
import type { EngineStatus } from "@rom-manager/contract";
import type { Layer } from "effect";
import type { HttpClient } from "effect/unstable/http";
import type { Atom } from "effect/unstable/reactivity";

export type MockHttpLayerFactory = (
	get: Atom.AtomContext,
) => Layer.Layer<HttpClient.HttpClient>;

type Registered = {
	readonly httpLayer: MockHttpLayerFactory;
	readonly statusStream: Atom.Atom<EngineStatus | undefined>;
};

let registered: Registered | undefined;

export const registerMocks = (mocks: Registered): void => {
	registered = mocks;
};

/** The mock HttpClient layer, when mocks/http.ts has been imported. */
export const installedMockHttpLayer = (
	get: Atom.AtomContext,
): Layer.Layer<HttpClient.HttpClient> | undefined => registered?.httpLayer(get);

/** The mock status ticker (the SSE stand-in), when mocks/http.ts has been imported. */
export const installedMockStatusStream = ():
	| Atom.Atom<EngineStatus | undefined>
	| undefined => registered?.statusStream;
