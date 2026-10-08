import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import {
	EXPORTER_VERSION,
	exporterOutdated,
	LibraryExport,
} from "@playnite/contract";
import { Schema } from "effect";

const exporterFile = (name: string) =>
	fs.readFileSync(new URL(`../../exporter/${name}`, import.meta.url), "utf8");

describe("exporter version", () => {
	// The console warns from this constant, and the exporter stamps its csproj <Version>; Playnite
	// shows extension.yaml's. All three must name the same release.
	test("EXPORTER_VERSION matches extension.yaml and the csproj", () => {
		expect(exporterFile("extension.yaml")).toMatch(
			new RegExp(`^Version: ${EXPORTER_VERSION.replaceAll(".", "\\.")}$`, "m"),
		);
		expect(exporterFile("PunktfunkSync.csproj")).toContain(
			`<Version>${EXPORTER_VERSION}</Version>`,
		);
	});

	test("an exporter that stamps no version is outdated", () => {
		expect(exporterOutdated(null)).toBe(true);
	});

	test("compares numerically per part", () => {
		const [major, minor] = EXPORTER_VERSION.split(".");
		expect(exporterOutdated("0.6.0")).toBe(true);
		expect(exporterOutdated(EXPORTER_VERSION)).toBe(false);
		// "0.17.0" sorts before "0.7.0" as text, and is newer.
		expect(exporterOutdated(`${major}.1${minor}.0`)).toBe(false);
		expect(exporterOutdated("99.0.0")).toBe(false);
	});

	test("a stamped export decodes with its version", () => {
		const exp = Schema.decodeUnknownSync(LibraryExport)({
			schema: 1,
			playnite: { version: "10", mode: "Desktop", exporterVersion: "0.7.0" },
			games: [],
		});
		expect(exp.playnite.exporterVersion).toBe("0.7.0");
	});
});
