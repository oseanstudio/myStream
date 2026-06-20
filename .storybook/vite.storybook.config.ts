import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	resolve: {
		alias: {
			"@": resolve(__dirname, "../src"),
		},
	},
	plugins: [viteReact(), tailwindcss()],
});
