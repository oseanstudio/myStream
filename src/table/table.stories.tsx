import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "../badge";
import { Card, CardContent } from "../card";
import {
	day,
	INVOICES,
	money,
	STATUS_LABEL,
	STATUS_VARIANT,
} from "../data-table/fixtures";
import { ROW, ROW_GAP, staggerProps } from "../stagger";
import {
	MotionTableBody,
	MotionTableRow,
	RowDetails,
	Table,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	WIDE,
} from "./index";

const meta: Meta<typeof Table> = {
	title: "table/Table",
	component: Table,
};

export default meta;

type Story = StoryObj<typeof Table>;

/** `WIDE` columns hide below `md`; their values ride `RowDetails` under the first cell. */
export const Default: Story = {
	render: () => (
		<Card>
			<CardContent flush>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Nummer</TableHead>
							<TableHead className={WIDE}>Kunde</TableHead>
							<TableHead className={WIDE}>Fällig</TableHead>
							<TableHead className="text-right">Betrag</TableHead>
							<TableHead>Status</TableHead>
						</TableRow>
					</TableHeader>
					<MotionTableBody
						initial="from"
						animate="enter"
						{...staggerProps(ROW_GAP)}
					>
						{INVOICES.slice(0, 6).map((r) => (
							<MotionTableRow key={r.id} variants={ROW}>
								<TableCell className="font-medium">
									{r.number}
									<RowDetails>
										{r.customer} · {day(r.due)}
									</RowDetails>
								</TableCell>
								<TableCell className={WIDE}>{r.customer}</TableCell>
								<TableCell className={WIDE}>{day(r.due)}</TableCell>
								<TableCell className="text-right tabular-nums">
									{money(r.amount)}
								</TableCell>
								<TableCell>
									<Badge variant={STATUS_VARIANT[r.status]}>
										{STATUS_LABEL[r.status]}
									</Badge>
								</TableCell>
							</MotionTableRow>
						))}
					</MotionTableBody>
				</Table>
			</CardContent>
		</Card>
	),
};
