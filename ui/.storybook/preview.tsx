// Storybook renders the REAL pages and components on the mock transport: the static
// import below registers the fixture HttpClient layer (Storybook bundles
// are never shipped, so fixtures in them are fine), and the decorator gives every story a
// fresh atom registry seeded with mock mode + the story's scenario.
//
// Three things every story gets for free, because forgetting any of them makes a component
// silently render wrong in isolation:
//   1. a registry seeded to the story's `scenario` parameter (mock data world),
//   2. `html.dark` mirrored from the theme global, so portalled content (dialogs, selects,
//      toasts) picks up the same palette as the canvas,
//   3. a mounted <Toaster/>. In the app the PluginShell mounts it; a component story sits
//      outside the shell, so without this every toast() an editor fires goes nowhere and
//      the error paths look like they do nothing.
import "../src/styles.css";
import "../src/mocks/http";
import { RegistryProvider } from "@effect/atom-react";
import { definePreview } from "@storybook/react-vite";
import { Toaster } from "@unom/ui/toast";
import { useEffect } from "react";
import {
	apiModeAtom,
	type Scenario,
	scenarioAtom,
} from "../src/mocks/scenario";

/**
 * The widths that actually exist in the field. The plugin is an iframe inside the web
 * console, so its viewport is the console's content column — never the whole window —
 * and `consoleNarrow` is where the page grids and the per-platform launch rows are most
 * likely to break.
 */
const VIEWPORTS = {
	consoleNarrow: {
		name: "Console · narrow pane",
		styles: { width: "720px", height: "900px" },
		type: "desktop" as const,
	},
	consoleWide: {
		name: "Console · wide pane",
		styles: { width: "1100px", height: "900px" },
		type: "desktop" as const,
	},
	standalone: {
		name: "Standalone tab",
		styles: { width: "1440px", height: "900px" },
		type: "desktop" as const,
	},
	ultrawide: {
		name: "Ultrawide",
		styles: { width: "1920px", height: "1080px" },
		type: "desktop" as const,
	},
};

export default definePreview({
	addons: [],
	// The console pins dark; default the canvas to dark with a toolbar light switch.
	initialGlobals: { theme: "dark" },
	globalTypes: {
		theme: {
			description: "Light/dark color scheme",
			toolbar: {
				title: "Theme",
				icon: "circlehollow",
				items: [
					{ value: "dark", icon: "moon", title: "Dark" },
					{ value: "light", icon: "sun", title: "Light" },
				],
				dynamicTitle: true,
			},
		},
		scenario: {
			description: "Which fixture world the mock transport serves",
			toolbar: {
				title: "Scenario",
				icon: "database",
				items: [
					{ value: "default", title: "Story default" },
					{ value: "healthy", title: "Healthy" },
					{ value: "firstRun", title: "First run" },
					{ value: "serverAway", title: "Server away" },
					{ value: "conflict", title: "Save conflict" },
					{ value: "firmware", title: "Missing firmware" },
					{ value: "downloading", title: "Downloading" },
				],
				dynamicTitle: true,
			},
		},
	},
	decorators: [
		(Story, context) => {
			const dark = (context.globals.theme as string) !== "light";
			// The toolbar override wins over the story's own parameter, so any story can be
			// dropped into another data world without editing it — which is most of what
			// exploring a redesign consists of.
			const override = context.globals.scenario as string | undefined;
			const scenario: Scenario =
				override !== undefined && override !== "default"
					? (override as Scenario)
					: ((context.parameters.scenario as Scenario | undefined) ??
						"healthy");
			const fullscreen = context.parameters.layout === "fullscreen";
			// Mirror `.dark` onto <html> so portal-mounted content (selects, dialogs,
			// toasts) picks up the palette — the theme keys everything off `html.dark`.
			useEffect(() => {
				document.documentElement.classList.toggle("dark", dark);
			}, [dark]);
			return (
				<RegistryProvider
					key={`${scenario}-${dark}`}
					initialValues={[
						[apiModeAtom, "mock"],
						[scenarioAtom, scenario],
					]}
				>
					<div
						className={`min-h-screen bg-background text-foreground ${fullscreen ? "" : "p-6"}`}
					>
						<Story />
						<Toaster />
					</div>
				</RegistryProvider>
			);
		},
	],
	parameters: {
		layout: "padded",
		viewport: { options: VIEWPORTS },
		a11y: {
			// Report violations in the panel; the overhaul decides what to enforce.
			test: "todo",
		},
		docs: {
			codePanel: true,
		},
	},
	// Every story gets a generated docs page — props tables come from the TS types, so
	// the catalogue stays honest without anyone maintaining it.
	tags: ["autodocs"],
});
