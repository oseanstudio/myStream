"use client";

import type * as React from "react";
import { useState } from "react";
import { cn } from "@/lib/utils";

type AvatarProps = Omit<React.ComponentProps<"span">, "children"> & {
	/** The picture. Without one, or when it fails to load, the initials show instead. */
	src?: string | null;
	/** Whose avatar this is: the picture's `alt` and the source of the initials. */
	name: string;
	/** 28, 32, 36 or 48 px; `className` sets any other. */
	size?: "sm" | "md" | "default" | "lg";
	/** The name is written beside the avatar, so a screen reader skips the picture. */
	decorative?: boolean;
};

const SIZES = {
	sm: "size-7 text-xs",
	md: "size-8 text-xs",
	default: "size-9 text-sm",
	lg: "size-12 text-base",
} as const;

/** The first letter of the first and of the last word: "Ada Lovelace" is AL. */
function initialsOf(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
	return picked
		.map((word) => Array.from(word ?? "")[0] ?? "")
		.join("")
		.toLocaleUpperCase();
}

/**
 * A person or an organisation as a round picture, or as initials where there is none. The host of
 * the picture gets no referrer, so it never learns which page showed it.
 */
function Avatar({
	src,
	name,
	size = "default",
	decorative = false,
	className,
	...props
}: AvatarProps) {
	// Remembers which picture failed, so a new `src` gets its own try.
	const [failed, setFailed] = useState<string | null>(null);
	const picture = src && failed !== src ? src : null;

	return (
		<span
			data-slot="avatar"
			data-size={size}
			{...(picture || decorative
				? { "aria-hidden": !picture && decorative ? true : undefined }
				: { role: "img", "aria-label": name })}
			className={cn(
				"relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground select-none",
				SIZES[size],
				className,
			)}
			{...props}
		>
			{picture ? (
				<img
					src={picture}
					alt={decorative ? "" : name}
					referrerPolicy="no-referrer"
					className="size-full object-cover"
					onError={() => setFailed(picture)}
				/>
			) : (
				<span aria-hidden="true">{initialsOf(name)}</span>
			)}
		</span>
	);
}

export { Avatar, type AvatarProps, initialsOf };
