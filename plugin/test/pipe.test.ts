// The Windows transport's framing, exercised over a unix socket so it runs on any CI host.
//
// This is the riskiest code in the plugin: VirtualHere does not frame its replies and does
// not close the connection per command, so "the reply stopped arriving" is the only end
// marker available (see pipe.ts). These tests pin that behaviour — chunked replies must be
// reassembled whole, and a client that never answers must fail rather than hang a fiber.
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { Effect, Exit } from "effect";
import { makePipeBackend } from "../src/ipc/pipe.js";

const sockets: net.Server[] = [];
const paths: string[] = [];

const listen = (
	onLine: (line: string, socket: net.Socket) => void,
): Promise<string> => {
	const p = path.join(
		fs.mkdtempSync(path.join(os.tmpdir(), "vh-test-")),
		"sock",
	);
	paths.push(p);
	return new Promise((resolve) => {
		const server = net.createServer((socket) => {
			socket.on("data", (buf) => onLine(buf.toString("utf8"), socket));
		});
		sockets.push(server);
		server.listen(p, () => resolve(p));
	});
};

afterEach(() => {
	for (const s of sockets.splice(0)) s.close();
	for (const p of paths.splice(0))
		fs.rmSync(path.dirname(p), { recursive: true, force: true });
});

describe("pipe backend", () => {
	test("sends the verb newline-terminated and returns the reply", async () => {
		let seen = "";
		const p = await listen((line, socket) => {
			seen = line;
			socket.write("OK\n");
		});
		const reply = await Effect.runPromise(makePipeBackend(p).send("LIST"));
		expect(seen).toBe("LIST\n");
		expect(reply).toBe("OK\n");
	});

	test("reassembles a reply split across chunks", async () => {
		// VirtualHere's HELP reply is ~2 KB and arrives in pieces; a single read would
		// truncate it.
		const p = await listen((_line, socket) => {
			socket.write("VirtualHere Client IPC, below are");
			setTimeout(() => socket.write(" the available devices:\n"), 20);
			setTimeout(() => socket.write("Auto-Find currently on\n"), 40);
		});
		const reply = await Effect.runPromise(makePipeBackend(p).send("LIST"));
		expect(reply).toBe(
			"VirtualHere Client IPC, below are the available devices:\nAuto-Find currently on\n",
		);
	});

	test("a server that closes first still yields the full reply", async () => {
		const p = await listen((_line, socket) => {
			socket.write("OK\n");
			socket.end();
		});
		expect(await Effect.runPromise(makePipeBackend(p).send("USE,a.1"))).toBe(
			"OK\n",
		);
	});

	test("an unreachable pipe fails instead of hanging", async () => {
		// The M0 spike's `-t` wrapper hung forever; this transport must never do that.
		const exit = await Effect.runPromiseExit(
			makePipeBackend(path.join(os.tmpdir(), "vh-does-not-exist.sock")).send(
				"LIST",
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
	});
});
