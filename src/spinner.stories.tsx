import type { Meta, StoryObj } from "@storybook/react-vite";
import { Spinner } from "./spinner";

const meta: Meta<typeof Spinner> = {
	title: "spinner/Spinner",
	component: Spinner,
};

export default meta;

type Story = StoryObj<typeof Spinner>;

export const Default: Story = {};

export const Sizes: Story = {
	render: () => (
		<div className="flex items-end gap-4">
			<Spinner className="size-4" />
			<Spinner className="size-6" />
			<Spinner className="size-8" />
			<Spinner className="size-12" />
		</div>
	),
};

export const OnDark: Story = {
	render: () => (
		<div className="rounded-card bg-[#15161a] p-8">
			<Spinner className="size-8" />
		</div>
	),
};

/** `label` names the spinner for a screen reader in the page's language. The default is "Loading". */
export const Labelled: Story = {
	render: () => <Spinner className="size-8" label="Wird geladen" />,
};
