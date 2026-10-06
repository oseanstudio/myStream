// The host's emulator registry (`GET /emulators/catalog`), as hermir's catalog states it: every
// platform with its names in each source's vocabulary, and every emulator by what it plays,
// saves and installs. The plugin keeps no copy of these facts; it reads them from the host.
import { Schema } from "effect";

export const RegistryFolder = Schema.Struct({
	markers: Schema.Array(Schema.String),
	launch: Schema.optional(Schema.Literals(["marker", "folder"])),
	max_depth: Schema.optional(Schema.Number),
	min_depth: Schema.optional(Schema.Number),
});

export const RegistryPlatform = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	short_name: Schema.optional(Schema.String),
	aliases: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	also: Schema.optional(Schema.Array(Schema.String)),
	extensions: Schema.Array(Schema.String),
	disc: Schema.optional(Schema.Boolean),
	folder: Schema.optional(RegistryFolder),
	emulators: Schema.Array(Schema.String),
});
export type RegistryPlatform = typeof RegistryPlatform.Type;

export const FirmwareNeed = Schema.Struct({
	any_of: Schema.Array(Schema.String),
	note: Schema.optional(Schema.String),
	optional: Schema.optional(Schema.Boolean),
});
export type FirmwareNeed = typeof FirmwareNeed.Type;

export const RegistryEmulator = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	platforms: Schema.Array(Schema.String),
	archives: Schema.optional(Schema.Boolean),
	offered: Schema.Boolean,
	no_install: Schema.optional(Schema.String),
	cores: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	saves: Schema.optional(Schema.Array(Schema.String)),
	content: Schema.optional(
		Schema.Record(Schema.String, Schema.Array(Schema.String)),
	),
	firmware: Schema.optional(Schema.Record(Schema.String, FirmwareNeed)),
});
export type RegistryEmulator = typeof RegistryEmulator.Type;

export const RegistryPayload = Schema.Struct({
	platforms: Schema.Array(RegistryPlatform),
	emulators: Schema.Array(RegistryEmulator),
});
export type RegistryPayload = typeof RegistryPayload.Type;
