// Parsing VirtualHere's `LIST` reply.
//
// Every fixture here is REAL client output, not something I invented:
//   EMPTY      — captured verbatim during the M0 spike (client v6.0.2, over the named pipe)
//   POPULATED  — virtualhere.com/node/4221, a 2024 support thread (client on Linux)
//   IN_USE     — virtualhere.com/node/699, an older client, kept because it is the only
//                sample showing the in-use suffix and the `*-->` auto-use marker
//
// The first version of this file used a fixture I wrote from the documented shape, and it
// was wrong in two ways that mattered — see the tests named for them.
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
28 (labpc:7575)
  --> Integrated_Webcam_HD (labpc.16)
  --> 192.168.91.41 (labpc.1344)
  --> USB 10/100/1000 LAN (labpc.41)
  --> 0x0026 (labpc.110)
  --> 192.168.91.34 (labpc.1311)
Auto-Find currently on
Auto-Use All currently off
Reverse Lookup currently off
Reverse SSL Lookup currently off
VirtualHere Client is running as a service`;

const IN_USE = `VirtualHere Client IPC, below are the available devices:
(Value in brackets = address, * = Auto-Use)
B17 (remotehub:7575)
  *--> TTL232R-3V3 (remotehub.12) (In-use by you)
  *--> Olimex OpenOCD JTAG ARM-USB-OCD-H (remotehub.13) (In-use by you)
Auto-Find currently off
Auto-Use All currently on
VirtualHere Client is running as a service`;

describe("parseDeviceList", () => {
	test("an empty listing yields no devices and no phantom entries", () => {
		expect(parseDeviceList(EMPTY)).toEqual([]);
	});

	test("parses real client output: five devices under their hub", () => {
		const devices = parseDeviceList(POPULATED);
		expect(devices).toHaveLength(5);
		expect(devices[0]).toEqual({
			address: "labpc.16",
			name: "Integrated_Webcam_HD",
			server: "28",
		});
		expect(devices.map((d) => d.address)).toEqual([
			"labpc.16",
			"labpc.1344",
			"labpc.41",
			"labpc.110",
			"labpc.1311",
		]);
	});

	test("the hub's own address is not swallowed into the server name", () => {
		// `28 (labpc:7575)` is the hub line. Its address uses a COLON, which is what keeps it
		// from being mistaken for a device — but the name is "28", not "28 (labpc:7575)".
		expect(parseDeviceList(POPULATED)[0]?.server).toBe("28");
	});

	test("a device that is IN USE is still listed", () => {
		// The suffix is hyphenated ("In-use by you"). Matching only the spaced form did not
		// merely lose the field: the suffix was read as the address, the address check
		// failed, and the device disappeared from the listing altogether — so a wheel
		// somebody was already using looked like a wheel that was not shared at all.
		const devices = parseDeviceList(IN_USE);
		expect(devices).toHaveLength(2);
		expect(devices[0]?.name).toBe("TTL232R-3V3");
		expect(devices[0]?.inUseBy).toBe("you");
	});

	test("the auto-use marker is not swallowed into the name", () => {
		// Real output attaches it with no space: `*--> name`.
		expect(parseDeviceList(IN_USE)[1]?.name).toBe(
			"Olimex OpenOCD JTAG ARM-USB-OCD-H",
		);
	});

	test("trailers never parse as devices", () => {
		// A trailer that happens to contain parentheses must not become a device, and the
		// running-as-a-service line must not be mistaken for a hub header — its wording
		// differs between client versions.
		expect(parseDeviceList("Auto-Use All currently off (whatever.1)")).toEqual(
			[],
		);
		expect(parseDeviceList("VirtualHere is running as a service")).toEqual([]);
	});

	test("names that look like IP addresses still parse", () => {
		// VirtualHere names unrecognised devices by whatever string it has, including things
		// with dots in them — the address is the LAST parenthesised group, never the name.
		const devices = parseDeviceList(POPULATED);
		expect(devices[1]).toEqual({
			address: "labpc.1344",
			name: "192.168.91.41",
			server: "28",
		});
	});

	test("the not-a-service warning is detected, and its inverse is not", () => {
		expect(listSaysNotAService(EMPTY)).toBe(true);
		expect(listSaysNotAService(POPULATED)).toBe(false);
		expect(listSaysNotAService(IN_USE)).toBe(false);
	});
});
