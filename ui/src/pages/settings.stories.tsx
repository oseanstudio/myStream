import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { SettingsPage } from "./settings";

const meta = {
	title: "Pages/Settings",
	component: SettingsPage,
	parameters: {
		docs: {
			description: {
				component:
					"Artwork provider, sync behaviour and the on-disk paths. Every control edits the shared config draft; the SaveBar at the bottom is what commits it.",
			},
		},
	},
	args: { navigate: fn() },
} satisfies Meta<typeof SettingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A configured host: SteamGridDB key present, so the provider select is meaningful. */
export const Default: Story = {};
/** Empty config — every row falls back to its schema default rather than blanking out. */
export const FirstRun: Story = { parameters: { scenario: "firstRun" } };
/** Saving is rejected with ConfigInvalid; the issues string is what the toast carries. */
export const SaveRejected: Story = { parameters: { scenario: "errors" } };
