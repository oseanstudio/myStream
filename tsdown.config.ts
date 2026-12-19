import { defineConfig } from "tsdown";

export default defineConfig({
	fixedExtension: false,
	entry: [
		"./src/**/*.(ts|tsx)",
		"!./src/**/*.stories.(ts|tsx)",
		"!./src/**/*.test.(ts|tsx)",
	],
	format: "esm",
	copy: [
		{
			from: "./src/styles/*.css",
			to: "./dist",
		},
		{
			from: "./src/assets",
			to: "./dist/",
		},
	],
	platform: "browser",
	dts: true,
	exports: false,
	deps: {
		neverBundle: [
			/\.mp3$/,
			/\.wav$/,
			/^react$/,
			/^react\//,
			/^react-dom$/,
			/^react-dom\//,
		],
	},
	plugins: [],
});
