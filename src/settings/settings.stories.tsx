import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnimatedButton } from "@unom/ui/button";
import { InputText } from "@unom/ui/form/input-text";
import { Switch } from "@unom/ui/form/switch";
import { useState } from "react";
import { Segmented } from "../segmented";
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

/** German, controls of different widths: each is as wide as it needs to be, at the row's end. */
export const Rechnungen: Story = {
	render: () => {
		const [mahnung, setMahnung] = useState(true);
		const [kreis, setKreis] = useState("RE");
		return (
			<SettingsGroup
				title="Rechnungen"
				description="Gilt für alle neuen Rechnungen; bestehende bleiben unverändert."
				className="max-w-2xl"
				footer={<AnimatedButton>Speichern</AnimatedButton>}
			>
				<SettingsRow
					label="Automatische Zahlungserinnerung"
					description="Erinnert Kunden an offene Rechnungen, sobald das Zahlungsziel verstrichen ist."
					htmlFor="mahnung"
				>
					<Switch id="mahnung" checked={mahnung} onCheckedChange={setMahnung} />
				</SettingsRow>
				<SettingsRow
					label="Zahlungsziel in Tagen"
					description="Wird auf jeder neuen Rechnung vorgeschlagen."
					htmlFor="ziel"
				>
					<InputText
						id="ziel"
						defaultValue="14"
						inputMode="numeric"
						className="w-24"
					/>
				</SettingsRow>
				<SettingsRow label="Nummernkreis" htmlFor="kreis">
					<Segmented
						label="Nummernkreis"
						value={kreis}
						onPick={setKreis}
						options={[
							["RE", "RE-2026-"],
							["R", "R-"],
						]}
					/>
				</SettingsRow>
				<SettingsRow
					label="Absender-Adresse"
					description="Steht im Kopf jeder Rechnung."
					htmlFor="absender"
					vertical
				>
					<InputText
						id="absender"
						defaultValue="Tischlerei Jörg Albrecht, Rübezahlweg 14, 50667 Köln"
					/>
				</SettingsRow>
			</SettingsGroup>
		);
	},
};
