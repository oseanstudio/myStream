import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
	stories: ["../src/**/*.stories.tsx", "../src/**/*.mdx"],
	addons: [
		// Axe in a side panel. The palette here is inherited from the console theme and
		// carries a lot of muted-on-muted text — contrast regressions are the failure
		// mode this catches before a screenshot ever gets looked at.
		"@storybook/addon-a11y",
		// Autodocs: every component's props table + a rendered example, generated from
		// the TS types. The docs page is the catalogue the overhaul gets designed against.
		"@storybook/addon-docs",
	],
	framework: {
		name: "@storybook/react-vite",
		options: {},
	},
	// No telemetry from a workbench that runs in CI.
	core: { disableTelemetry: true },
};

export default config;
