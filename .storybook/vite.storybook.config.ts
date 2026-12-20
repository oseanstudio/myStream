import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [viteReact(), tailwindcss()],
	resolve: {
		alias: [
			// Storybook's production bundle (rolldown, strict execution order) loses
			// `Reorder.Group` and `Reorder.Item` when they come through `motion/react`:
			// the sortable-list story then renders `undefined`. `framer-motion` is the
			// same module without that re-export.
			{ find: /^motion\/react$/, replacement: "framer-motion" },
		],
	},
});
