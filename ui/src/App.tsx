import { useEffect, useState } from "react";
import { ToastHost } from "./components.js";
import { Emulators } from "./pages/Emulators.js";
import { Games } from "./pages/Games.js";
import { Setup } from "./pages/Setup.js";
import { Sync } from "./pages/Sync.js";

const TABS = [
	{ id: "setup", label: "Setup", Page: Setup },
	{ id: "emulators", label: "Emulators", Page: Emulators },
	{ id: "games", label: "Games", Page: Games },
	{ id: "sync", label: "Sync", Page: Sync },
] as const;

type TabId = (typeof TABS)[number]["id"];

const tabFromHash = (): TabId => {
	const h = window.location.hash.replace(/^#\/?/, "");
	return (TABS.find((t) => t.id === h)?.id ?? "setup") as TabId;
};

export const App = () => {
	const [tab, setTab] = useState<TabId>(tabFromHash);

	useEffect(() => {
		const onHash = () => setTab(tabFromHash());
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const go = (id: TabId) => {
		window.location.hash = `/${id}`;
		setTab(id);
		// Best-effort deep-link sync with the console shell (plugin-ui-surface §5; ignored elsewhere).
		try {
			window.parent?.postMessage({ type: "pf-ui:navigate", path: id }, "*");
		} catch {
			// not embedded
		}
	};

	const Page = TABS.find((t) => t.id === tab)?.Page ?? Setup;

	return (
		<ToastHost>
			<div className="app">
				<div className="topbar">
					<span className="logo">🎮</span>
					<h1>ROM Manager</h1>
					<span className="subtle">
						— scan ROMs into your punktfunk library
					</span>
				</div>
				<div className="tabs">
					{TABS.map((t) => (
						<button
							type="button"
							key={t.id}
							className={`tab${t.id === tab ? " active" : ""}`}
							onClick={() => go(t.id)}
						>
							{t.label}
						</button>
					))}
				</div>
				<Page />
			</div>
		</ToastHost>
	);
};
