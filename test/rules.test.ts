import { describe, expect, test } from "bun:test";
import {
	type Capture,
	decide,
	EMPTY,
	parse,
	prune,
	ROTATE_AT,
} from "../src/rules.js";

const idle: Capture = { armed: false, started_unix_ms: 0, sample_count: 0 };
const running = (started: number, samples = 10): Capture => ({
	armed: true,
	started_unix_ms: started,
	sample_count: samples,
});

describe("decide", () => {
	test("a stream with nothing recording starts a capture", () => {
		expect(decide(EMPTY, true, idle).step).toBe("start");
	});

	test("its own capture stops when streaming ends, and rotates near the cap", () => {
		const s = { ...EMPTY, armed: 100 };
		expect(decide(s, false, running(100)).step).toBe("stop");
		expect(decide(s, true, running(100)).step).toBe("none");
		expect(decide(s, true, running(100, ROTATE_AT)).step).toBe("rotate");
	});

	test("the operator's capture is never touched", () => {
		expect(decide(EMPTY, true, running(5)).step).toBe("none");
		expect(decide(EMPTY, false, running(5)).step).toBe("none");
	});

	test("its capture stopped from the console stays off until streaming ends", () => {
		const s = { ...EMPTY, armed: 100 };
		const stopped = decide(s, true, idle);
		expect(stopped.step).toBe("none");
		expect(stopped.state).toEqual({ ours: [], paused: true });
		expect(decide(stopped.state, true, idle).step).toBe("none");
		const ended = decide(stopped.state, false, idle);
		expect(ended.state.paused).toBe(false);
		expect(decide(ended.state, true, idle).step).toBe("start");
	});

	test("a capture replaced by another start is not its own", () => {
		const s = { ...EMPTY, armed: 100 };
		const r = decide(s, false, running(200));
		expect(r.step).toBe("none");
		expect(r.state.armed).toBeUndefined();
	});
});

describe("prune", () => {
	const disk = (ids: string[]) =>
		ids.map((id, i) => ({ id, started_unix_ms: i }));

	test("keeps its newest, drops its oldest, ignores the operator's", () => {
		const r = prune(["a", "b", "c", "gone"], disk(["a", "op", "b", "c"]), 2);
		expect(r.kept).toEqual(["b", "c"]);
		expect(r.drop).toEqual(["a"]);
	});
});

test("a damaged state file's missing parts read as empty", () => {
	expect(parse("{}")).toEqual(EMPTY);
	expect(parse('{"armed":5,"ours":["x"]}')).toEqual({
		armed: 5,
		ours: ["x"],
		paused: false,
	});
});
