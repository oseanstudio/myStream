"use client";
import type { ComponentProps, FC } from "react";
import { useEffect, useState } from "react";
import { useMaterial } from "@/material/provider";

// `sonner` runs `React.createElement` at module top-level, so we load it
// dynamically and gate on `window` to keep this module safe to evaluate
// during SSR. Letting Vite/Rollup chunk the dynamic import normally
// produces a resolvable URL in the client bundle.
type SonnerModule = typeof import("sonner");

let cached: SonnerModule | null = null;
let pending: Promise<SonnerModule> | null = null;

function ensureSonner(): Promise<SonnerModule> | null {
	if (typeof window === "undefined") return null;
	if (cached) return Promise.resolve(cached);
	if (!pending) {
		pending = import("sonner").then((m: SonnerModule) => {
			cached = m;
			return m;
		});
	}
	return pending;
}

const Toaster: FC<ComponentProps<SonnerModule["Toaster"]>> = (props) => {
	const [mod, setMod] = useState<SonnerModule | null>(cached);
	const mat = useMaterial("toast");
	useEffect(() => {
		if (mod) return;
		const p = ensureSonner();
		if (!p) return;
		let active = true;
		p.then((m) => {
			if (active) setMod(m);
		});
		return () => {
			active = false;
		};
	}, [mod]);

	if (!mod) return null;
	return (
		<mod.Toaster
			position="top-right"
			toastOptions={{
				classNames: {
					toast: `group rounded-card border bg-neutral text-main shadow-lg gap-3 p-4 backdrop-blur-sm${mat.enabled ? " material-toast" : ""}`,
					title: "font-semibold text-main",
					description: "text-main/70 text-sm",
					actionButton: "rounded-button bg-primary text-neutral px-3 py-1",
					cancelButton: "rounded-button bg-neutral-accent text-main px-3 py-1",
					icon: "text-accent",
				},
			}}
			{...props}
		/>
	);
};

type ToastApi = SonnerModule["toast"];
type ToastFn = ((...args: Parameters<ToastApi>) => void) & {
	[K in keyof ToastApi]: ToastApi[K] extends (...args: infer A) => unknown
		? (...args: A) => void
		: ToastApi[K];
};

function invoke(method: string | null, args: unknown[]): void {
	const p = ensureSonner();
	if (!p) return;
	void p.then((m) => {
		const target =
			method === null
				? m.toast
				: (m.toast as unknown as Record<string, unknown>)[method];
		if (typeof target === "function") {
			(target as (...a: unknown[]) => unknown)(...args);
		}
	});
}

const toastImpl = ((...args: unknown[]) =>
	invoke(null, args)) as unknown as ToastFn;
for (const method of [
	"success",
	"error",
	"info",
	"warning",
	"message",
	"loading",
	"dismiss",
	"custom",
	"promise",
] as const) {
	(toastImpl as unknown as Record<string, unknown>)[method] = (
		...args: unknown[]
	) => invoke(method, args);
}

const toast = toastImpl;

export { Toaster, toast };
