// The design surface this plugin is actually built from, on one page.
//
// The palette is NOT @unom/ui's own — it comes from `@punktfunk/plugin-kit/theme.css`, which
// carries the web console's violet identity so the embedded iframe is indistinguishable from
// the console around it. That indirection is easy to forget, and the usual result is someone
// reaching for a raw Tailwind colour that looks right in dark and wrong in light. This page is
// the answer to "what am I allowed to use, and what does it look like in the other theme".
//
// Flip the Theme toolbar control to check both. Every swatch reads its value back off the DOM,
// so nothing here can drift from the stylesheet.

import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "@unom/ui/badge";
import { Button } from "@unom/ui/button";
import Card from "@unom/ui/card";
import { EmptyState } from "@unom/ui/empty-state";
import { InputNumber } from "@unom/ui/form/input-number";
import { InputText } from "@unom/ui/form/input-text";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@unom/ui/form/select";
import { Switch } from "@unom/ui/form/switch";
import { Skeleton } from "@unom/ui/skeleton";
import { Spinner } from "@unom/ui/spinner";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@unom/ui/table";
import { toast } from "@unom/ui/toast";
import { Gamepad2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

// ── helpers ────────────────────────────────────────────────────────────────────

/** Reads a custom property off `<html>` so a swatch can never claim a stale value. */
const useToken = (name: string): string => {
	const [value, setValue] = useState("");
	useEffect(() => {
		const read = () =>
			setValue(
				getComputedStyle(document.documentElement)
					.getPropertyValue(name)
					.trim(),
			);
		read();
		// The theme decorator toggles `.dark` on <html> — re-read when it does.
		const observer = new MutationObserver(read);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class"],
		});
		return () => observer.disconnect();
	}, [name]);
	return value;
};

const Section = ({
	title,
	note,
	children,
}: {
	title: string;
	note?: string;
	children: React.ReactNode;
}) => (
	<section className="space-y-3">
		<div>
			<h2 className="text-lg font-semibold tracking-tight">{title}</h2>
			{note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
		</div>
		{children}
	</section>
);

const Swatch = ({ name, on }: { name: string; on?: string }) => {
	const value = useToken(`--${name}`);
	return (
		<div className="space-y-1.5">
			<div
				className="flex h-16 items-center justify-center rounded-card border border-border text-xs font-medium"
				style={{
					background: `var(--${name})`,
					color: on === undefined ? undefined : `var(--${on})`,
				}}
			>
				{on === undefined ? null : "Aa"}
			</div>
			<div>
				<p className="font-mono text-xs">--{name}</p>
				<p className="truncate font-mono text-[10px] text-muted-foreground">
					{value || "—"}
				</p>
			</div>
		</div>
	);
};

/** InputNumber is controlled-only — the catalogue needs a tiny host for it. */
const NumberSample = () => {
	const [value, setValue] = useState(2000);
	return (
		<InputNumber value={value} onChange={setValue} aria-label="Number input" />
	);
};

const RadiusSample = ({ name }: { name: string }) => {
	const value = useToken(`--${name}`);
	return (
		<div className="space-y-1.5 text-center">
			<div
				className="size-20 border border-border bg-secondary"
				style={{ borderRadius: `var(--${name})` }}
			/>
			<p className="font-mono text-[10px]">{name}</p>
			<p className="font-mono text-[10px] text-muted-foreground">
				{value || "—"}
			</p>
		</div>
	);
};

const SpacingSample = ({ name }: { name: string }) => {
	const value = useToken(`--${name}`);
	return (
		<div className="flex items-center gap-3">
			<div
				className="h-4 rounded-sm bg-primary"
				style={{ width: `var(--${name})` }}
			/>
			<span className="font-mono text-xs">{name}</span>
			<span className="font-mono text-xs text-muted-foreground">
				{value || "—"}
			</span>
		</div>
	);
};

/** Semantic pairs — a surface and the foreground guaranteed to be legible on it. */
const SURFACES: ReadonlyArray<readonly [string, string]> = [
	["background", "foreground"],
	["card", "card-foreground"],
	["popover", "popover-foreground"],
	["primary", "primary-foreground"],
	["secondary", "secondary-foreground"],
	["muted", "muted-foreground"],
	["accent", "accent-foreground"],
	["destructive", "destructive-foreground"],
];

/** Standalone tokens with no paired foreground. */
const SINGLES: ReadonlyArray<string> = [
	"border",
	"input",
	"ring",
	"brand",
	"brand-light",
	"highlight",
	"neutral",
	"neutral-accent",
	"neutral-highlight",
	"success",
	"warn",
	"error",
];

const RADII: ReadonlyArray<string> = [
	"radius-sm",
	"radius-md",
	"radius-lg",
	"radius-xl",
	"radius-card",
	"radius-button",
	"radius-main",
];

const SPACING: ReadonlyArray<string> = [
	"spacing-card",
	"spacing-main",
	"spacing-padding-card",
	"spacing-input-height",
];

const BUTTON_VARIANTS = [
	"default",
	"secondary",
	"outline",
	"ghost",
	"accent",
	"success",
	"destructive",
	"link",
] as const;

const BADGE_VARIANTS = [
	"default",
	"secondary",
	"outline",
	"success",
	"warn",
	"error",
] as const;

// ── the page ───────────────────────────────────────────────────────────────────

const Foundations = () => (
	<div className="mx-auto max-w-5xl space-y-10">
		<header className="space-y-1">
			<h1 className="text-2xl font-semibold tracking-tight">Foundations</h1>
			<p className="text-sm text-muted-foreground">
				The tokens and primitives the ROM Manager UI is built from. The palette
				comes from <code>@punktfunk/plugin-kit/theme.css</code> — the console's,
				not @unom/ui's own.
			</p>
		</header>

		<Section
			title="Surfaces"
			note="Each pair is a background and the foreground that is guaranteed legible on it. Reach for a pair, never a raw colour."
		>
			<div className="grid grid-cols-2 gap-card sm:grid-cols-4">
				{SURFACES.map(([bg, fg]) => (
					<Swatch key={bg} name={bg} on={fg} />
				))}
			</div>
		</Section>

		<Section title="Accents & lines">
			<div className="grid grid-cols-2 gap-card sm:grid-cols-4 lg:grid-cols-6">
				{SINGLES.map((name) => (
					<Swatch key={name} name={name} />
				))}
			</div>
		</Section>

		<Section title="Radii">
			<div className="flex flex-wrap gap-4">
				{RADII.map((name) => (
					<RadiusSample key={name} name={name} />
				))}
			</div>
		</Section>

		<Section title="Spacing">
			<div className="space-y-2">
				{SPACING.map((name) => (
					<SpacingSample key={name} name={name} />
				))}
			</div>
		</Section>

		<Section
			title="Type"
			note="Geist Variable, loaded as --font-sans. Sizes below are the ones the pages actually use."
		>
			<div className="space-y-2">
				<p className="text-2xl font-semibold tracking-tight">
					text-2xl semibold — page title
				</p>
				<p className="text-lg font-semibold tracking-tight">
					text-lg semibold — card heading
				</p>
				<p className="text-sm font-medium">text-sm medium — field label</p>
				<p className="text-sm text-muted-foreground">
					text-sm muted — descriptions and secondary rows
				</p>
				<p className="text-xs text-muted-foreground">
					text-xs muted — hints, the smallest text shipped
				</p>
				<p className="font-mono text-xs text-muted-foreground">
					font-mono text-xs — paths, ids, launch templates
				</p>
			</div>
		</Section>

		<Section title="Buttons">
			<div className="space-y-3">
				<div className="flex flex-wrap items-center gap-2">
					{BUTTON_VARIANTS.map((variant) => (
						<Button key={variant} variant={variant}>
							{variant}
						</Button>
					))}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button size="sm">sm</Button>
					<Button size="default">default</Button>
					<Button size="lg">lg</Button>
					<Button size="icon" aria-label="Icon button">
						<Gamepad2 className="size-4" />
					</Button>
					<Button disabled>disabled</Button>
					<Button variant="outline">
						<Spinner className="size-4" />
						pending
					</Button>
				</div>
			</div>
		</Section>

		<Section title="Badges">
			<div className="flex flex-wrap items-center gap-2">
				{BADGE_VARIANTS.map((variant) => (
					<Badge key={variant} variant={variant}>
						{variant}
					</Badge>
				))}
				<Badge variant="success" size="sm" dot>
					detected · path
				</Badge>
			</div>
		</Section>

		<Section
			title="Controls"
			note="Every form control on every page comes from this set."
		>
			<Card>
				<div className="grid gap-4 sm:grid-cols-2">
					<div className="space-y-1.5">
						<span className="text-sm font-medium">InputText</span>
						<InputText placeholder="/roms/snes" aria-label="Text input" />
					</div>
					<div className="space-y-1.5">
						<span className="text-sm font-medium">InputNumber</span>
						<NumberSample />
					</div>
					<div className="space-y-1.5">
						<span className="text-sm font-medium">Select</span>
						<Select defaultValue="steamgriddb">
							<SelectTrigger>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="auto">auto</SelectItem>
								<SelectItem value="steamgriddb">steamgriddb</SelectItem>
								<SelectItem value="libretro">libretro</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<div className="flex items-center justify-between gap-3">
						<span className="text-sm font-medium">Switch</span>
						<Switch defaultChecked aria-label="Switch" />
					</div>
				</div>
			</Card>
		</Section>

		<Section title="Surfaces & states">
			<div className="grid gap-card md:grid-cols-2">
				<Card>
					<p className="text-sm font-medium">Card · default</p>
					<p className="text-sm text-muted-foreground">
						The default container for every group on every page.
					</p>
				</Card>
				<Card colorVariant="accent">
					<p className="text-sm font-medium">Card · accent</p>
					<p className="text-sm text-muted-foreground">
						Used for the one thing on a page that wants weight.
					</p>
				</Card>
				<Card padding={false} className="overflow-hidden">
					<div className="space-y-2 p-5">
						<p className="text-sm font-medium">Skeletons</p>
						<Skeleton className="h-4 w-2/3" />
						<Skeleton className="h-4 w-1/2" />
						<Skeleton className="aspect-[2/3] w-24 rounded-card" />
					</div>
				</Card>
				<EmptyState
					icon={TriangleAlert}
					variant="error"
					title="Something went wrong"
					description="scan failed: /roms/n64: permission denied"
					action={<Button variant="outline">Try again</Button>}
				/>
			</div>
		</Section>

		<Section title="Table">
			<Card padding={false} className="overflow-hidden p-5">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Title</TableHead>
							<TableHead>Reason</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						<TableRow>
							<TableCell>GoldenEye 007 (Europe)</TableCell>
							<TableCell className="text-muted-foreground">
								region duplicate of GoldenEye 007 (USA)
							</TableCell>
						</TableRow>
						<TableRow>
							<TableCell>Final Fantasy VII (Disc 2)</TableCell>
							<TableCell className="text-muted-foreground">
								multi-disc: only disc 1 is listed
							</TableCell>
						</TableRow>
					</TableBody>
				</Table>
			</Card>
		</Section>

		<Section
			title="Toasts"
			note="The only channel for the outcome of a mutation. Errors carry the API error's sentence as the description."
		>
			<div className="flex flex-wrap gap-2">
				<Button
					variant="outline"
					onClick={() =>
						toast.success("Detection finished — 2 emulators found")
					}
				>
					success
				</Button>
				<Button
					variant="outline"
					onClick={() =>
						toast.error("Couldn't save the change", {
							description: 'roots[1].platform: unknown platform id "n65"',
						})
					}
				>
					error
				</Button>
			</div>
		</Section>
	</div>
);

const meta = {
	title: "Foundations/Overview",
	component: Foundations,
	parameters: {
		layout: "padded",
		docs: {
			description: {
				component:
					"Tokens and primitives, read live off the DOM. Flip the Theme toolbar control to check a change in both palettes before it reaches a page.",
			},
		},
	},
} satisfies Meta<typeof Foundations>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {};
