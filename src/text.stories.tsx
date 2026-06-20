import type { Meta, StoryObj } from "@storybook/react-vite";
import Text from "./text";

const meta: Meta<typeof Text> = {
	title: "text/Text",
	component: Text,
	argTypes: {
		tag: {
			control: "select",
			options: ["h1", "h2", "h3", "h4", "h5", "p", "span"],
		},
		color: {
			control: "select",
			options: ["default", "main", "secondary", "neutral"],
		},
	},
};

export default meta;

type Story = StoryObj<typeof Text>;

export const Heading: Story = {
	args: { tag: "h1", children: "The quick brown fox" },
};

export const Paragraph: Story = {
	args: {
		tag: "p",
		children:
			"Paragraph text — soft secondary color by default in this design system.",
	},
};

export const Scale: Story = {
	render: () => (
		<div className="flex flex-col gap-2">
			<Text tag="h1">Heading 1</Text>
			<Text tag="h2">Heading 2</Text>
			<Text tag="h3">Heading 3</Text>
			<Text tag="h4">Heading 4</Text>
			<Text tag="p">Body paragraph</Text>
			<Text tag="span">Inline span</Text>
		</div>
	),
};
