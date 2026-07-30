// Vite config for the plugin SPA. `base: "./"` because the console serves the built bundle
// from /plugin-ui/<id>/ — asset URLs must stay relative to survive the proxy.
//
// `bun run dev` proxies /api to a running plugin (the console's registered loopback port, or
// override with VIRTUALHERE_URL). There is no fixture/mock mode: this plugin's whole subject
// is a live two-sided USB setup, so a mocked device list would mostly prove that the mock
// works. Point it at a real host instead.
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	base: "./",
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	optimizeDeps: { entries: ["index.html"] },
	build: {
		outDir: "../plugin/dist/ui",
		emptyOutDir: true,
	},
	server: {
		port: 5601,
		proxy: {
			"/api": {
				target: process.env.VIRTUALHERE_URL ?? "http://127.0.0.1:5886",
			},
		},
	},
});
