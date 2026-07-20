import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnimatedButton } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Switch } from "@unom/ui/form/switch";
import { useState } from "react";
import { SettingsGroup, SettingsRow } from "./index";

const meta: Meta<typeof SettingsGroup> = {
	title: "settings/SettingsGroup",
	component: SettingsGroup,
};

export default meta;

type Story = StoryObj<typeof SettingsGroup>;

export const Default: Story = {
	render: () => {
		const [autoSync, setAutoSync] = useState(true);
		const [notify, setNotify] = useState(false);
		return (
			<SettingsGroup
				title="Library"
				description="How the plugin scans and syncs your library."
				className="max-w-xl"
			>
				<SettingsRow
					label="Automatic sync"
					description="Re-scan sources every 15 minutes."
					htmlFor="auto-sync"
				>
					<Switch
						id="auto-sync"
						checked={autoSync}
						onCheckedChange={setAutoSync}
					/>
				</SettingsRow>
				<SettingsRow
					label="Notifications"
					description="Toast when a sync finds new entries."
					htmlFor="notify"
				>
					<Switch id="notify" checked={notify} onCheckedChange={setNotify} />
				</SettingsRow>
			</SettingsGroup>
		);
	},
};

export const WithFooter: Story = {
	render: () => (
		<SettingsGroup
			title="Connection"
			description="Where the plugin reaches its backend."
			className="max-w-xl"
			footer={<AnimatedButton>Save</AnimatedButton>}
		>
			<SettingsRow
				label="Endpoint"
				description="Base URL of the service."
				htmlFor="endpoint"
				vertical
			>
				<InputText
					id="endpoint"
					defaultValue="https://localhost:47990"
					className="font-mono"
				/>
			</SettingsRow>
			<SettingsRow label="API key" htmlFor="api-key" vertical>
				<InputText id="api-key" type="password" defaultValue="secret" />
			</SettingsRow>
		</SettingsGroup>
	),
};

export const VerticalRows: Story = {
	render: () => (
		<SettingsGroup title="Vertical" className="max-w-xl">
			<SettingsRow
				label="Display name"
				description="Shown to other devices on the network."
				htmlFor="display-name"
				vertical
			>
				<InputText id="display-name" defaultValue="Living-room PC" />
			</SettingsRow>
		</SettingsGroup>
	),
};
