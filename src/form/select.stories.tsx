import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/button";
import { InputText } from "./input-text";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "./select";

const meta: Meta<typeof Select> = {
	title: "form/Select",
	component: Select,
};

export default meta;

type Story = StoryObj<typeof Select>;

const Providers = ({ size }: { size?: "sm" | "default" }) => (
	<Select defaultValue="steamgriddb">
		<SelectTrigger size={size} className="w-56">
			<SelectValue />
		</SelectTrigger>
		<SelectContent>
			<SelectItem value="auto">auto</SelectItem>
			<SelectItem value="steamgriddb">steamgriddb</SelectItem>
			<SelectItem value="libretro">libretro</SelectItem>
		</SelectContent>
	</Select>
);

export const Default: Story = { render: () => <Providers /> };

export const Small: Story = { render: () => <Providers size="sm" /> };

/** Nothing chosen — the placeholder has to be legible, not a background tone. */
export const Placeholder: Story = {
	render: () => (
		<Select>
			<SelectTrigger className="w-56">
				<SelectValue placeholder="Pick a provider…" />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="auto">auto</SelectItem>
				<SelectItem value="steamgriddb">steamgriddb</SelectItem>
			</SelectContent>
		</Select>
	),
};

export const Disabled: Story = {
	render: () => (
		<Select disabled defaultValue="auto">
			<SelectTrigger className="w-56">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="auto">auto</SelectItem>
			</SelectContent>
		</Select>
	),
};

export const Grouped: Story = {
	render: () => (
		<Select defaultValue="snes9x">
			<SelectTrigger className="w-56">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					<SelectLabel>Nintendo</SelectLabel>
					<SelectItem value="snes9x">snes9x</SelectItem>
					<SelectItem value="mesen">mesen</SelectItem>
				</SelectGroup>
				<SelectGroup>
					<SelectLabel>Sony</SelectLabel>
					<SelectItem value="beetle-psx">beetle-psx</SelectItem>
				</SelectGroup>
			</SelectContent>
		</Select>
	),
};

/**
 * The story this component needed and never had.
 *
 * A select is almost never alone — it sits in a row with text inputs and buttons, and that row is
 * where it has to look like it belongs. Three regressions are visible here the moment they return:
 * a trigger taller or shorter than the field beside it, a border or focus ring in a different
 * colour from the input's, and a chevron so faint the control stops reading as a select.
 *
 * Tab through it: every focus ring in the row should be the same colour and weight.
 */
export const InAFormRow: Story = {
	render: () => (
		<div className="flex w-full max-w-2xl items-center gap-2">
			<InputText placeholder="/roms/snes" aria-label="Directory" />
			<Providers />
			<Button size="input">Add</Button>
		</div>
	),
};

/** Opt-ins: `block` makes the trigger `w-full`, `wash` highlights the item with `bg-primary/15`. */
export const BlockAndWash: Story = {
	render: () => (
		<div className="w-72">
			<Select defaultValue="steamgriddb">
				<SelectTrigger block>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem wash value="auto">
						auto
					</SelectItem>
					<SelectItem wash value="steamgriddb">
						steamgriddb
					</SelectItem>
					<SelectItem wash value="libretro">
						libretro
					</SelectItem>
				</SelectContent>
			</Select>
		</div>
	),
};
