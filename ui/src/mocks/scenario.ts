// Mock-mode switches. Fixture-free on purpose: this module is in the production import graph
// (client.ts reads apiModeAtom), so it must never pull in fixtures.
import { Atom } from "effect/reactivity";

export type ApiMode = "mock" | "live";

/** The fixture worlds the mock transport serves (Storybook picks one per story). */
export const SCENARIOS = [
	"healthy",
	"firstRun",
	"serverAway",
	"conflict",
	"firmware",
	"downloading",
	"overLimit",
	"collections",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

/** Dev runs on fixtures; `bun run dev:live` (VITE_API_MODE=live) and builds hit the real API. */
export const defaultApiMode: ApiMode =
	import.meta.env.DEV && import.meta.env.VITE_API_MODE !== "live"
		? "mock"
		: "live";

// keepAlive: both are read outside the reactive graph (the mock transport reads them at request
// time); without it a seeded value on a page that never subscribes them is collected.
export const apiModeAtom: Atom.Writable<ApiMode> = Atom.keepAlive(
	Atom.make<ApiMode>(defaultApiMode),
);

const isScenario = (value: unknown): value is Scenario =>
	SCENARIOS.includes(value as Scenario);

/** `VITE_MOCK_SCENARIO=conflict bun run dev` starts in another world. */
export const scenarioAtom: Atom.Writable<Scenario> = Atom.keepAlive(
	Atom.make<Scenario>(
		isScenario(import.meta.env.VITE_MOCK_SCENARIO)
			? import.meta.env.VITE_MOCK_SCENARIO
			: "healthy",
	),
);
