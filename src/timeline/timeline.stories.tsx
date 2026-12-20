import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	BadgeEuro,
	BellRing,
	FilePlus2,
	Mail,
	MailWarning,
	Pencil,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "../card";
import { Timeline } from "./index";

const meta: Meta<typeof Timeline> = {
	title: "timeline/Timeline",
	component: Timeline,
};

export default meta;

type Story = StoryObj<typeof Timeline>;

const NOW = new Date("2026-12-20T12:00:00+01:00");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

/** An invoice's history, newest first, in German: tones for sent, overdue, reminded and paid. */
export const Invoice: Story = {
	render: () => (
		<Card className="max-w-xl">
			<CardHeader>
				<CardTitle>Verlauf</CardTitle>
			</CardHeader>
			<CardContent>
				<Timeline
					label="Verlauf der Rechnung RE-2026-0044"
					locale="de-DE"
					now={NOW}
					events={[
						{
							id: "e6",
							at: ago(35),
							tone: "success",
							icon: BadgeEuro,
							title: "Zahlung eingegangen",
							body: "3.213,75 € per Überweisung, zugeordnet zu RE-2026-0044",
							actor: "Bankabgleich",
						},
						{
							id: "e5",
							at: ago(60 * 26),
							tone: "warn",
							icon: BellRing,
							title: "Zahlungserinnerung gesendet",
							body: "Die Rechnung war seit 12 Tagen überfällig",
							actor: "Anna Möller",
						},
						{
							id: "e4",
							at: ago(60 * 24 * 13),
							tone: "error",
							icon: MailWarning,
							title: "Zustellung fehlgeschlagen",
							body: "Das Postfach von kontakt@hoffmann-weissenfels.example ist voll",
							actor: "Mailserver",
						},
						{
							id: "e3",
							at: ago(60 * 24 * 13 + 5),
							tone: "info",
							icon: Mail,
							title: "Per E-Mail versendet",
							actor: "Anna Möller",
						},
						{
							id: "e2",
							at: ago(60 * 24 * 14),
							icon: Pencil,
							title: "Position „Schulung“ geändert",
							actor: "Jonas Weber",
						},
						{
							id: "e1",
							at: ago(60 * 24 * 40),
							icon: FilePlus2,
							title: "Rechnung erstellt",
							actor: "Jonas Weber",
						},
					]}
				/>
			</CardContent>
		</Card>
	),
};

/** English, `en-GB`, a plain dot without an icon, and a time in the future. */
export const Plain: Story = {
	render: () => (
		<div className="max-w-md p-4">
			<Timeline
				label="History"
				locale="en-GB"
				now={NOW}
				events={[
					{
						id: "n1",
						at: ago(-60 * 24 * 3),
						tone: "info",
						title: "Reminder scheduled",
					},
					{
						id: "n2",
						at: ago(2),
						title: "Opened by the customer",
						body: "From Köln, on a phone",
					},
					{ id: "n3", at: ago(60 * 5), title: "Sent", actor: "Anna Möller" },
					{
						id: "n4",
						at: ago(60 * 24 * 90),
						title: "Created",
						actor: "Jonas Weber",
					},
				]}
			/>
		</div>
	),
};
