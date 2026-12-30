// The one HttpApi contract — HttpApiBuilder implements it server-side, AtomHttpApi derives the
// UI's typed client + atoms from it. Resources, each with one writer: the page never sends the
// config file back, so two pages can never undo each other's change.

import { Schema } from "effect";
import {
	HttpApi,
	HttpApiEndpoint,
	HttpApiGroup,
	HttpApiSchema,
} from "effect/http-api";
import { RommCollection } from "./config.js";
import { EngineStatus, SyncReport } from "./domain.js";
import {
	ActionFailed,
	NotFound,
	SyncFailed,
	SyncInProgress,
} from "./errors.js";
import {
	ActivityLine,
	CollectionView,
	GamesPage,
	GameView,
	HomeView,
	SettingsView,
	SourceView,
	SystemView,
} from "./views.js";

const failed = ActionFailed.pipe(HttpApiSchema.status(400));
const missing = NotFound.pipe(HttpApiSchema.status(404));

/** A change to one game: hide it, or pick its emulator and arguments (`null` back to default). */
export const GamePatch = Schema.Struct({
	hidden: Schema.optional(Schema.Boolean),
	emulator: Schema.optional(Schema.NullOr(Schema.String)),
	extraArgs: Schema.optional(Schema.NullOr(Schema.String)),
	title: Schema.optional(Schema.NullOr(Schema.String)),
});

/** A change to one system's emulator choice (`null` back to the host's best). */
export const SystemPatch = Schema.Struct({
	emulator: Schema.optional(Schema.NullOr(Schema.String)),
	core: Schema.optional(Schema.NullOr(Schema.String)),
	extraArgs: Schema.optional(Schema.NullOr(Schema.String)),
});

/** A new source: a folder, or a server by its address. */
export const SourceNew = Schema.Struct({
	kind: Schema.Literals(["folder", "server"]),
	/** The folder, or the server's address. */
	value: Schema.String,
	platform: Schema.optional(Schema.NullOr(Schema.String)),
});

export const SourcePatch = Schema.Struct({
	enabled: Schema.optional(Schema.Boolean),
	platform: Schema.optional(Schema.NullOr(Schema.String)),
	downloadFolder: Schema.optional(Schema.NullOr(Schema.String)),
	libraryFolder: Schema.optional(Schema.NullOr(Schema.String)),
	saves: Schema.optional(Schema.Boolean),
	allVersions: Schema.optional(Schema.Boolean),
	collections: Schema.optional(Schema.Array(RommCollection)),
	/** A client API token pasted in; never read back. */
	token: Schema.optional(Schema.String),
});

export const SettingsPatch = Schema.Struct({
	watch: Schema.optional(Schema.Boolean),
	custom: Schema.optional(
		Schema.Array(
			Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				template: Schema.String,
				supportsArchives: Schema.Boolean,
			}),
		),
	),
});

export const Resolve = Schema.Struct({
	keep: Schema.Literals(["server", "host"]),
});

export const TestResult = Schema.Struct({
	ok: Schema.Boolean,
	version: Schema.NullOr(Schema.String),
	text: Schema.String,
});

const id = { id: Schema.String };
/** A server's source id and a profile id. */
const account = { id: Schema.String, profile: Schema.String };

export const RomManagerApi = HttpApi.make("rom-manager")
	.add(
		HttpApiGroup.make("home")
			.add(HttpApiEndpoint.get("get", "/api/home", { success: HomeView }))
			.add(
				HttpApiEndpoint.get("activity", "/api/activity", {
					query: { before: Schema.optional(Schema.String) },
					success: Schema.Array(ActivityLine),
				}),
			)
			.add(
				HttpApiEndpoint.get("status", "/api/status", { success: EngineStatus }),
			)
			.add(
				HttpApiEndpoint.post("sync", "/api/sync", {
					success: SyncReport,
					error: [
						SyncInProgress.pipe(HttpApiSchema.status(409)),
						SyncFailed.pipe(HttpApiSchema.status(500)),
					],
				}),
			),
	)
	.add(
		HttpApiGroup.make("games")
			.add(
				HttpApiEndpoint.get("list", "/api/games", {
					query: {
						q: Schema.optional(Schema.String),
						system: Schema.optional(Schema.String),
						source: Schema.optional(Schema.String),
						state: Schema.optional(Schema.String),
						offset: Schema.optional(Schema.String),
						limit: Schema.optional(Schema.String),
					},
					success: GamesPage,
				}),
			)
			.add(
				HttpApiEndpoint.get("get", "/api/games/:id", {
					params: id,
					success: GameView,
					error: missing,
				}),
			)
			.add(
				HttpApiEndpoint.patch("patch", "/api/games/:id", {
					params: id,
					payload: GamePatch,
					success: GameView,
					error: [missing, failed],
				}),
			)
			.add(
				HttpApiEndpoint.post("resolve", "/api/conflicts/:id/resolve", {
					params: id,
					payload: Resolve,
					error: [missing, failed],
				}),
			),
	)
	.add(
		HttpApiGroup.make("systems")
			.add(
				HttpApiEndpoint.get("list", "/api/systems", {
					success: Schema.Array(SystemView),
					error: failed,
				}),
			)
			.add(
				HttpApiEndpoint.get("platforms", "/api/platforms", {
					success: Schema.Array(
						Schema.Struct({ id: Schema.String, name: Schema.String }),
					),
					error: failed,
				}),
			)
			.add(
				HttpApiEndpoint.patch("patch", "/api/systems/:id", {
					params: id,
					payload: SystemPatch,
					success: SystemView,
					error: [missing, failed],
				}),
			)
			.add(
				HttpApiEndpoint.post("install", "/api/systems/:id/install", {
					params: id,
					payload: Schema.Struct({ emulator: Schema.String }),
					success: Schema.Struct({ outcome: Schema.String }),
					error: [missing, failed],
				}),
			),
	)
	.add(
		HttpApiGroup.make("sources")
			.add(
				HttpApiEndpoint.get("list", "/api/sources", {
					success: Schema.Array(SourceView),
				}),
			)
			.add(
				HttpApiEndpoint.post("add", "/api/sources", {
					payload: SourceNew,
					success: SourceView,
					error: failed,
				}),
			)
			.add(
				HttpApiEndpoint.patch("patch", "/api/sources/:id", {
					params: id,
					payload: SourcePatch,
					success: SourceView,
					error: [missing, failed],
				}),
			)
			.add(
				HttpApiEndpoint.delete("remove", "/api/sources/:id", {
					params: id,
					error: missing,
				}),
			)
			.add(
				HttpApiEndpoint.post("test", "/api/sources/:id/test", {
					params: id,
					success: TestResult,
					error: missing,
				}),
			)
			.add(
				HttpApiEndpoint.get("collections", "/api/sources/:id/collections", {
					params: id,
					success: Schema.Array(CollectionView),
					error: [missing, failed],
				}),
			)
			.add(
				HttpApiEndpoint.post("signIn", "/api/sources/:id/sign-in", {
					params: id,
					success: SourceView,
					error: [missing, failed],
				}),
			)
			.add(
				HttpApiEndpoint.post(
					"accountSignIn",
					"/api/sources/:id/accounts/:profile/sign-in",
					{ params: account, success: SourceView, error: [missing, failed] },
				),
			)
			.add(
				HttpApiEndpoint.delete(
					"accountSignOut",
					"/api/sources/:id/accounts/:profile",
					{ params: account, success: SourceView, error: [missing, failed] },
				),
			),
	)
	.add(
		HttpApiGroup.make("settings")
			.add(
				HttpApiEndpoint.get("get", "/api/settings", { success: SettingsView }),
			)
			.add(
				HttpApiEndpoint.patch("patch", "/api/settings", {
					payload: SettingsPatch,
					success: SettingsView,
					error: failed,
				}),
			),
	);

/** The live feeds — outside the HttpApi (no event-stream media type in httpapi). */
export const EVENTS_PATH = "/api/events";
export const EVENTS_EVENT = "status";
/** Each new activity line, `event: activity`. */
export const ACTIVITY_PATH = "/api/events/activity";
export const ACTIVITY_EVENT = "activity";
