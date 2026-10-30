// The host's emulator routes, typed. Everything about an emulator — what it plays, where it keeps
// saves, how it takes an update — is answered there, by hermir. Files cross the sandbox through
// this plugin's own state folder, named by a path relative to it: the host mounts that folder
// somewhere the sandbox does not.
import type { HostClient } from "@punktfunk/plugin-kit";
import { RegistryPayload } from "@rom-manager/contract";
import { Effect, Schema } from "effect";
import {
	type DetectedEmulator,
	detectedFromHost,
} from "../domain/emulators.js";

type Host = HostClient["Service"];

export type SaveKind = "save" | "memcard" | "state";

/** One save unit on the host's copy of an emulator. */
export interface HostUnit {
	readonly kind: SaveKind;
	readonly name: string;
	readonly shared?: boolean;
	readonly written_at_start?: boolean;
	readonly size: number;
	readonly files: number;
	readonly modified: number;
}

export interface ExportedUnit {
	readonly kind: SaveKind;
	readonly name: string;
	/** Relative to this plugin's state folder. */
	readonly file: string;
	readonly size: number;
	readonly md5: string;
}

export interface Step {
	readonly name?: string;
	readonly target?: string;
	readonly source?: string;
	readonly outcome: string;
	readonly note?: string;
}

export interface FirmwareFile {
	readonly name: string;
	readonly md5: string;
	readonly known?: boolean;
}

/** One platform's firmware on the host's best copy, as `GET /emulators/{id}/firmware` answers. */
export interface FirmwareStatus {
	readonly platform: string;
	readonly ok: boolean;
	readonly note?: string;
	readonly optional: boolean;
	readonly any_of: ReadonlyArray<string>;
	readonly found: ReadonlyArray<FirmwareFile>;
}

const decodeRegistry = Schema.decodeUnknownEffect(RegistryPayload);
const enc = encodeURIComponent;
const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
/** `profile=<id>`: the route answers for that person's seat. Without it, for the owner's copies. */
const who = (profile: string | undefined, sep: "?" | "&") =>
	profile ? `${sep}profile=${enc(profile)}` : "";

/** The routes, over one host connection. */
export const makeHostEmulators = (host: Host) => ({
	registry: host
		.request("GET", "/emulators/catalog")
		.pipe(Effect.flatMap((v) => decodeRegistry(v))),

	/** The copies the host has, one per emulator; none when the host does not answer. */
	detected: host.request("GET", "/emulators").pipe(
		Effect.map((v): DetectedEmulator[] => detectedFromHost(v)),
		Effect.catch(() => Effect.succeed([] as DetectedEmulator[])),
	),

	units: (
		emulator: string,
		platform: string,
		game?: string,
		profile?: string,
	) =>
		host
			.request(
				"GET",
				`/emulators/${enc(emulator)}/saves?platform=${enc(platform)}${game ? `&game=${enc(game)}` : ""}${who(profile, "&")}`,
			)
			.pipe(Effect.map((v) => asArray<HostUnit>(v))),

	exportUnits: (
		emulator: string,
		body: {
			platform: string;
			game?: string;
			units: ReadonlyArray<{ kind: SaveKind; name: string }>;
			dir: string;
		},
		profile?: string,
	) =>
		host
			.request(
				"POST",
				`/emulators/${enc(emulator)}/saves/export${who(profile, "?")}`,
				body,
			)
			.pipe(Effect.map((v) => asArray<ExportedUnit>(v))),

	importUnits: (
		emulator: string,
		body: {
			platform: string;
			game?: string;
			units: ReadonlyArray<{ kind: SaveKind; name: string; file: string }>;
			others: ReadonlyArray<string>;
		},
		profile?: string,
	) =>
		host
			.request(
				"POST",
				`/emulators/${enc(emulator)}/saves/import${who(profile, "?")}`,
				body,
			)
			.pipe(Effect.map((v) => asArray<Step>(v))),

	installContent: (
		emulator: string,
		body: {
			platform: string;
			kind: "update" | "dlc";
			files: ReadonlyArray<string>;
		},
	) =>
		host
			.request("POST", `/emulators/${enc(emulator)}/content`, body)
			.pipe(Effect.map((v) => asArray<Step>(v))),

	firmware: (emulator: string, platform: string, profile?: string) =>
		host
			.request(
				"GET",
				`/emulators/${enc(emulator)}/firmware?platform=${enc(platform)}${who(profile, "&")}`,
			)
			.pipe(
				Effect.map((v) =>
					v && typeof v === "object" ? (v as FirmwareStatus) : undefined,
				),
			),
});

export type HostEmulators = ReturnType<typeof makeHostEmulators>;
