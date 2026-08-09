import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn, userEvent, within } from "storybook/test";
import { GameEditor } from "./game-editor";

// `onOpenChange` is a spy rather than real state so the dialog stays open for the
// canvas, the docs page and the screenshot pass. Interact freely — it will not close.
const meta = {
	title: "Components/GameEditor",
	component: GameEditor,
	parameters: {
		layout: "fullscreen",
		docs: {
			description: {
				component:
					"The per-game override editor: correct a title, and PICK the cover instead of trusting the art provider's first fuzzy hit. Search runs against the mock art endpoint, so the candidate list is live in every story — type a term and press Search.",
			},
		},
	},
	args: {
		externalId: "ps1/Vagrant Story (USA).chd",
		title: "Vagrant Story",
		override: undefined,
		open: true,
		onOpenChange: fn(),
	},
} satisfies Meta<typeof GameEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A game nobody has touched: empty title field, search seeded with the parsed title. */
export const Default: Story = {};

/** A corrected display title. Note the cover is still resolved separately from it. */
export const WithTitleOverride: Story = {
	args: {
		externalId: "ps1/ZOE2 (USA).chd",
		title: "Zone of the Enders: The 2nd Runner",
		override: { title: "Zone of the Enders: The 2nd Runner" },
	},
};

/**
 * A hand-picked cover. The pin short-circuits searching on every later sync, and
 * "Reset cover" is the only way back — so the pinned id is stated outright.
 */
export const PinnedCover: Story = {
	args: {
		override: {
			title: "Vagrant Story",
			artGameId: "steamgriddb:5407",
		},
	},
};

/**
 * First run has no SteamGridDB key, so the active provider is keyless libretro — which
 * has no searchable catalogue at all. The dialog must say so rather than show an empty
 * result list, which would read as "your game does not exist".
 */
export const NoSearchableProvider: Story = {
	parameters: { scenario: "firstRun" },
};

/** The search endpoint fails. The error arrives as a toast, not inline. */
export const SearchFails: Story = {
	parameters: { scenario: "errors" },
};

/**
 * Results, with covers — the state the picker exists for.
 *
 * Names alone do not disambiguate: "Super Metroid", "Super Metroid II" and "Super Metroid
 * (Remaster)" are the same three words. The fourth candidate deliberately has no cover, because a
 * provider returning a game it holds no art for must not break the row rhythm.
 */
export const WithResults: Story = {
	play: async ({ canvasElement }) => {
		const body = within(document.body);
		await userEvent.click(await body.findByRole("button", { name: /Search/ }));
		// The rows land once the mock transport's simulated latency clears.
		await body.findByRole("button", { name: /Super Metroid II/ });
		void canvasElement;
	},
};
