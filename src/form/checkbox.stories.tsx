import type { Meta, StoryObj } from "@storybook/react-vite";
import { motion } from "motion/react";
import { useState } from "react";
import { Checkbox } from "./checkbox";

const meta: Meta<typeof Checkbox> = {
	title: "form/Checkbox",
	component: Checkbox,
	argTypes: {
		disabled: { control: "boolean" },
		defaultChecked: { control: "boolean" },
	},
};

export default meta;

type Story = StoryObj<typeof Checkbox>;

export const Default: Story = {};

export const DefaultChecked: Story = { args: { defaultChecked: true } };

export const Disabled: Story = { args: { disabled: true } };

export const Controlled: Story = {
	render: () => {
		const [checked, setChecked] = useState<boolean | "indeterminate">(false);
		return (
			<div className="flex items-center gap-2 text-sm">
				<Checkbox
					id="checkbox-controlled"
					checked={checked}
					onCheckedChange={setChecked}
				/>
				<label htmlFor="checkbox-controlled">
					Toggle me — state: {String(checked)}
				</label>
			</div>
		);
	},
};

export const WithLabel: Story = {
	render: () => (
		<div className="flex items-center gap-2 text-sm">
			<Checkbox id="checkbox-with-label" defaultChecked />
			<label htmlFor="checkbox-with-label">I agree to the terms</label>
		</div>
	),
};

export const Indeterminate: Story = {
	args: { checked: "indeterminate" },
};

export const EnterAnimation: Story = {
	render: () => {
		const [nonce, setNonce] = useState(0);
		return (
			<div className="flex flex-col items-start gap-3">
				<button
					type="button"
					onClick={() => setNonce((n) => n + 1)}
					className="rounded-button bg-primary px-3 py-1 text-sm text-neutral"
				>
					Replay enter
				</button>
				<motion.div
					key={nonce}
					initial="from"
					animate="enter"
					transition={{ delayChildren: 0.05, staggerChildren: 0.08 }}
					className="flex items-center gap-3"
				>
					<Checkbox />
					<Checkbox defaultChecked />
					<Checkbox />
					<Checkbox defaultChecked />
					<Checkbox />
				</motion.div>
			</div>
		);
	},
};

/** Opt-in `quiet`: the unchecked border in the quiet text colour, which a field border is not on a card. */
export const Quiet: Story = {
	render: () => (
		<div className="flex flex-col gap-3">
			{[false, true].map((quiet) => (
				<div key={String(quiet)} className="flex items-center gap-4 text-sm">
					<Checkbox quiet={quiet} aria-label={quiet ? "Quiet" : "Default"} />
					<Checkbox quiet={quiet} defaultChecked aria-label="Checked" />
					<Checkbox quiet={quiet} disabled aria-label="Disabled" />
					<span>{quiet ? "quiet" : "default"}</span>
				</div>
			))}
		</div>
	),
};
