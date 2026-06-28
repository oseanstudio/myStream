import { Socials } from "./socials";
import type { FooterSection, Social } from "./types";

const cn = (...parts: Array<string | false | null | undefined>) =>
	parts.filter(Boolean).join(" ");

export interface FooterViewProps {
	sections?: FooterSection[] | null;
	tagline?: string | null;
	socials?: Social[] | null;
	/** Heading shown above the social icons, e.g. a localized "Socials". */
	socialsLabel?: string;
	/**
	 * Maps an entry's `to` onto its final href. Defaults to identity. The docs
	 * site passes a resolver that rebases root-relative links onto the marketing
	 * site origin — it doesn't host /legal/* etc. itself.
	 */
	resolveHref?: (to: string) => string;
	/** Extra classes merged onto the <footer> element (e.g. a top border). */
	className?: string;
}

const identity = (to: string) => to;

// Presentational footer shared by the marketing site and the docs. Themed
// entirely through @unom/style's semantic tokens (`neutral-accent`, `main`),
// which both apps map to their own surfaces — so the markup stays identical
// while each site keeps its palette. Data fetching stays in each app's route
// loader; this component only renders what it's handed.
export function FooterView({
	sections,
	tagline,
	socials,
	socialsLabel,
	resolveHref = identity,
	className,
}: FooterViewProps) {
	const groups = sections ?? [];
	const socialItems = (socials ?? []).filter((s) => s?.url && s?.platform);
	const trimmedTagline = tagline?.trim();

	if (!groups.length && !socialItems.length && !trimmedTagline) return null;

	return (
		<footer className={cn("w-full bg-neutral-accent", className)}>
			<div className="mx-auto flex w-full max-w-6xl flex-row flex-wrap gap-12 px-6 py-12">
				{groups.map((group, gi) => (
					<div key={group.id ?? gi}>
						{group.title && (
							<h3 className="mb-2 text-sm font-semibold text-main">
								{group.title}
							</h3>
						)}
						<div className="flex flex-col gap-1">
							{(group.entries ?? []).map((entry, i) => (
								<a
									key={entry.id ?? `${entry.to}-${i}`}
									href={entry.to ? resolveHref(entry.to) : "#"}
									className="text-main/60 text-sm no-underline transition-colors hover:text-main"
								>
									{entry.label}
								</a>
							))}
						</div>
					</div>
				))}

				{socialItems.length > 0 && (
					<div>
						{socialsLabel && (
							<h3 className="mb-2 text-sm font-semibold text-main">
								{socialsLabel}
							</h3>
						)}
						<Socials socials={socialItems} />
					</div>
				)}

				{trimmedTagline && (
					<p className="mr-0 ml-auto self-end text-main/60 text-sm">
						{trimmedTagline}
					</p>
				)}
			</div>
		</footer>
	);
}
