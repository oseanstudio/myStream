import "./preview.css";
import { definePreview } from "@storybook/react-vite";
import { AnimationProvider } from "@unom/ui/animation";
import Section from "@unom/ui/section";

// Mirrors @unom/ui's preview, minus the SoundProvider — app-ui's composites
// are weightless (no sound/material provider requirements), so the preview
// proves they render correctly without either.
export default definePreview({
	addons: [],
	decorators: [
		(Story) => (
			<AnimationProvider theme={{}}>
				<Section maxWidth={false}>
					<Story />
				</Section>
			</AnimationProvider>
		),
	],
	parameters: {
		controls: { matchers: { color: /(background|color)$/i, date: /Date$/ } },
		layout: "fullscreen",
	},
});
