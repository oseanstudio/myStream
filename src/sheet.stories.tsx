import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { InputText } from "./form/input-text";
import { Label } from "./form/label";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "./sheet";

const meta: Meta<typeof Sheet> = {
	title: "Sheet",
	component: Sheet,
};

export default meta;

type Story = StoryObj<typeof Sheet>;

const Customer = ({
	side,
	size,
	closeLabel,
	defaultOpen,
	rows = 2,
}: {
	side?: "right" | "left" | "bottom";
	size?: "default" | "lg" | "xl";
	closeLabel?: string;
	defaultOpen?: boolean;
	rows?: number;
}) => (
	<Sheet defaultOpen={defaultOpen}>
		<SheetTrigger asChild>
			<Button variant="outline">Edit customer</Button>
		</SheetTrigger>
		<SheetContent side={side} size={size} closeLabel={closeLabel}>
			<SheetHeader>
				<SheetTitle>Edit customer</SheetTitle>
				<SheetDescription>Changes apply to new invoices only.</SheetDescription>
			</SheetHeader>
			<div className="flex flex-col gap-4">
				{[...Array(rows).keys()].map((i) => (
					<div key={i} className="flex flex-col gap-2">
						<Label htmlFor={`field-${i}`}>Field {i + 1}</Label>
						<InputText id={`field-${i}`} defaultValue="Example" />
					</div>
				))}
			</div>
			<SheetFooter>
				<SheetClose asChild>
					<Button variant="outline">Cancel</Button>
				</SheetClose>
				<Button>Save</Button>
			</SheetFooter>
		</SheetContent>
	</Sheet>
);

export const Right: Story = { render: () => <Customer /> };

export const RightOpen: Story = {
	render: () => <Customer defaultOpen closeLabel="Close" />,
};

export const Left: Story = {
	render: () => <Customer side="left" defaultOpen closeLabel="Close" />,
};

export const Bottom: Story = {
	render: () => <Customer side="bottom" defaultOpen closeLabel="Close" />,
};

export const Large: Story = {
	render: () => <Customer size="lg" defaultOpen closeLabel="Close" />,
};

export const ExtraLarge: Story = {
	render: () => <Customer size="xl" defaultOpen closeLabel="Close" />,
};

/** Content longer than the screen scrolls inside the panel. */
export const Scrolling: Story = {
	render: () => <Customer defaultOpen rows={24} closeLabel="Close" />,
};

/** No `closeLabel`, no close button: Escape, the backdrop and Cancel still close it. */
export const WithoutCloseButton: Story = {
	render: () => <Customer defaultOpen />,
};
