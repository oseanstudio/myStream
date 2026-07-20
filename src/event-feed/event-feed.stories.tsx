import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef, useState } from "react";
import { EventFeed, type EventFeedItem } from "./index";

const meta: Meta<typeof EventFeed> = {
	title: "event-feed/EventFeed",
	component: EventFeed,
	argTypes: {
		maxHeight: { control: "text" },
	},
};

export default meta;

type Story = StoryObj<typeof EventFeed>;

const BASE = Date.now();

const HISTORY: ReadonlyArray<EventFeedItem> = [
	{ id: "1", at: BASE - 50_000, text: "Sync started (3 sources)" },
	{ id: "2", at: BASE - 46_000, text: "Scanning C:\\Games\\ROMs" },
	{ id: "3", at: BASE - 41_000, text: "217 entries found", level: "info" },
	{
		id: "4",
		at: BASE - 33_000,
		text: "Skipped 2 files with unknown extension",
		level: "warn",
	},
	{
		id: "5",
		at: BASE - 21_000,
		text: "Cover download failed for “Blast Corps”",
		level: "error",
	},
	{ id: "6", at: BASE - 9_000, text: "Sync finished in 41 s" },
];

export const Default: Story = {
	args: { items: HISTORY },
	render: (args) => (
		<div className="max-w-xl rounded-card bg-neutral/40 p-padding-card ring-1 ring-accent/40">
			<EventFeed {...args} />
		</div>
	),
};

const SAMPLES: ReadonlyArray<{ text: string; level?: EventFeedItem["level"] }> =
	[
		{ text: "Heartbeat OK" },
		{ text: "Scanning source…" },
		{ text: "Entry added: Super Metroid" },
		{ text: "Slow response from backend", level: "warn" },
		{ text: "Metadata fetch failed", level: "error" },
	];

export const Live: Story = {
	render: () => {
		const [items, setItems] = useState<ReadonlyArray<EventFeedItem>>(HISTORY);
		const counter = useRef(0);
		useEffect(() => {
			const timer = setInterval(() => {
				counter.current += 1;
				const sample = SAMPLES[counter.current % SAMPLES.length] ?? SAMPLES[0];
				setItems((prev) => [
					...prev.slice(-49),
					{
						id: `live-${counter.current}`,
						at: Date.now(),
						text: sample?.text ?? "…",
						level: sample?.level,
					},
				]);
			}, 900);
			return () => clearInterval(timer);
		}, []);
		return (
			<div className="max-w-xl rounded-card bg-neutral/40 p-padding-card ring-1 ring-accent/40">
				<p className="pb-2 text-main/60 text-sm">
					Sticks to the bottom — scroll up to pause, back down to re-stick.
				</p>
				<EventFeed items={items} maxHeight="12rem" />
			</div>
		);
	},
};

export const Empty: Story = {
	render: () => (
		<div className="max-w-xl rounded-card bg-neutral/40 p-padding-card ring-1 ring-accent/40">
			<EventFeed items={[]} empty={<span>No events yet</span>} />
		</div>
	),
};
