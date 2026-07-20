// Mock-mode switches. Fixture-free ON PURPOSE: this module sits in the production
// import graph (client.ts reads apiModeAtom), so it must never pull in fixtures.
import { Atom } from "effect/unstable/reactivity";

export type ApiMode = "mock" | "live";

/** The fixture worlds the mock transport can serve (Storybook picks one per story). */
export type Scenario = "healthy" | "firstRun" | "syncing" | "errors";

/**
 * Dev defaults to the zero-host mock loop; `bun run dev:live` (VITE_API_MODE=live) and
 * production builds hit the real API. Storybook seeds this atom to "mock" per registry.
 */
export const defaultApiMode: ApiMode =
	import.meta.env.DEV && import.meta.env.VITE_API_MODE !== "live"
		? "mock"
		: "live";

// keepAlive: both atoms are read OUTSIDE the reactive graph (the mock transport does a
// request-time registry.get) — without it, a registry-seeded value on a page that never
// subscribes them is collected and the read falls back to the default.
export const apiModeAtom: Atom.Writable<ApiMode> = Atom.keepAlive(
	Atom.make<ApiMode>(defaultApiMode),
);

const SCENARIOS: ReadonlyArray<Scenario> = [
	"healthy",
	"firstRun",
	"syncing",
	"errors",
];

const isScenario = (value: unknown): value is Scenario =>
	SCENARIOS.includes(value as Scenario);

/** Dev knob: `VITE_MOCK_SCENARIO=firstRun bun run dev` starts in another world. */
const defaultScenario: Scenario = isScenario(import.meta.env.VITE_MOCK_SCENARIO)
	? import.meta.env.VITE_MOCK_SCENARIO
	: "healthy";

export const scenarioAtom: Atom.Writable<Scenario> = Atom.keepAlive(
	Atom.make<Scenario>(defaultScenario),
);
