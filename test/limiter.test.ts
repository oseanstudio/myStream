// The never-leave-a-cap-behind promise under test. Each test names the failure it prevents.
import { beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type ConfigService, pluginInfoLayer } from "@punktfunk/plugin-kit";
import { Effect, Layer, Stream } from "effect";
import { RtssConfig, type RtssConfigSchema } from "../src/config.js";
import { globalProfile, JOURNAL_FILE, RtssLimiter } from "../src/limiter.js";
import { readFramerate } from "../src/profile.js";

const ORIGINAL =
	"[Framerate]\r\nLimit=144\r\nLimitDenominator=1\r\n\r\n[OSD]\r\nEnableOSD=1\r\n";
const HZ60 = { limit: 60, denominator: 1 };
const HZ120 = { limit: 120, denominator: 1 };

let root: string;
let profile: string;
let journal: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "pf-rtss-"));
	// The kit derives the state dir from this — same seam the runner uses.
	process.env.PUNKTFUNK_CONFIG_DIR = path.join(root, "config");
	profile = globalProfile(path.join(root, "rtss"));
	fs.mkdirSync(path.dirname(profile), { recursive: true });
	fs.writeFileSync(profile, ORIGINAL, "latin1");
	journal = path.join(
		root,
		"config",
		"plugin-state",
		"rtss-test",
		JOURNAL_FILE,
	);
});

const run = <A, E>(
	body: (l: RtssLimiter["Service"]) => Effect.Effect<A, E, never>,
) => {
	const config: ConfigService<typeof RtssConfigSchema> = {
		load: Effect.succeed({
			enabled: true,
			offset: 0,
			installDir: path.join(root, "rtss"),
		}),
		loadRaw: Effect.succeed({}),
		saveRaw: () => Effect.die("unused"),
		changes: Stream.empty,
		path: "",
	};
	const layer = RtssLimiter.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				Layer.succeed(RtssConfig)(config),
				pluginInfoLayer({ name: "rtss-test" }),
			),
		),
	);
	return Effect.runPromise(
		Effect.flatMap(RtssLimiter, body).pipe(Effect.provide(layer)),
	);
};

const limitOnDisk = () => readFramerate(fs.readFileSync(profile, "latin1"));

describe("limiter", () => {
	test("apply journals the operator's limit before capping", async () => {
		await run((l) => l.apply("native:tv", HZ60));
		expect(limitOnDisk()).toEqual(HZ60);
		expect(JSON.parse(fs.readFileSync(journal, "utf8"))).toEqual({
			profile,
			limit: 144,
			denominator: 1,
		});
	});

	test("release puts the original bytes back and drops the journal", async () => {
		await run((l) =>
			l.apply("native:tv", HZ60).pipe(Effect.andThen(l.release("native:tv"))),
		);
		expect(fs.readFileSync(profile, "latin1")).toBe(ORIGINAL);
		expect(fs.existsSync(journal)).toBe(false);
	});

	test("two streams: the survivor keeps its cap, the last out restores", async () => {
		await run((l) =>
			Effect.gen(function* () {
				yield* l.apply("native:tv", HZ60);
				yield* l.apply("gamestream:deck", HZ120);
				expect(limitOnDisk()).toEqual(HZ120);
				yield* l.release("gamestream:deck");
				expect(limitOnDisk()).toEqual(HZ60);
				yield* l.release("native:tv");
			}),
		);
		expect(limitOnDisk()).toEqual({ limit: 144, denominator: 1 });
		expect(fs.existsSync(journal)).toBe(false);
	});

	test("a journal left by a dead run is restored on startup", async () => {
		await run((l) => l.apply("native:tv", HZ60));
		// New process: the in-memory map is empty but the journal is not.
		const left = await run((l) => l.restoreAll);
		expect(left).toEqual({ profile, limit: 144, denominator: 1 });
		expect(fs.readFileSync(profile, "latin1")).toBe(ORIGINAL);
	});

	test("a Profiles folder we cannot write fails apply and writes no journal", async () => {
		fs.rmSync(path.dirname(profile), { recursive: true });
		await expect(run((l) => l.apply("native:tv", HZ60))).rejects.toThrow(
			/can't create .*S-1-5-19/,
		);
		expect(fs.existsSync(journal)).toBe(false);
	});

	test("releasing a stream we never capped is a no-op", async () => {
		const detail = await run((l) => l.release("native:ghost"));
		expect(detail).toMatch(/no cap held/);
		expect(fs.readFileSync(profile, "latin1")).toBe(ORIGINAL);
	});
});

describe("fresh RTSS", () => {
	test("seeds Profiles\\Global from the template, caps it, and restores it to the template", async () => {
		const template = path.join(root, "rtss", "ProfileTemplates", "Global");
		fs.mkdirSync(path.dirname(template), { recursive: true });
		fs.writeFileSync(template, ORIGINAL, "latin1");
		fs.unlinkSync(profile);
		await run((l) => l.apply("native:tv", HZ60));
		expect(limitOnDisk()).toEqual(HZ60);
		await run((l) => l.restoreAll);
		expect(fs.readFileSync(profile, "latin1")).toBe(ORIGINAL);
	});

	test("no template either: a minimal profile is created", async () => {
		fs.unlinkSync(profile);
		await run((l) => l.apply("native:tv", HZ60));
		expect(fs.readFileSync(profile, "latin1")).toBe(
			"[Framerate]\nLimit=60\nLimitDenominator=1\n",
		);
	});
});
