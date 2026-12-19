import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// STORYBOOK_THEME=app swaps the repo's own palette for the one the unom apps use (`@unom/style`),
// which has a dark scheme and the shadcn token names the form and overlay components read.
const theme =
	process.env.STORYBOOK_THEME === "app"
		? resolve(__dirname, "theme-app.css")
		: resolve(__dirname, "../src/styles/theme.css");

export default defineConfig({
	resolve: {
		alias: {
			"@": resolve(__dirname, "../src"),
			"#theme": theme,
		},
	},
	plugins: [viteReact(), tailwindcss()],
});
