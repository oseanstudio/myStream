import type { Meta, StoryObj } from "@storybook/react-vite";
import { Label } from "@unom/ui/form/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "./index";

const meta: Meta<typeof SelectTrigger> = {
	title: "select/Select",
	component: SelectTrigger,
};

export default meta;

type Story = StoryObj<typeof SelectTrigger>;

/** Left as it is a trigger fills its row; `block={false}` hugs the value. */
export const Default: Story = {
	render: () => (
		<div className="grid max-w-sm gap-6 p-4">
			{[true, false].map((block) => (
				<div key={String(block)} className="grid gap-2">
					<Label htmlFor={`terms-${block}`}>Zahlungsziel</Label>
					<Select defaultValue="14">
						<SelectTrigger id={`terms-${block}`} block={block}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="0">Sofort</SelectItem>
							<SelectItem value="14">14 Tage</SelectItem>
							<SelectItem value="30">30 Tage</SelectItem>
						</SelectContent>
					</Select>
				</div>
			))}
		</div>
	),
};
