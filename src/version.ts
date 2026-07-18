// Best-effort read of the plugin's own version from package.json (shown in the console page header).
// `../package.json` resolves to the repo root whether this module runs from `src/` or `dist/`.
import * as fs from "node:fs";
import { fileURLToPath } from "node:url";

export const readVersion = (): string | undefined => {
	try {
		const file = fileURLToPath(new URL("../package.json", import.meta.url));
		const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as {
			version?: string;
		};
		return pkg.version;
	} catch {
		return undefined;
	}
};
