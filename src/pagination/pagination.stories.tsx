import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { LoadMore, Pagination } from "./index";

const meta: Meta<typeof Pagination> = {
	title: "pagination/Pagination",
	component: Pagination,
};

export default meta;

type Story = StoryObj<typeof Pagination>;

const labels = {
	label: "Seiten",
	range: ({ from, to, total }: { from: number; to: number; total: number }) =>
		`${from}–${to} von ${total}`,
	previous: "Vorherige Seite",
	next: "Nächste Seite",
	pageSize: "Zeilen pro Seite",
};

/** Previous is disabled on the first page, next on the last. */
export const Default: Story = {
	render: () => {
		const [page, setPage] = useState(1);
		const [pageSize, setPageSize] = useState(25);
		return (
			<div className="max-w-2xl p-4">
				<Pagination
					page={page}
					pageSize={pageSize}
					total={213}
					onPage={setPage}
					pageSizes={[10, 25, 50]}
					onPageSize={(n) => {
						setPageSize(n);
						setPage(1);
					}}
					labels={labels}
				/>
			</div>
		);
	},
};

export const LastPage: Story = {
	render: () => (
		<div className="max-w-2xl p-4">
			<Pagination
				page={9}
				pageSize={25}
				total={213}
				onPage={() => {}}
				labels={labels}
			/>
		</div>
	),
};

/** A list that grows instead of paging. */
export const Load: Story = {
	render: () => {
		const [busy, setBusy] = useState(false);
		return (
			<div className="max-w-2xl p-4">
				<LoadMore
					hasMore
					busy={busy}
					label="Ältere Einträge laden"
					onMore={() => {
						setBusy(true);
						setTimeout(() => setBusy(false), 1500);
					}}
				/>
			</div>
		);
	},
};
