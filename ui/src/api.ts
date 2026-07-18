// Typed client for the plugin-local API. Relative paths — the SPA is mounted under the console proxy
// prefix, so `api/...` resolves to `/plugin-ui/playnite/api/...`. Types mirror `src/engine` +
// `src/config`.
import { useEffect, useState } from "react";

export interface Location {
	dir: string | null;
	candidates: string[];
	file: string | null;
	mtime: number | null;
}
export interface Skipped {
	id: string;
	title: string;
	reason: string;
}
export interface Report {
	generatedAt: string;
	considered: number;
	included: number;
	skipped: Skipped[];
	warnings: string[];
	perSource: Record<string, number>;
}
export interface LastSync {
	fingerprint: string;
	count: number;
	at: number;
}
export interface Status {
	platform: string;
	location: Location;
	exportError?: string;
	lastSync?: LastSync;
	lastReport?: Report;
	paths: { dir: string; config: string; cache: string; relConfig: string };
	syncing: boolean;
}
export interface Config {
	playniteDir?: string;
	sync: { pollMinutes: number; watch: boolean; debounceMs: number };
	filter: {
		installedOnly: boolean;
		includeHidden: boolean;
		sources: string[];
		excludeSources: string[];
	};
	art: {
		mode: "dataurl" | "off";
		maxBytes: number;
		includeBackground: boolean;
	};
	ui: {
		standalone: boolean;
		port: number;
		bind: string;
		passwordHash?: string;
	};
	devEntry: boolean;
}
export interface Preview {
	location: Location;
	report?: Report;
	error?: string;
}

const api = async <T>(path: string, opts?: RequestInit): Promise<T> => {
	const res = await fetch(path, {
		headers: { "content-type": "application/json" },
		...opts,
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => ({}))) as { error?: string };
		throw new Error(body.error ?? `HTTP ${res.status}`);
	}
	return (await res.json()) as T;
};

export const getStatus = () => api<Status>("api/status");
export const getConfig = () => api<Config>("api/config");
export const putConfig = (config: Config) =>
	api<Config>("api/config", { method: "PUT", body: JSON.stringify(config) });
export const getPreview = () => api<Preview>("api/preview");
export const runSync = () => api<unknown>("api/sync", { method: "POST" });

/** Live engine status via SSE (falls back to a one-shot fetch if EventSource fails). */
export const useStatusStream = (): Status | undefined => {
	const [status, setStatus] = useState<Status>();
	useEffect(() => {
		getStatus()
			.then(setStatus)
			.catch(() => {});
		try {
			const es = new EventSource("api/events");
			es.addEventListener("status", (e) => {
				try {
					setStatus(JSON.parse((e as MessageEvent).data));
				} catch {
					// ignore malformed frame
				}
			});
			return () => es.close();
		} catch {
			return;
		}
	}, []);
	return status;
};
