// The sources as the page changes them: one folder or server at a time, through the config
// service, so nothing else in the file moves. A RomM sign-in waits for its approval here and
// stores the token and the device it brings, the source's own or a person's under `accounts`;
// the token never goes back to the page.
import * as os from "node:os";
import type { ConfigService } from "@punktfunk/plugin-kit";
import type { RawConfig, RomConfigSchema } from "@rom-manager/contract";
import { Effect } from "effect";
import {
	baseUrl,
	type DeviceCode,
	deviceSignIn,
	type Fetch,
	makeClient,
	RommError,
	serverKey,
} from "../domain/romm/client.js";
import type { Activity } from "./activity.js";
import type { Profile } from "./saves.js";

type Raw = NonNullable<RawConfig>;
type RawSource = NonNullable<Raw["sources"]>[number];
type RawRoot = NonNullable<Raw["roots"]>[number];
type RawAccount = NonNullable<RawSource["accounts"]>[string];

/** What RomM lists this host as: one device per person who syncs there. */
export const deviceName = (profile?: Profile) =>
	`punktfunk on ${os.hostname()}${profile ? ` — ${profile.name}` : ""}`;

export type Config = ConfigService<typeof RomConfigSchema>;

/** `folder:<n>` or `server:<n>`. */
export const parseId = (
	id: string,
): { kind: "folder" | "server"; n: number } | undefined => {
	const m = /^(folder|server):(\d+)$/.exec(id);
	return m?.[1] && m[2]
		? { kind: m[1] as "folder" | "server", n: Number(m[2]) }
		: undefined;
};

/** Reads, changes and saves the raw config; `f` returns the new raw shape. */
export const edit = (config: Config, f: (raw: Raw) => Raw) =>
	config.loadRaw.pipe(
		Effect.map((raw) => f((raw ?? {}) as Raw)),
		Effect.flatMap((next) => config.saveRaw(next)),
	);

/** One server's source in the raw config, changed. */
export const patchServer = (
	config: Config,
	key: string,
	patch: Partial<RawSource>,
) =>
	edit(config, (raw) => ({
		...raw,
		sources: (raw.sources ?? []).map((s) => {
			const b = baseUrl(s.url);
			return b && serverKey(b) === key ? { ...s, ...patch } : s;
		}),
	}));

/** One person's account on a server, changed; `null` signs them out. */
export const patchAccount = (
	config: Config,
	key: string,
	profileId: string,
	patch: Partial<RawAccount> | null,
) =>
	edit(config, (raw) => ({
		...raw,
		sources: (raw.sources ?? []).map((s) => {
			const b = baseUrl(s.url);
			if (!b || serverKey(b) !== key) return s;
			const { [profileId]: was, ...rest } = s.accounts ?? {};
			return {
				...s,
				accounts: patch
					? { ...rest, [profileId]: { token: "", ...was, ...patch } }
					: rest,
			};
		}),
	}));

export const addFolder = (
	raw: Raw,
	dir: string,
	platform: string | null,
): Raw => ({
	...raw,
	roots: [
		...(raw.roots ?? []),
		{ dir, ...(platform ? { platform } : {}) } satisfies RawRoot,
	],
});

export const addServer = (raw: Raw, url: string): Raw => ({
	...raw,
	sources: [
		...(raw.sources ?? []),
		{ kind: "romm", url, token: "" } satisfies RawSource,
	],
});

/** A sign-in waiting for its approval in RomM. */
export interface Pending {
	readonly code: string;
	readonly url: string;
	readonly expiresAt: number;
}

/**
 * The sign-ins under way, by server key, `|<profile id>` after it for a person's; each polls
 * until approved, refused or expired.
 */
export const makeSignIns = (deps: {
	config: Config;
	activity: Activity;
	version: string;
	fetchImpl?: Fetch;
}) => {
	const pending = new Map<string, Pending>();
	const slot = (key: string, profileId?: string) =>
		profileId ? `${key}|${profileId}` : key;
	const run = (key: string, base: string, code: DeviceCode, who?: Profile) =>
		Effect.gen(function* () {
			const flow = deviceSignIn(base, deps.fetchImpl);
			const until = Date.now() + code.expires_in * 1000;
			let wait = Math.max(2, code.interval);
			const at = slot(key, who?.id);
			while (Date.now() < until && pending.has(at)) {
				yield* Effect.sleep(`${wait} seconds`);
				const got = yield* Effect.tryPromise(() =>
					flow.poll(code.device_code),
				).pipe(Effect.result);
				if (got._tag === "Failure") {
					const why =
						got.failure instanceof Error
							? got.failure.message
							: String(got.failure);
					if (/turned down|expired/.test(why)) {
						deps.activity.add({ level: "warn", text: `${base}: ${why}` });
						break;
					}
					wait = Math.min(30, wait + 5);
					continue;
				}
				if (!got.success) continue;
				const me = yield* Effect.tryPromise(() =>
					makeClient(base, got.success?.token ?? "", deps.fetchImpl).me(),
				).pipe(Effect.orElseSucceed(() => ""));
				const signed = {
					token: got.success.token,
					deviceId: got.success.deviceId,
					...(me ? { user: me } : {}),
				};
				yield* who
					? patchAccount(deps.config, key, who.id, signed)
					: patchServer(deps.config, key, signed);
				deps.activity.add({
					level: "info",
					text: `${base}: ${who ? `${who.name} ` : ""}signed in${me ? ` as ${me}` : ""}`,
				});
				break;
			}
			pending.delete(at);
		}).pipe(Effect.ignore);

	return {
		pending: (key: string, profileId?: string) =>
			pending.get(slot(key, profileId)),
		/** Starts a sign-in for the server at `url`, a person's with `who`; the code, at once. */
		start: (url: string, who?: Profile) =>
			Effect.gen(function* () {
				const base = baseUrl(url);
				if (!base)
					return yield* Effect.fail(
						new RommError("That isn't a server address."),
					);
				const key = serverKey(base);
				const code = yield* Effect.tryPromise({
					try: () =>
						deviceSignIn(base, deps.fetchImpl).start(
							deviceName(who),
							deps.version,
							`punktfunk-${os.hostname()}-${key}${who ? `-${who.id}` : ""}`,
						),
					catch: (e) => (e instanceof RommError ? e : new RommError(String(e))),
				});
				const p: Pending = {
					code: code.user_code,
					url: `${base}${code.verification_path_complete}`,
					expiresAt: Date.now() + code.expires_in * 1000,
				};
				pending.set(slot(key, who?.id), p);
				yield* Effect.forkDetach(run(key, base, code, who));
				return p;
			}),
	};
};

export type SignIns = ReturnType<typeof makeSignIns>;
