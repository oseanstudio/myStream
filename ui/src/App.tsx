// The app frame: kit router (flat routes, console deep-link bridge) inside the shared
// PluginShell chrome. Pages own their data; the shell owns navigation + the toaster.
import { createPluginRouter, useIsEmbedded } from "@punktfunk/plugin-kit/react";
import {
	PluginShell,
	type PluginShellNavItem,
} from "@unom/app-ui/plugin-shell";
import { Activity, Stethoscope, Usb, Waypoints } from "lucide-react";
import type { FC } from "react";
import { Attribution } from "@/components/attribution";
import { DevicesPage } from "@/pages/devices";
import { DiagnosticsPage } from "@/pages/diagnostics";
import { OverviewPage } from "@/pages/overview";
import { RulesPage } from "@/pages/rules";
import { type PageProps, ROUTES, type Route } from "@/routes";

const { usePluginRoute } = createPluginRouter(ROUTES, "overview");

const NAV: ReadonlyArray<PluginShellNavItem> = [
	{ id: "overview", label: "Overview", icon: Activity },
	{ id: "devices", label: "Devices", icon: Usb },
	{ id: "rules", label: "Rules", icon: Waypoints },
	{ id: "diagnostics", label: "Diagnostics", icon: Stethoscope },
];

const PAGES: Record<Route, FC<PageProps>> = {
	overview: OverviewPage,
	devices: DevicesPage,
	rules: RulesPage,
	diagnostics: DiagnosticsPage,
};

/** Only shown in a standalone tab — embedded in the console, the console is the chrome. */
const StandaloneHeader = () => (
	<div className="flex items-center gap-2 font-medium text-muted-foreground text-sm">
		<Usb className="size-4 text-primary" />
		VirtualHere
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
			<Attribution />
		</PluginShell>
	);
};
