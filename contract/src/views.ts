// What the page shows, as the plugin assembles it: one shape per screen, never the config file.
// The plugin is the only writer of `config.json`; the page changes it through the actions in
// api.ts. Nothing here is `undefined` on the wire (see domain.ts's trap): absent is `null`.
import { Schema } from "effect";
import { RommCollection } from "./config.js";

const Nullable = <S extends Schema.Top>(s: S) => Schema.NullOr(s);

/** Something that needs the person, with the one thing to do about it. */
export const Problem = Schema.Struct({
	id: Schema.String,
	/** `conflict`, `emulator`, `firmware`, `source`, `access`, `signin`, `scan`, `limit`, `sync`. */
	kind: Schema.String,
	/** One plain sentence. */
	text: Schema.String,
	/** The action's label, when there is one. */
	action: Nullable(Schema.String),
	/** What the action opens or does: `game:<id>`, `system:<id>`, `source:<id>`, `settings`, `install:<system>:<emulator>`. */
	target: Nullable(Schema.String),
});
export type Problem = typeof Problem.Type;

export const ActivityLine = Schema.Struct({
	at: Schema.Number,
	text: Schema.String,
	level: Schema.Literals(["info", "warn"]),
	game: Nullable(Schema.String),
});
export type ActivityLine = typeof ActivityLine.Type;

/** A sign-in waiting for approval in RomM. */
const SignIn = Schema.Struct({
	code: Schema.String,
	url: Schema.String,
	expiresAt: Schema.Number,
});

/** A folder or a RomM server, as the Sources page and Home show it. */
export const SourceView = Schema.Struct({
	/** `folder:<n>` or `server:<n>`. */
	id: Schema.String,
	kind: Schema.Literals(["folder", "server"]),
	/** The folder, or the server's address. */
	name: Schema.String,
	enabled: Schema.Boolean,
	games: Schema.Number,
	systems: Schema.Number,
	/** A folder: the one system it holds, or null for a library folder of system folders. */
	platform: Nullable(Schema.String),
	/** A server. */
	version: Nullable(Schema.String),
	signedIn: Schema.Boolean,
	user: Nullable(Schema.String),
	downloadFolder: Nullable(Schema.String),
	libraryFolder: Nullable(Schema.String),
	saves: Schema.Boolean,
	/** A server: each version of a game is listed, not one per game. */
	allVersions: Schema.Boolean,
	/** A server: the collections it lists from; empty is the whole library. */
	collections: Schema.Array(RommCollection),
	/** Games downloaded to this host, and their size. */
	onHost: Schema.Number,
	onHostBytes: Schema.Number,
	freeBytes: Nullable(Schema.Number),
	/** When it last listed, milliseconds. */
	listedAt: Nullable(Schema.Number),
	/** Its last failure, as one sentence. */
	error: Nullable(Schema.String),
	signIn: Nullable(SignIn),
	/** A server: the host's profiles besides the owner, each with the RomM account it syncs as. */
	accounts: Schema.Array(
		Schema.Struct({
			/** The profile id. */
			profile: Schema.String,
			name: Schema.String,
			signedIn: Schema.Boolean,
			user: Nullable(Schema.String),
			signIn: Nullable(SignIn),
			/** It plays on the owner's desktop, not a seat of its own. */
			shared: Schema.Boolean,
			/** The host no longer has this profile; only its sign-in is left. */
			gone: Schema.Boolean,
		}),
	),
});
export type SourceView = typeof SourceView.Type;

/** A collection on a server, to choose from. */
export const CollectionView = Schema.Struct({
	kind: RommCollection.fields.kind,
	id: Schema.Number,
	name: Schema.String,
	/** Every version counts here. */
	roms: Schema.Number,
});
export type CollectionView = typeof CollectionView.Type;

export const HomeView = Schema.Struct({
	problems: Schema.Array(Problem),
	sources: Schema.Array(SourceView),
	games: Schema.Number,
	systems: Schema.Number,
	syncing: Schema.Boolean,
	lastSync: Nullable(Schema.Number),
});
export type HomeView = typeof HomeView.Type;

/** `ready` to play; `missing` not downloaded yet; `downloading`; `skipped` with a reason; `hidden` by the person. */
export const GameState = Schema.Literals([
	"ready",
	"missing",
	"downloading",
	"skipped",
	"hidden",
]);
export type GameState = typeof GameState.Type;

export const GameRow = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	system: Schema.String,
	systemName: Schema.String,
	/** The source's id, `folder:<n>` or `server:<n>`. */
	source: Schema.String,
	state: GameState,
	reason: Nullable(Schema.String),
	bytes: Nullable(Schema.Number),
	cover: Nullable(Schema.String),
	conflicts: Schema.Number,
});
export type GameRow = typeof GameRow.Type;

export const GamesPage = Schema.Struct({
	total: Schema.Number,
	items: Schema.Array(GameRow),
	/** Every system and source present, for the filters. */
	systems: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			games: Schema.Number,
		}),
	),
	sources: Schema.Array(Schema.String),
	/** What keeps titles out of the library, as Home shows it too. */
	problems: Schema.Array(Problem),
});
export type GamesPage = typeof GamesPage.Type;

export const FileView = Schema.Struct({
	/** `game`, `update` or `dlc`. */
	kind: Schema.String,
	name: Schema.String,
	bytes: Schema.Number,
	here: Schema.Boolean,
});

export const SaveView = Schema.Struct({
	name: Schema.String,
	/** `save`, `memcard` or `state`. */
	kind: Schema.String,
	shared: Schema.Boolean,
	bytes: Schema.Number,
	/** Its newest change here, milliseconds. */
	changed: Schema.Number,
	/** When it last synced with the server, milliseconds. */
	synced: Nullable(Schema.Number),
	/** A conflict waiting for the person. */
	conflict: Nullable(Schema.String),
});
export type SaveView = typeof SaveView.Type;

export const GameView = Schema.Struct({
	game: GameRow,
	emulator: Schema.String,
	/** The emulators that play its system: id, name, a copy here. */
	emulators: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			here: Schema.Boolean,
		}),
	),
	/** The person's own choice for this game, when they made one. */
	chosen: Nullable(Schema.String),
	extraArgs: Nullable(Schema.String),
	files: Schema.Array(FileView),
	saves: Schema.Array(SaveView),
	/** Why saves don't sync for it, when they don't. */
	savesNote: Nullable(Schema.String),
	addonsNote: Nullable(Schema.String),
});
export type GameView = typeof GameView.Type;

export const SystemView = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	games: Schema.Number,
	emulator: Schema.String,
	/** The person picked it; otherwise the host's best. */
	chosen: Schema.Boolean,
	emulators: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			/** `managed`, `flatpak`, `native`, `portable`, or null without a copy. */
			copy: Nullable(Schema.String),
			offered: Schema.Boolean,
			/** The host's answer to an install this plugin asked for. */
			request: Nullable(Schema.String),
			noInstall: Nullable(Schema.String),
		}),
	),
	/** `ok`, `missing`, `wrong` or `none` (needs none). */
	firmware: Schema.String,
	firmwareNote: Nullable(Schema.String),
	saves: Schema.Boolean,
	/** Add-on kinds the emulator installs for this system. */
	addons: Schema.Array(Schema.String),
	core: Nullable(Schema.String),
	extraArgs: Nullable(Schema.String),
});
export type SystemView = typeof SystemView.Type;

export const SettingsView = Schema.Struct({
	watch: Schema.Boolean,
	/** The operator's own emulators. */
	custom: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			template: Schema.String,
			supportsArchives: Schema.Boolean,
		}),
	),
	paths: Schema.Struct({ config: Schema.String, cache: Schema.String }),
});
export type SettingsView = typeof SettingsView.Type;
