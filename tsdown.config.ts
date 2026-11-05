import { defineConfig } from "tsdown";

export default defineConfig({
	// Keyed entries so each output keeps its subpath (dist/<block>/index.mjs),
	// matching the subpath exports declared in package.json — leaving room for
	// more blocks without a breaking export move. Stories are not entries, so
	// they never reach dist.
	entry: {
		"badge/index": "./src/badge/index.tsx",
		"button/index": "./src/button/index.tsx",
		"card/index": "./src/card/index.tsx",
		"confirm-dialog/index": "./src/confirm-dialog/index.tsx",
		"dialog/index": "./src/dialog/index.tsx",
		"event-feed/index": "./src/event-feed/index.tsx",
		"footer/index": "./src/footer/index.tsx",
		"path-list-editor/index": "./src/path-list-editor/index.tsx",
		"plugin-shell/index": "./src/plugin-shell/index.tsx",
		"query-state/index": "./src/query-state/index.tsx",
		"segmented/index": "./src/segmented/index.tsx",
		"settings/index": "./src/settings/index.tsx",
		"stagger/index": "./src/stagger/index.tsx",
		"stat-card/index": "./src/stat-card/index.tsx",
	},
	format: "esm",
	dts: true,
});
