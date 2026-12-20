import { defineConfig } from "tsdown";

export default defineConfig({
	// Keyed entries so each output keeps its subpath (dist/<block>/index.mjs),
	// matching the subpath exports declared in package.json — leaving room for
	// more blocks without a breaking export move. Stories are not entries, so
	// they never reach dist.
	entry: {
		"app-shell/index": "./src/app-shell/index.tsx",
		"badge/index": "./src/badge/index.tsx",
		"button/index": "./src/button/index.tsx",
		"callout/index": "./src/callout/index.tsx",
		"card/index": "./src/card/index.tsx",
		"confirm-dialog/index": "./src/confirm-dialog/index.tsx",
		"copy/index": "./src/copy/index.tsx",
		"data-table/index": "./src/data-table/index.tsx",
		"description-list/index": "./src/description-list/index.tsx",
		"dialog/index": "./src/dialog/index.tsx",
		"event-feed/index": "./src/event-feed/index.tsx",
		"field/index": "./src/field/index.tsx",
		"filter-bar/index": "./src/filter-bar/index.tsx",
		"footer/index": "./src/footer/index.tsx",
		"menu/index": "./src/menu/index.tsx",
		"page-header/index": "./src/page-header/index.tsx",
		"pagination/index": "./src/pagination/index.tsx",
		"path-list-editor/index": "./src/path-list-editor/index.tsx",
		"plugin-shell/index": "./src/plugin-shell/index.tsx",
		"problem/index": "./src/problem/index.tsx",
		"query-state/index": "./src/query-state/index.tsx",
		"segmented/index": "./src/segmented/index.tsx",
		"settings/index": "./src/settings/index.tsx",
		"stagger/index": "./src/stagger/index.tsx",
		"stat-card/index": "./src/stat-card/index.tsx",
		"table/index": "./src/table/index.tsx",
	},
	format: "esm",
	dts: true,
});
