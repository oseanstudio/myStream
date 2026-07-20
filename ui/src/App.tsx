// The app frame: kit router (flat routes, console deep-link bridge) inside the shared
// PluginShell chrome. Pages own their data; the shell owns navigation + the toaster.

import { createPluginRouter, useIsEmbedded } from "@punktfunk/plugin-kit/react";
import {
	PluginShell,
	type PluginShellNavItem,
} from "@unom/app-ui/plugin-shell";
import { LayoutDashboard, LibraryBig, Settings2 } from "lucide-react";
import type { FC } from "react";
import { LibraryPage } from "@/pages/library";
import { OverviewPage } from "@/pages/overview";
import { SettingsPage } from "@/pages/settings";
import { type PageProps, ROUTES, type Route } from "@/routes";

const { usePluginRoute } = createPluginRouter(ROUTES, "overview");

const NAV: ReadonlyArray<PluginShellNavItem> = [
	{ id: "overview", label: "Overview", icon: LayoutDashboard },
	{ id: "library", label: "Library", icon: LibraryBig },
	{ id: "settings", label: "Settings", icon: Settings2 },
];

const PAGES: Record<Route, FC<PageProps>> = {
	overview: OverviewPage,
	library: LibraryPage,
	settings: SettingsPage,
};

/** Only shown in a standalone tab — embedded in the console, the console is the chrome. */
const StandaloneHeader = () => (
	<div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
		<LibraryBig className="size-4 text-primary" />
		Playnite
	</div>
);

export const App = () => {
	const { route, navigate } = usePluginRoute();
	const embedded = useIsEmbedded();
	const Page = PAGES[route];
	return (
		<PluginShell
			nav={NAV}
			active={route}
			onNavigate={(id) => navigate(id as Route)}
			standaloneHeader={embedded ? undefined : <StandaloneHeader />}
		>
			<Page navigate={navigate} />
		</PluginShell>
	);
};
