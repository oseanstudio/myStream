import type { Meta, StoryObj } from "@storybook/react-vite";
import { CodeBlock } from "./code-block";

const meta: Meta<typeof CodeBlock> = {
	title: "code-block/CodeBlock",
	component: CodeBlock,
	argTypes: {
		copy: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof CodeBlock>;

export const Default: Story = {
	args: {
		children: 'bun add @unom/ui\nimport { Button } from "@unom/ui/button";',
	},
};

export const WithCopy: Story = {
	args: {
		children: "curl -fsSL https://example.com/install.sh | sh",
		copy: true,
	},
};

export const LongLine: Story = {
	render: () => (
		<div className="w-80">
			<CodeBlock copy>
				{
					"PUNKTFUNK_CLIPBOARD=on punktfunk-host --bind 0.0.0.0:47990 --name studio --encoder nvenc --bitrate 80"
				}
			</CodeBlock>
		</div>
	),
};

/** `labels` names the copy button in the page's language. */
export const GermanLabels: Story = {
	args: {
		children: "bun add @unom/ui",
		copy: true,
		labels: { copy: "In die Zwischenablage kopieren", copied: "Kopiert" },
	},
};
