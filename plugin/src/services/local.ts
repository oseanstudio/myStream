// The launch hold for a title on this host's own disk: the platform's firmware from a library
// folder's `bios/<system>` staged for the host, and the add-ons beside a folder game installed
// into its emulator. A local title has no server, so its saves stay where they are. A library on
// a network folder is read through the host, its files copied into the plugin's state first.
import * as path from "node:path";
import { type FolderFs, localFolder } from "@punktfunk/plugin-kit";
import type { Config } from "@rom-manager/contract";
import { Effect } from "effect";
import type { Registry } from "../domain/registry.js";
import { libraryFolders } from "../domain/romm/library.js";
import type { Activity } from "./activity.js";
import { copyIn, hostReadable } from "./folders.js";
import type { HostEmulators } from "./host.js";
import { type CacheLike, installAddons } from "./romm.js";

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
	/** The way to a configured folder; the plugin's own disk by default. */
	readonly folderOf?: (path: string) => FolderFs;
}

/**
 * The files of `bios/<system>` in every library folder, the folder named in any spelling the
 * registry knows for the system (`psx`, `ps1`), copied where the host takes firmware from.
 */
export const stageBios = (
	config: Pick<Config, "roots" | "sources">,
	registry: Registry,
	platform: string,
	stateDir: string,
	folderOf: (path: string) => FolderFs = () => localFolder(),
): Effect.Effect<number> =>
	Effect.gen(function* () {
		const dest = path.join(stateDir, "firmware", platform);
		let n = 0;
		for (const lib of libraryFolders(config)) {
			const bios = path.join(lib, "bios");
			const folder = folderOf(bios);
			const listed = yield* folder
				.tree(bios, 2)
				.pipe(Effect.orElseSucceed(() => ({ entries: [] })));
			for (const e of listed.entries) {
				const [system = "", name, ...below] = e.path.split("/");
				if (e.dir || !name || below.length > 0) continue;
				if (registry.find(system)?.id !== platform) continue;
				const copied = yield* copyIn(
					folder,
					path.join(bios, system, name),
					e.size,
					path.join(dest, name),
				).pipe(
					Effect.as(1),
					Effect.orElseSucceed(() => 0),
				);
				n += copied;
			}
		}
		return n;
	});

export const localHold = (app: string | null | undefined, deps: LocalDeps) =>
	Effect.gen(function* () {
		const c = yield* deps.cache.get;
		const externalId = app ? c.localIds?.[app] : undefined;
		if (!externalId) return;
		const registry = yield* deps.registry;
		const platform = registry.find(externalId.split("/")[0] ?? "");
		if (!platform) return;
		const config = yield* deps.config;
		const folderOf = deps.folderOf ?? (() => localFolder());
		yield* stageBios(config, registry, platform.id, deps.stateDir, folderOf);
		const emulator = yield* deps.emulatorOf(externalId, platform.id);
		const files = c.localAddons?.[externalId];
		if (emulator && files) {
			yield* installAddons(
				{
					externalId,
					title: externalId.split("/").pop() ?? externalId,
					emulator,
					platform: platform.id,
					files: yield* hostReadable(files, folderOf, deps.stateDir),
				},
				deps,
			);
		}
	}).pipe(Effect.catch(() => Effect.void));
