import type { Meta, StoryObj } from "@storybook/react-vite";
import { Avatar } from "./avatar";

const meta: Meta<typeof Avatar> = {
	title: "Avatar",
	component: Avatar,
	args: { name: "Ada Lovelace" },
};

export default meta;

type Story = StoryObj<typeof Avatar>;

// A 1×1 SVG, so the story needs no network.
const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#8a7cf5"/><circle cx="20" cy="16" r="7" fill="#fff"/><path d="M6 40a14 14 0 0 1 28 0z" fill="#fff"/></svg>',
)}`;

export const Initials: Story = {};

export const WithPicture: Story = { args: { src: PICTURE } };

/** A picture that fails to load falls back to the initials. */
export const BrokenPicture: Story = {
	args: { src: "http://localhost:1/missing.png" },
};

export const Sizes: Story = {
	render: () => (
		<div className="flex items-end gap-3">
			<Avatar name="Ada Lovelace" size="sm" />
			<Avatar name="Ada Lovelace" size="md" />
			<Avatar name="Ada Lovelace" />
			<Avatar name="Ada Lovelace" size="lg" />
			<Avatar name="Ada Lovelace" size="sm" src={PICTURE} />
			<Avatar name="Ada Lovelace" size="md" src={PICTURE} />
			<Avatar name="Ada Lovelace" src={PICTURE} />
			<Avatar name="Ada Lovelace" size="lg" src={PICTURE} />
		</div>
	),
};

export const Names: Story = {
	render: () => (
		<div className="flex items-center gap-3">
			<Avatar name="Madonna" />
			<Avatar name="Jean-Luc Picard" />
			<Avatar name="ludwig van beethoven" />
			<Avatar name="Émile Zola" />
			<Avatar name="" />
		</div>
	),
};

/** The name is written beside the avatar, so the picture has an empty `alt` and the initials are hidden. */
export const Decorative: Story = {
	render: () => (
		<div className="flex items-center gap-2 text-sm">
			<Avatar name="Ada Lovelace" decorative />
			Ada Lovelace
		</div>
	),
};
