import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../button";
import { Crash, Problem } from "./index";

const meta: Meta<typeof Problem> = {
	title: "problem/Problem",
	component: Problem,
};

export default meta;

type Story = StoryObj<typeof Problem>;

export const NotFound: Story = {
	render: () => (
		<Problem
			title="Diese Seite gibt es nicht"
			body="Die Adresse stimmt nicht, oder die Rechnung wurde gelöscht"
		>
			<Button asChild>
				<a href="#home">Zu den Rechnungen</a>
			</Button>
		</Problem>
	),
};

/** An error boundary's fallback: generic copy, a Retry. */
export const Fallback: Story = {
	render: () => (
		<Crash
			title="Hier ist etwas schiefgelaufen"
			body="Die Seite ließ sich nicht laden. Versuch es gleich noch einmal"
			retryLabel="Erneut versuchen"
			onRetry={() => {}}
		/>
	),
};
