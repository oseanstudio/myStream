import type { Meta, StoryObj } from "@storybook/react-vite";
import { CopyButton, CopyField } from "./index";

const meta: Meta<typeof CopyButton> = {
	title: "copy/Copy",
	component: CopyButton,
};

export default meta;

type Story = StoryObj<typeof CopyButton>;

const labels = { copy: "Kopieren", copied: "Kopiert" };

/** The tick stays for about two seconds. */
export const Buttons: Story = {
	render: () => (
		<div className="flex items-center gap-2 p-4">
			<CopyButton value="DE89 3704 0044 0532 0130 00" labels={labels} />
			<CopyButton
				value="DE89 3704 0044 0532 0130 00"
				labels={labels}
				withText
			/>
		</div>
	),
};

/** A long value truncates in the box; the whole of it is the tooltip and what is copied. */
export const Fields: Story = {
	render: () => (
		<div className="grid max-w-md gap-4 p-4">
			<CopyField
				label="IBAN"
				value="DE89 3704 0044 0532 0130 00"
				labels={labels}
			/>
			<CopyField
				label="API-Token"
				value="unom_live_9f2c7a1e4b8d4c6aa0e53b7d1f8c2e46b3a9d05f7e1c48d2a6b0f93e5c71d824"
				labels={labels}
			/>
		</div>
	),
};

/** `multiline`: a long command wraps, with its line breaks, and the button sits in the corner. */
export const Multiline: Story = {
	render: () => (
		<div className="grid max-w-md gap-4 p-4">
			<CopyField
				multiline
				label="Installation"
				value={
					"curl -fsSL https://get.example.com/agent.sh | sh -s -- --token unom_live_9f2c7a1e4b8d4c6aa0e53b7d1f8c2e46 --region eu-central --name buero-koeln-01"
				}
				labels={labels}
			/>
			<CopyField
				multiline
				label="Docker"
				value={
					"docker run -d --name agent \\\n  -e TOKEN=unom_live_9f2c7a1e \\\n  ghcr.io/unom/agent:latest"
				}
				labels={labels}
			/>
		</div>
	),
};
