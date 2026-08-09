import type { EmulatorDef } from "@rom-manager/contract";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { EmulatorEditor } from "./emulator-editor";

const MEDNAFEN: EmulatorDef = {
	id: "mednafen",
	name: "Mednafen",
	detect: {
		linux: ["mednafen", "flatpak:com.github.mednafen"],
		windows: ["%LOCALAPPDATA%\\Mednafen\\mednafen.exe"],
	},
	template: "{exe} {rom}",
	supportsArchives: true,
};

const meta = {
	title: "Components/EmulatorEditor",
	component: EmulatorEditor,
	parameters: {
		layout: "fullscreen",
		docs: {
			description: {
				component:
					"Author a custom emulator. The config always merged `emulators[]` over the built-ins by id — nothing could author one short of hand-editing config.json. The two fields that decide whether it works at all are the detection paths and the launch template, so both spell out their placeholder rules inline.",
			},
		},
	},
	args: { existing: undefined, open: true, onOpenChange: fn() },
} satisfies Meta<typeof EmulatorEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Add: empty form, Save disabled until id/name/template are all valid. */
export const AddNew: Story = {};

/** Edit: the id is frozen (it is the merge key), everything else is editable. */
export const EditExisting: Story = { args: { existing: MEDNAFEN } };

/**
 * Reusing a BUILT-IN id deliberately replaces that emulator's definition on this host —
 * the merge in `resolveEmulators` is meant to be used this way, and the dialog says so.
 */
export const ShadowingABuiltIn: Story = {
	args: {
		existing: {
			...MEDNAFEN,
			id: "retroarch",
			name: "RetroArch (custom build)",
			template: "{exe} -f -L {core} {rom}",
			detect: { linux: ["/opt/retroarch/bin/retroarch"], windows: [] },
		},
	},
};

/** The config save is rejected (ConfigInvalid) — the failure surfaces as a toast. */
export const SaveRejected: Story = {
	args: { existing: MEDNAFEN },
	parameters: { scenario: "errors" },
};
