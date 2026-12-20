import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../button";
import { Card, CardContent } from "../card";
import { Stepper } from "./index";

const meta: Meta<typeof Stepper> = {
	title: "stepper/Stepper",
	component: Stepper,
};

export default meta;

type Story = StoryObj<typeof Stepper>;

const STEPS = [
	{ id: "customer", label: "Kunde", description: "Wer zahlt?" },
	{ id: "items", label: "Positionen", description: "Was wurde geleistet?" },
	{ id: "terms", label: "Zahlungsbedingungen", description: "Ziel und Skonto" },
	{ id: "review", label: "Prüfen", description: "Vorschau und Versand" },
];

const labels = {
	list: "Fortschritt",
	done: "erledigt",
	current: "aktueller Schritt",
	upcoming: "noch offen",
};

/** Horizontal from `sm`, stacked on a phone; Next and Back move the current step. */
export const Invoice: Story = {
	render: () => {
		const [i, setI] = useState(1);
		const current = STEPS[i]?.id ?? null;
		return (
			<Card className="max-w-3xl">
				<CardContent className="grid gap-6">
					<Stepper steps={STEPS} current={current} labels={labels} />
					<div className="flex gap-2">
						<Button
							variant="outline"
							disabled={i === 0}
							onClick={() => setI(i - 1)}
						>
							Zurück
						</Button>
						<Button onClick={() => setI(i + 1)} disabled={i >= STEPS.length}>
							{i === STEPS.length - 1 ? "Abschließen" : "Weiter"}
						</Button>
					</div>
				</CardContent>
			</Card>
		);
	},
};

/** English, no descriptions, every step done. */
export const Finished: Story = {
	render: () => (
		<div className="max-w-xl p-4">
			<Stepper
				steps={[
					{ id: "a", label: "Details" },
					{ id: "b", label: "Payment" },
					{ id: "c", label: "Confirm" },
				]}
				current={null}
				labels={{
					list: "Progress",
					done: "done",
					current: "current step",
					upcoming: "not started",
				}}
			/>
		</div>
	),
};
