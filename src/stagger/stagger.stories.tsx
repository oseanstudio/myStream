import type { Meta, StoryObj } from "@storybook/react-vite";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "../button";
import { Card, CardContent } from "../card";
import { ROW, ROW_GAP, Stagger, staggerProps } from "./index";

const meta: Meta<typeof Stagger> = {
	title: "stagger/Stagger",
	component: Stagger,
};

export default meta;

type Story = StoryObj<typeof Stagger>;

/** Fourteen rows: the eleventh on start with the tenth. */
export const Rows: Story = {
	render: () => {
		const [nonce, setNonce] = useState(0);
		return (
			<div className="flex max-w-md flex-col gap-card">
				<Button variant="outline" onClick={() => setNonce((n) => n + 1)}>
					Replay
				</Button>
				<Card key={nonce}>
					<CardContent>
						<motion.ul
							initial="from"
							animate="enter"
							{...staggerProps(ROW_GAP)}
							className="divide-y"
						>
							{Array.from({ length: 14 }, (_, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a static demo list.
								<motion.li key={i} variants={ROW} className="py-3 text-sm">
									Row {i + 1}
								</motion.li>
							))}
						</motion.ul>
					</CardContent>
				</Card>
			</div>
		);
	},
};

/** A group with no driving ancestor drives itself with `root`. */
export const RootGroup: Story = {
	render: () => (
		<Stagger root className="grid max-w-md grid-cols-3 gap-3">
			{["One", "Two", "Three"].map((t) => (
				<Card key={t}>
					<CardContent className="text-sm">{t}</CardContent>
				</Card>
			))}
		</Stagger>
	),
};
