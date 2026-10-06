// The host's registry as hermir's catalog states it (`hermir catalog registry --json`), for tests
// that need what a platform is and which emulator plays it.
import type { RegistryPayload } from "@rom-manager/contract";
import { makeRegistry } from "../src/domain/registry.js";
import raw from "./fixtures/registry.json" with { type: "json" };

export const payload = raw as unknown as RegistryPayload;

/** The registry on a host with `present` installed. */
export const registryWith = (...present: string[]) =>
	makeRegistry(payload, present);

export const platform = (id: string, ...present: string[]) => {
	const p = registryWith(...present).platforms.get(id);
	if (!p) throw new Error(`no platform ${id}`);
	return p;
};
