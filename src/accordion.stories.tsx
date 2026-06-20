import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "./accordion";

const meta: Meta<typeof Accordion> = {
	title: "accordion/Accordion",
	component: Accordion,
};

export default meta;

type Story = StoryObj<typeof Accordion>;

export const Single: Story = {
	render: () => (
		<Accordion type="single" collapsible defaultValue="item-1">
			<AccordionItem value="item-1">
				<AccordionTrigger>Is it accessible?</AccordionTrigger>
				<AccordionContent>
					Yes. It adheres to the WAI-ARIA design pattern.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="item-2">
				<AccordionTrigger>Is it animated?</AccordionTrigger>
				<AccordionContent>
					Yes — it uses the @unom/ui accordion animation tokens.
				</AccordionContent>
			</AccordionItem>
			<AccordionItem value="item-3">
				<AccordionTrigger>Can I open many at once?</AccordionTrigger>
				<AccordionContent>
					Switch <code>type</code> to <code>"multiple"</code>.
				</AccordionContent>
			</AccordionItem>
		</Accordion>
	),
};

export const Multiple: Story = {
	render: () => (
		<Accordion type="multiple" defaultValue={["a", "b"]}>
			<AccordionItem value="a">
				<AccordionTrigger>First</AccordionTrigger>
				<AccordionContent>First content.</AccordionContent>
			</AccordionItem>
			<AccordionItem value="b">
				<AccordionTrigger>Second</AccordionTrigger>
				<AccordionContent>Second content.</AccordionContent>
			</AccordionItem>
			<AccordionItem value="c">
				<AccordionTrigger>Third</AccordionTrigger>
				<AccordionContent>Third content.</AccordionContent>
			</AccordionItem>
		</Accordion>
	),
};
