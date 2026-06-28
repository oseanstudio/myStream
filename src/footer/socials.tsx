import {
	SiBluesky,
	SiDiscord,
	SiGithub,
	SiMastodon,
	SiReddit,
	SiX,
	SiYoutube,
} from "@icons-pack/react-simple-icons";
import type { ComponentType } from "react";
import type { Social } from "./types";

type IconComp = ComponentType<{ size?: number; color?: string }>;

// Branded glyphs per platform; `website`/unknown falls back to a globe.
const ICONS: Record<string, IconComp> = {
	discord: SiDiscord,
	reddit: SiReddit,
	github: SiGithub,
	twitter: SiX,
	youtube: SiYoutube,
	mastodon: SiMastodon,
	bluesky: SiBluesky,
};

const NAMES: Record<string, string> = {
	discord: "Discord",
	reddit: "Reddit",
	github: "GitHub",
	twitter: "X",
	youtube: "YouTube",
	mastodon: "Mastodon",
	bluesky: "Bluesky",
	website: "Website",
};

function GlobeIcon({ size = 22 }: { size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<circle cx="12" cy="12" r="10" />
			<path d="M2 12h20" />
			<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
		</svg>
	);
}

export function Socials({ socials }: { socials?: Social[] | null }) {
	const items = (socials ?? []).filter((s) => s?.url && s?.platform);
	if (items.length === 0) return null;

	return (
		<div className="flex flex-row items-center gap-3">
			{items.map((s, i) => {
				const key = s.platform ?? "";
				const Icon = ICONS[key];
				const name = s.label?.trim() || NAMES[key] || key;
				return (
					<a
						key={s.id ?? `${key}-${i}`}
						href={s.url ?? "#"}
						target="_blank"
						rel="noreferrer noopener"
						aria-label={name}
						title={name}
						className="text-main opacity-70 transition-opacity hover:opacity-100"
					>
						{Icon ? (
							<Icon size={22} color="currentColor" />
						) : (
							<GlobeIcon size={22} />
						)}
					</a>
				);
			})}
		</div>
	);
}
