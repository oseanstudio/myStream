import type { ReactNode } from "react";
import { Button } from "../button";

/**
 * One of a few values (four at most), every option visible. The picked one is filled. On/off is
 * a two-option Segmented; more than four options is a Select.
 */
export function Segmented<V extends string | number | boolean>({
	value,
	options,
	onPick,
	busy,
	label,
}: {
	value: V | undefined;
	options: readonly (readonly [V, ReactNode])[];
	onPick: (value: V) => void;
	busy?: boolean;
	/** Names the group for a screen reader when no visible label does. */
	label?: string;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a labelled role="group" of toggle buttons; no single element fits.
		<div className="flex flex-wrap gap-2" role="group" aria-label={label}>
			{options.map(([id, text]) => (
				<Button
					key={String(id)}
					// Picking an option inside a form must not submit it.
					type="button"
					size="sm"
					variant={value === id ? "default" : "outline"}
					aria-pressed={value === id}
					disabled={busy}
					onClick={(e) => {
						// A clickable row around the control must not also take this click.
						e.stopPropagation();
						onPick(id);
					}}
				>
					{text}
				</Button>
			))}
		</div>
	);
}
