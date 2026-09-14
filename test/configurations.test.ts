// Connect's `configurations` cache: the protobuf wrapper, the YAML inside it, and what an entry
// gains from it. The real file lives in a profile's %LocalAppData%; these build small ones.
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	parseConfigurations,
	productFromYaml,
	type UbisoftEntry,
	withProduct,
} from "../src/plugin.js";

const ASSETS =
	"https://ubistatic3-a.akamaihd.net/orbit/uplay_launcher_3_0/assets/";

const varint = (n: number): number[] => {
	const out: number[] = [];
	while (n >= 0x80) {
		out.push((n & 0x7f) | 0x80);
		n = Math.floor(n / 128);
	}
	out.push(n);
	return out;
};

/** One `UplayCacheGame` record inside the collection's field 1. */
const record = (id: number, yaml: string): number[] => {
	const y = [...new TextEncoder().encode(yaml)];
	const body = [
		0x08,
		...varint(id),
		0x10,
		...varint(id),
		0x1a,
		...varint(y.length),
		...y,
	];
	return [0x0a, ...varint(body.length), ...body];
};

const AC3 = `version: 2.0
root:
  name: l1
  background_image: BACKGROUNDIMAGE
  thumb_image: THUMBIMAGE
  logo_image: 5f8ff7342c36b1281c9e1530dc5fbac0.png
  start_game:
    offline:
      executables:
        - path:
            relative: AC3SP.exe
  installer:
    publisher: Ubisoft
localizations:
  default:
    l1: Assassin's Creed III
    THUMBIMAGE: da1733d50f6fbcf5b344d23ebb1ed52c.jpg
    BACKGROUNDIMAGE: 15e7286648e79305d3185e717d5e24b8.jpg
`;

describe("the configurations wrapper", () => {
	test("maps each game id to its YAML", () => {
		const buf = new Uint8Array([
			...record(54, AC3),
			...record(300, "version: 2.0\n"),
		]);
		const map = parseConfigurations(buf);
		expect([...map.keys()]).toEqual(["54", "300"]);
		expect(map.get("54")).toBe(AC3);
	});

	test("a truncated record ends the walk and keeps what came before", () => {
		const good = record(1, "a: b\n");
		const cut = record(2, "c: d\n").slice(0, 6);
		expect([
			...parseConfigurations(new Uint8Array([...good, ...cut])).keys(),
		]).toEqual(["1"]);
		expect(parseConfigurations(new Uint8Array([0xff, 0x01])).size).toBe(0);
	});
});

describe("a product's YAML", () => {
	test("resolves placeholders into CDN art, the publisher and the launch exe", () => {
		expect(productFromYaml(AC3)).toEqual({
			art: {
				portrait: `${ASSETS}da1733d50f6fbcf5b344d23ebb1ed52c.jpg`,
				hero: `${ASSETS}15e7286648e79305d3185e717d5e24b8.jpg`,
				header: `${ASSETS}15e7286648e79305d3185e717d5e24b8.jpg`,
				logo: `${ASSETS}5f8ff7342c36b1281c9e1530dc5fbac0.png`,
			},
			publisher: "Ubisoft",
			exe: "AC3SP.exe",
		});
	});

	test("an unresolved placeholder or a non-hash name is not a URL", () => {
		const p = productFromYaml(
			"root:\n  thumb_image: THUMBIMAGE\n  logo_image: ../../evil.png\n",
		);
		expect(p).toEqual({});
		expect(productFromYaml("::: not yaml")).toEqual({});
	});
});

describe("laying a product over an entry", () => {
	const install = fs.mkdtempSync(path.join(os.tmpdir(), "pf-ubi-"));
	const entry: UbisoftEntry = {
		external_id: "54",
		title: "Assassin's Creed III",
		launch: { kind: "uplay", value: "54" },
		detect: { install_dir: install },
		platform: "PC",
	};

	test("adds art, publisher and the confined exe", () => {
		const e = withProduct(entry, AC3);
		expect(e.art?.portrait).toBe(
			`${ASSETS}da1733d50f6fbcf5b344d23ebb1ed52c.jpg`,
		);
		expect(e.publisher).toBe("Ubisoft");
		expect(e.detect).toEqual({
			install_dir: install,
			exe: path.join(install, "AC3SP.exe"),
		});
	});

	test("an exe escaping the install dir is dropped, and no YAML changes nothing", () => {
		const escaping = AC3.replace(
			"relative: AC3SP.exe",
			"relative: ../../cmd.exe",
		);
		expect(withProduct(entry, escaping).detect).toEqual({
			install_dir: install,
		});
		expect(withProduct(entry, undefined)).toEqual(entry);
	});
});
