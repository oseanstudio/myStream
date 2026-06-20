import { createContext, useContext } from "react";

const CardDepthContext = createContext(0);

export function useCardDepth() {
	return useContext(CardDepthContext);
}

/** The depth-aware card border-radius for the CURRENT nesting level. Cards use
 *  this for themselves; non-card elements that sit flush inside a card (media,
 *  dropzones, previews) can call it to get the radius a nested card would have —
 *  i.e. one level below the containing card, so they flush like a nested card. */
export function useCardRadius(): string {
	const depth = useCardDepth();
	return `max(var(--radius-card-min, 0rem), calc(var(--radius-card) - ${depth} * var(--spacing-padding-card)))`;
}

export function CardDepthProvider({ children }: { children: React.ReactNode }) {
	const depth = useCardDepth();
	return (
		<CardDepthContext.Provider value={depth + 1}>
			{children}
		</CardDepthContext.Provider>
	);
}
