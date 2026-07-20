import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnimatedButton } from "@unom/ui/button";
import Text from "@unom/ui/text";
import { toast } from "@unom/ui/toast";
import {
	FolderSearch,
	Gamepad2,
	LayoutDashboard,
	ScrollText,
	Settings,
} from "lucide-react";
import { useState } from "react";
import { PluginShell } from "./index";

const meta: Meta<typeof PluginShell> = {
	title: "plugin-shell/PluginShell",
	component: PluginShell,
	argTypes: {
		toaster: { control: "boolean" },
		maxWidth: { control: "text" },
	},
};

export default meta;

type Story = StoryObj<typeof PluginShell>;

const NAV = [
	{ id: "overview", label: "Overview", icon: LayoutDashboard },
	{ id: "library", label: "Library", icon: Gamepad2 },
	{ id: "sources", label: "Sources", icon: FolderSearch },
	{ id: "settings", label: "Settings", icon: Settings },
];

export const Default: Story = {
	render: () => {
		const [active, setActive] = useState("overview");
		return (
			<PluginShell nav={NAV} active={active} onNavigate={setActive}>
				<div className="flex flex-col gap-4">
					<Text tag="h3" className="font-semibold text-xl">
						{NAV.find((n) => n.id === active)?.label}
					</Text>
					<p className="text-main/60">
						Content for the “{active}” tab. Switching tabs replays the entry
						stagger.
					</p>
					<div>
						<AnimatedButton onClick={() => toast.success("Saved")}>
							Show a toast
						</AnimatedButton>
					</div>
				</div>
			</PluginShell>
		);
	},
};

export const WithStandaloneHeader: Story = {
	render: () => {
		const [active, setActive] = useState("overview");
		return (
			<PluginShell
				nav={NAV}
				active={active}
				onNavigate={setActive}
				standaloneHeader={
					<div className="border-accent/20 border-b bg-neutral/40 px-4 py-3 font-semibold text-main">
						ROM Manager
					</div>
				}
			>
				<p className="text-main/60">
					The header slot is only filled when the plugin runs standalone — the
					caller decides via its own embedded check.
				</p>
			</PluginShell>
		);
	},
};

export const ManyTabsScroll: Story = {
	render: () => {
		const [active, setActive] = useState("tab-0");
		const nav = Array.from({ length: 12 }, (_, i) => ({
			id: `tab-${i}`,
			label: `Section ${i + 1}`,
			icon: ScrollText,
		}));
		return (
			<PluginShell
				nav={nav}
				active={active}
				onNavigate={setActive}
				maxWidth="max-w-xl"
				toaster={false}
			>
				<p className="text-main/60">
					On narrow columns the pill strip scrolls horizontally without wrapping
					(scrollbar hidden).
				</p>
			</PluginShell>
		);
	},
};
