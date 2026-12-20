import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "../badge";
import { Card, CardContent, CardHeader, CardTitle } from "../card";
import { DescriptionItem, DescriptionList } from "./index";

const meta: Meta<typeof DescriptionList> = {
	title: "description-list/DescriptionList",
	component: DescriptionList,
	argTypes: { columns: { control: "select", options: [1, 2, 3, 4] } },
};

export default meta;

type Story = StoryObj<typeof DescriptionList>;

export const Default: Story = {
	args: { columns: 3 },
	render: (args) => (
		<Card>
			<CardHeader>
				<CardTitle>RE-2026-0044</CardTitle>
			</CardHeader>
			<CardContent>
				<DescriptionList {...args}>
					<DescriptionItem term="Kunde">
						Ingenieurbüro Hoffmann-Weißenfels PartG mbB
					</DescriptionItem>
					<DescriptionItem term="Rechnungsdatum">10.11.2026</DescriptionItem>
					<DescriptionItem term="Fällig am">24.11.2026</DescriptionItem>
					<DescriptionItem term="Netto" numeric>
						10.487,82 €
					</DescriptionItem>
					<DescriptionItem term="Umsatzsteuer 19 %" numeric>
						1.992,68 €
					</DescriptionItem>
					<DescriptionItem term="Brutto" numeric>
						12.480,50 €
					</DescriptionItem>
					<DescriptionItem term="IBAN">
						<span className="font-mono text-xs">
							DE89 3704 0044 0532 0130 00
						</span>
					</DescriptionItem>
					<DescriptionItem term="Kennzeichen" wide>
						<span className="flex flex-wrap gap-1.5">
							<Badge variant="error">Überfällig</Badge>
							<Badge variant="outline">Reverse Charge</Badge>
							<Badge variant="secondary">Dauerauftrag</Badge>
						</span>
					</DescriptionItem>
				</DescriptionList>
			</CardContent>
		</Card>
	),
};
