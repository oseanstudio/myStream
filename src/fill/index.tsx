import { Fragment, type ReactNode } from "react";

/**
 * `text` with each `{name}` token replaced by `parts[name]`: a link inside a translated sentence.
 * Pass each token back as its own value, `m.x({ link: "{link}" })`, so it survives the message.
 */
export const fill = (text: string, parts: Record<string, ReactNode>) =>
	text.split(/(\{\w+\})/).map((piece, i) => {
		const name = /^\{(\w+)\}$/.exec(piece)?.[1];
		return (
			// biome-ignore lint/suspicious/noArrayIndexKey: a piece is its place in the sentence.
			<Fragment key={i}>{name && name in parts ? parts[name] : piece}</Fragment>
		);
	});
