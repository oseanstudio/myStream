import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "./table";

const meta: Meta<typeof Table> = {
	title: "table/Table",
	component: Table,
};

export default meta;

type Story = StoryObj<typeof Table>;

const rows = [
	{ name: "alpha", status: "Online", latency: "4 ms" },
	{ name: "beta", status: "Degraded", latency: "18 ms" },
	{ name: "gamma", status: "Offline", latency: "—" },
];

export const Default: Story = {
	render: () => (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Host</TableHead>
					<TableHead>Status</TableHead>
					<TableHead className="text-right">Latency</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<TableRow key={row.name}>
						<TableCell className="font-medium">{row.name}</TableCell>
						<TableCell>
							<Badge
								dot
								variant={
									row.status === "Online"
										? "success"
										: row.status === "Degraded"
											? "warn"
											: "error"
								}
							>
								{row.status}
							</Badge>
						</TableCell>
						<TableCell className="text-right">{row.latency}</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	),
};

export const SelectedRow: Story = {
	render: () => (
		<Table>
			<TableBody>
				<TableRow>
					<TableCell>Plain row</TableCell>
				</TableRow>
				<TableRow data-state="selected">
					<TableCell>Selected row</TableCell>
				</TableRow>
			</TableBody>
		</Table>
	),
};
