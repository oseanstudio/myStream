import "../src/styles/theme.css";
import { definePreview } from "@storybook/react-vite";
import { AnimationProvider } from "@/animation/provider";
import Section from "@/section";
import { defaultSoundTheme } from "@/sound/default-theme";
import { SoundProvider } from "@/sound/provider";

export default definePreview({
	addons: [],
	decorators: [
		(Story) => (
			<AnimationProvider theme={{}}>
				<SoundProvider theme={defaultSoundTheme}>
					<Section maxWidth={false}>
						<Story />
					</Section>
				</SoundProvider>
			</AnimationProvider>
		),
	],
	parameters: {
		controls: { matchers: { color: /(background|color)$/i, date: /Date$/ } },
		layout: "fullscreen",
	},
});
