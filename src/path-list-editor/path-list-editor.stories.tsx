import type { Meta, StoryObj } from "@storybook/react-vite";
import { EmptyState } from "@unom/ui/empty-state";
import { Switch } from "@unom/ui/form/switch";
import { FolderOpen } from "lucide-react";
import { useState } from "react";
import { PathListEditor } from "./index";

const meta: Meta<typeof PathListEditor> = {
	title: "path-list-editor/PathListEditor",
	component: PathListEditor,
};

export default meta;

type Story = StoryObj<typeof PathListEditor>;

type ScanFolder = { path: string; enabled: boolean };

export const WithExtras: Story = {
	render: () => {
		const [items, setItems] = useState<ReadonlyArray<ScanFolder>>([
			{ path: "C:\\Games\\ROMs", enabled: true },
			{ path: "D:\\Emulation\\ROMs", enabled: false },
		]);
		return (
			<PathListEditor
				className="max-w-xl"
				items={items}
				onChange={setItems}
				path={{
					get: (item) => item.path,
					set: (item, path) => ({ ...item, path }),
					placeholder: "C:\\path\\to\\folder",
				}}
				makeItem={(path) => ({ path, enabled: true })}
				renderExtras={(item, _index, update) => (
					<Switch
						aria-label="Enabled"
						checked={item.enabled}
						onCheckedChange={(enabled) => update({ ...item, enabled })}
					/>
				)}
				addLabel="Add folder"
			/>
		);
	},
};

export const PlainStrings: Story = {
	render: () => {
		const [items, setItems] = useState<ReadonlyArray<string>>([
			"/home/deck/ROMs",
			"/run/media/mmcblk0p1/Emulation",
		]);
		return (
			<PathListEditor
				className="max-w-xl"
				items={items}
				onChange={setItems}
				path={{
					get: (item) => item,
					set: (_item, value) => value,
					placeholder: "/path/to/folder",
				}}
				makeItem={(path) => path}
				addLabel="Add path"
			/>
		);
	},
};

export const Empty: Story = {
	render: () => {
		const [items, setItems] = useState<ReadonlyArray<string>>([]);
		return (
			<PathListEditor
				className="max-w-xl"
				items={items}
				onChange={setItems}
				path={{
					get: (item) => item,
					set: (_item, value) => value,
					placeholder: "/path/to/folder",
				}}
				makeItem={(path) => path}
				addLabel="Add path"
				empty={
					<EmptyState
						icon={FolderOpen}
						title="No folders yet"
						description="Add a folder to start scanning."
					/>
				}
			/>
		);
	},
};
