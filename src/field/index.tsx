"use client";

import { Label } from "@unom/ui/form/label";
import { cn } from "@unom/ui/lib/utils";
import {
	createContext,
	type FC,
	type ReactNode,
	useContext,
	useId,
} from "react";

/** What a control needs to be wired to its field: spread it on the control. */
export type FieldControlProps = {
	id: string;
	"aria-describedby"?: string;
	"aria-invalid"?: true;
};

/** What a field knows about itself, for a control that is not one input. */
export type FieldIds = {
	/** The id the label's `htmlFor` points at. */
	id: string;
	/** The label's own id: a group of controls points `aria-labelledby` at it. */
	labelId: string;
};

const FieldContext = createContext<FieldIds | null>(null);

/** The enclosing `Field`'s ids, or `null` outside one. */
export const useField = () => useContext(FieldContext);

/**
 * One labelled control: the label, an optional mark, a hint and an error, tied to the control
 * by id. `children` is a render prop, so any control works: `{(ids) => <InputText {...ids} />}`.
 * Its second argument holds `labelId`, for a group of controls that the label names:
 * `{(_, { labelId }) => <div role="group" aria-labelledby={labelId}>…</div>}`.
 */
export const Field: FC<{
	label: ReactNode;
	/** One sentence of help. Vertical: under the control, until an error takes its place. */
	hint?: ReactNode;
	/** What is wrong with the value, announced when it appears. */
	error?: ReactNode;
	/** The word beside the label of a field that may stay empty, e.g. "optional". */
	optional?: string;
	/** `horizontal`: label and hint left, control right, as a settings row; stacked below `sm`. */
	orientation?: "vertical" | "horizontal";
	/** The control's id, when it must be a known one. */
	id?: string;
	className?: string;
	children: (ids: FieldControlProps, field: FieldIds) => ReactNode;
}> = ({
	label,
	hint,
	error,
	optional,
	orientation = "vertical",
	id: givenId,
	className,
	children,
}) => {
	const auto = useId();
	const id = givenId ?? auto;
	const horizontal = orientation === "horizontal";
	const labelId = `${id}-label`;
	const hintId = `${id}-hint`;
	const errorId = `${id}-error`;
	// Vertical, the error replaces the hint; horizontal, they sit on different sides.
	const showHint = !!hint && (horizontal || !error);
	const described = [showHint && hintId, !!error && errorId]
		.filter(Boolean)
		.join(" ");
	const field = { id, labelId };
	const control = children(
		{
			id,
			...(described ? { "aria-describedby": described } : {}),
			...(error ? { "aria-invalid": true as const } : {}),
		},
		field,
	);
	const labelNode = (
		<Label id={labelId} htmlFor={id}>
			{label}
			{optional && (
				<span className="font-normal text-muted-foreground">
					{" · "}
					{optional}
				</span>
			)}
		</Label>
	);
	const hintNode = showHint && (
		<p id={hintId} className="text-xs text-muted-foreground">
			{hint}
		</p>
	);
	const errorNode = error && (
		<p id={errorId} role="alert" className="text-sm text-destructive">
			{error}
		</p>
	);
	return (
		<FieldContext.Provider value={field}>
			{horizontal ? (
				<div
					className={cn(
						"grid gap-x-8 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-start",
						className,
					)}
				>
					<div className="flex min-w-0 flex-col gap-1.5 sm:pt-1">
						{labelNode}
						{hintNode}
					</div>
					<div className="min-w-0 space-y-2">
						{control}
						{errorNode}
					</div>
				</div>
			) : (
				<div className={cn("min-w-0 space-y-2", className)}>
					{labelNode}
					{control}
					{errorNode}
					{hintNode}
				</div>
			)}
		</FieldContext.Provider>
	);
};

const COLS = {
	2: "sm:grid-cols-2",
	3: "sm:grid-cols-2 lg:grid-cols-3",
	4: "sm:grid-cols-2 lg:grid-cols-4",
} as const;

/** Fields side by side: one column on a phone, up to `cols` from there. */
export const FieldRow: FC<{
	cols?: keyof typeof COLS;
	className?: string;
	children: ReactNode;
}> = ({ cols = 2, className, children }) => (
	<div className={cn("grid items-start gap-5", COLS[cols], className)}>
		{children}
	</div>
);

/** A titled group of fields in a long form; a line separates it from the group above. */
export const FormSection: FC<{
	title: ReactNode;
	description?: ReactNode;
	className?: string;
	children: ReactNode;
}> = ({ title, description, className, children }) => {
	const titleId = useId();
	return (
		<section
			aria-labelledby={titleId}
			className={cn(
				"space-y-5 border-t pt-6 first:border-0 first:pt-0",
				className,
			)}
		>
			<div className="space-y-1.5">
				<h2 id={titleId} className="font-semibold leading-none">
					{title}
				</h2>
				{description && (
					<p className="max-w-prose text-sm text-muted-foreground">
						{description}
					</p>
				)}
			</div>
			<div className="grid gap-5">{children}</div>
		</section>
	);
};
