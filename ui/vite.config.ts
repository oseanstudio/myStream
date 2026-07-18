import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `base: "./"` (relative asset URLs) + hash routing is the plugin-ui-surface §6 contract: the SPA is
// mounted under `/plugin-ui/rom-manager/` behind the console proxy, so assets must resolve relative to
// that prefix. Built into `../dist/ui`, which `servePluginUi`'s staticDir points at.
export default defineConfig({
	base: "./",
	plugins: [react()],
	build: {
		outDir: "../dist/ui",
		emptyOutDir: true,
	},
	server: { port: 5599 },
});
