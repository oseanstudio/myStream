import { defineConfig } from "tsdown";

export default defineConfig({
	entry: ["./src/unom-style.ts", "./src/easings/easings.ts"],
	format: "esm",
	dts: true,
	exports: true,
	fixedExtension: false,
});
