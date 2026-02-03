import { defineConfig } from "tsdown";

export default defineConfig({
	entry: ["./src/index.ts", "./src/easings/easings.ts"],
	format: "esm",
	dts: true,
	exports: true,
	fixedExtension: false,
});
