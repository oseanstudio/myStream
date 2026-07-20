import { defineConfig } from "tsdown";

export default defineConfig({
	// Keyed entries so each output keeps its subpath (dist/<block>/index.mjs),
	// matching the subpath exports declared in package.json — leaving room for
	// more blocks without a breaking export move. Stories are not entries, so
	// they never reach dist.
	entry: {
		"confirm-dialog/index": "./src/confirm-dialog/index.tsx",
		"event-feed/index": "./src/event-feed/index.tsx",
		"footer/index": "./src/footer/index.tsx",
		"path-list-editor/index": "./src/path-list-editor/index.tsx",
		"plugin-shell/index": "./src/plugin-shell/index.tsx",
		"settings/index": "./src/settings/index.tsx",
		"stat-card/index": "./src/stat-card/index.tsx",
	},
	format: "esm",
	dts: true,
});
