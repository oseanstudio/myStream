import type { Meta, StoryObj } from "@storybook/react-vite";
import { Skeleton, SkeletonText } from "./skeleton";

const meta: Meta<typeof Skeleton> = {
	title: "skeleton/Skeleton",
	component: Skeleton,
};

export default meta;

type Story = StoryObj<typeof Skeleton>;

export const Default: Story = {
	render: () => <Skeleton className="h-24 w-64" />,
};

export const Text: Story = {
	render: () => (
		<div className="flex w-64 flex-col gap-2">
			<SkeletonText className="w-full" />
			<SkeletonText className="w-5/6" />
			<SkeletonText className="w-2/3" />
		</div>
	),
};

export const CardPlaceholder: Story = {
	render: () => (
		<div className="flex w-72 flex-col gap-3">
			<Skeleton className="h-36 w-full" />
			<div className="flex items-center gap-3">
				<Skeleton className="size-10 rounded-full" />
				<div className="flex flex-1 flex-col gap-2">
					<SkeletonText className="w-1/2" />
					<SkeletonText className="w-full" />
				</div>
			</div>
		</div>
	),
};
