import Section from "@unom/ui/section";
import type { FC, ReactNode } from "react";
import { Button } from "../button";
import { Card, CardContent, CardHeader } from "../card";

/** A page that cannot show what was asked for: what happened, and the way on. */
export const Problem: FC<{
	title: string;
	body: string;
	/** The way on: a link home, a Retry button. `null` where the body says all there is. */
	children: ReactNode;
}> = ({ title, body, children }) => (
	<Section maxWidth={false}>
		<Card role="alert" className="max-w-lg">
			<CardHeader>
				<h1 className="text-xl font-semibold">{title}</h1>
				<p className="text-sm text-muted-foreground">{body}</p>
			</CardHeader>
			{children && <CardContent>{children}</CardContent>}
		</Card>
	</Section>
);

/**
 * Any route's error, as an error boundary's fallback. Its copy is the app's and generic: an
 * error's own text may name internals. `onRetry` is the router's way to load the page again.
 */
export const Crash: FC<{
	title: string;
	body: string;
	retryLabel: string;
	onRetry: () => void;
}> = ({ title, body, retryLabel, onRetry }) => (
	<Problem title={title} body={body}>
		<Button onClick={onRetry}>{retryLabel}</Button>
	</Problem>
);
