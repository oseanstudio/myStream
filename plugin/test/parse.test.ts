// The empty-listing fixture is VERBATIM from the M0 spike (client v6.0.2, 258 bytes over
// the named pipe). The populated fixture follows VirtualHere's documented format and is
// still owed a confirmation against a real shared device.
import { describe, expect, test } from "bun:test";
import { listSaysNotAService, parseDeviceList } from "../src/domain/parse.js";

const EMPTY = `VirtualHere Client IPC, below are the available devices:
(Value in brackets = address, * = Auto-Use)


Auto-Find currently on
Auto-Use All currently off
Reverse Lookup currently off
Reverse SSL Lookup currently off
VirtualHere Client not running as a service`;

const POPULATED = `VirtualHere Client IPC, below are the available devices:
(Value in brackets = address, * = Auto-Use)

COUCH-DECK
    --> DualSense Wireless Controller (couch-deck.11)
  * --> Fanatec CSL DD (couch-deck.4) (In use by you)

Auto-Find currently on
VirtualHere Client not running as a service`;

describe("parseDeviceList", () => {
	test("an empty listing yields no devices and no phantom entries", () => {
		expect(parseDeviceList(EMPTY)).toEqual([]);
	});

	test("device lines are parsed with name, address and server", () => {
		const devices = parseDeviceList(POPULATED);
		expect(devices).toHaveLength(2);
		expect(devices[0]).toEqual({
			address: "couch-deck.11",
			name: "DualSense Wireless Controller",
			server: "COUCH-DECK",
		});
	});

	test("the auto-use marker and the in-use suffix are not swallowed into the name", () => {
		const wheel = parseDeviceList(POPULATED)[1];
		expect(wheel?.name).toBe("Fanatec CSL DD");
		expect(wheel?.inUseBy).toBe("you");
	});

	test("trailers never parse as devices", () => {
		// A trailer that happens to contain parentheses must not become a device.
		expect(parseDeviceList("Auto-Use All currently off (whatever.1)")).toEqual(
			[],
		);
	});

	test("the not-a-service warning is detected", () => {
		expect(listSaysNotAService(EMPTY)).toBe(true);
		expect(listSaysNotAService("Auto-Find currently on")).toBe(false);
	});
});
