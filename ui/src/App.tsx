// The app frame: the plugin's own router inside the shared PluginShell chrome. Pages own their
// data; the shell owns navigation, the toaster and the live feeds.

import { useAtomMount } from "@effect/atom-react";
import { useIsEmbedded } from "@punktfunk/plugin-kit/react";
import {
	PluginShell,
	type PluginShellNavItem,
} from "@unom/app-ui/plugin-shell";
import { Cpu, FolderOpen, Gamepad2, House, Settings2 } from "lucide-react";
import type { FC } from "react";
import { liveAtom } from "@/data/atoms";
import { GamePage } from "@/pages/game";
import { GamesPage } from "@/pages/games";
import { HomePage } from "@/pages/home";
import { SettingsPage } from "@/pages/settings";
import { SourcesPage } from "@/pages/sources";
import { SystemsPage } from "@/pages/systems";
import { gameOf, type Page, type PageProps, useRoute } from "@/routes";

const NAV: ReadonlyArray<PluginShellNavItem> = [
	{ id: "home", label: "Home", icon: House },
	{ id: "games", label: "Games", icon: Gamepad2 },
	{ id: "systems", label: "Systems", icon: Cpu },
	{ id: "sources", label: "Sources", icon: FolderOpen },
	{ id: "settings", label: "Settings", icon: Settings2 },
];

const PAGES: Record<Page, FC<PageProps>> = {
	home: HomePage,
	games: GamesPage,
	systems: SystemsPage,
	sources: SourcesPage,
	settings: SettingsPage,
};

/** Only in a standalone tab; embedded, the console is the chrome. */
const StandaloneHeader = () => (
	<div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
		<Gamepad2 className="size-4 text-primary" />
		ROM Manager
	</div>
);

export const App = () => {
	const { route, navigate } = useRoute();
	const embedded = useIsEmbedded();
	useAtomMount(liveAtom);
	const game = gameOf(route);
	const Page = game === undefined ? PAGES[route as Page] : undefined;
	return (
		<PluginShell
			nav={NAV}
			active={game === undefined ? route : "games"}
			onNavigate={(id) => navigate(id as Page)}
			standaloneHeader={embedded ? undefined : <StandaloneHeader />}
		>
			{Page ? (
				<Page navigate={navigate} />
			) : (
				<GamePage id={game ?? ""} navigate={navigate} />
			)}
		</PluginShell>
	);
};
