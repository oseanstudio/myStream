// The launch hold for a title on this host's own disk: the platform's firmware from a library
// folder's `bios/<system>` staged for the host, and the add-ons beside a folder game installed
// into its emulator. A local title has no server, so its saves stay where they are.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Config } from "@rom-manager/contract";
import { Effect } from "effect";
import type { Registry } from "../domain/registry.js";
import { libraryFolders } from "../domain/romm/library.js";
import type { Activity } from "./activity.js";
import type { HostEmulators } from "./host.js";
import { type CacheLike, installAddons, stageLocalBios } from "./romm.js";

export interface LocalDeps {
	readonly config: Effect.Effect<Config, unknown>;
	readonly cache: CacheLike;
	readonly registry: Effect.Effect<Registry, unknown>;
	readonly host: HostEmulators;
	readonly activity: Activity;
	readonly stateDir: string;
	readonly emulatorOf: (
		externalId: string,
		platform: string,
	) => Effect.Effect<string | undefined>;
}

const subdirs = (dir: string): string[] => {
	try {
		return fs
			.readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isDirectory())
			.map((e) => e.name);
	} catch {
		return [];
	}
};

/**
 * `bios/<system>` of every library folder, the folder named in any spelling the registry knows
 * for the system (`psx`, `ps1`), staged where the host takes firmware from.
 */
export const stageBios = (
	config: Pick<Config, "roots" | "sources">,
	registry: Registry,
	platform: string,
	stateDir: string,
): number =>
	stageLocalBios(
		libraryFolders(config).flatMap((lib) =>
			subdirs(path.join(lib, "bios"))
				.filter((name) => registry.find(name)?.id === platform)
				.map((name) => path.join(lib, "bios", name)),
		),
		path.join(stateDir, "firmware", platform),
	);

export const localHold = (app: string | null | undefined, deps: LocalDeps) =>
	Effect.gen(function* () {
		const c = yield* deps.cache.get;
		const externalId = app ? c.localIds?.[app] : undefined;
		if (!externalId) return;
		const registry = yield* deps.registry;
		const platform = registry.find(externalId.split("/")[0] ?? "");
		if (!platform) return;
		const config = yield* deps.config;
		yield* Effect.sync(() =>
			stageBios(config, registry, platform.id, deps.stateDir),
		);
		const emulator = yield* deps.emulatorOf(externalId, platform.id);
		const files = c.localAddons?.[externalId];
		if (emulator && files) {
			yield* installAddons(
				{
					externalId,
					title: externalId.split("/").pop() ?? externalId,
					emulator,
					platform: platform.id,
					files,
				},
				deps,
			);
		}
	}).pipe(Effect.catch(() => Effect.void));
