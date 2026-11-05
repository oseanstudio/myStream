"use client";

import { InputText as Input } from "@unom/ui/form/input-text";
import { Label } from "@unom/ui/form/label";
import { Spinner } from "@unom/ui/spinner";
import {
	createContext,
	type FC,
	type ReactNode,
	useContext,
	useMemo,
	useState,
} from "react";
import { Button } from "../button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "../dialog";

export type ConfirmDialogProps = {
	/** Uncontrolled usage: a node that opens the dialog on click. */
	trigger?: ReactNode;
	/** Controlled usage: pass `open` + `onOpenChange` instead of `trigger`. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** The question. Short: it is a heading. */
	title: string;
	/** The consequence the title does not say. */
	description?: string;
	/** The same verb as the control that opened the dialog. */
	confirmLabel?: string;
	cancelLabel?: string;
	/** Paint the confirm red: anything that destroys, removes or interrupts. */
	destructive?: boolean;
	/**
	 * Invoked on confirm. Returning a promise puts the dialog into a pending state (buttons
	 * disabled, a spinner in the confirm button); it closes when the promise resolves and stays
	 * open, re-enabled, when it rejects, so the caller can surface the error and the user retry.
	 */
	onConfirm: () => void | Promise<void>;
	/** Body between the question and the buttons, e.g. a field. */
	children?: ReactNode;
};

/** A confirm/cancel dialog: the question, its consequence, Cancel and the action. */
export const ConfirmDialog: FC<ConfirmDialogProps> = ({
	trigger,
	open,
	onOpenChange,
	title,
	description,
	confirmLabel = "Confirm",
	cancelLabel = "Cancel",
	destructive = false,
	onConfirm,
	children,
}) => {
	const [pending, setPending] = useState(false);
	const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
	const isOpen = open ?? uncontrolledOpen;

	const setOpen = (next: boolean) => {
		// While the confirm handler is in flight neither Escape, the overlay nor Cancel closes it.
		if (pending) return;
		setUncontrolledOpen(next);
		onOpenChange?.(next);
	};

	const confirm = async () => {
		try {
			const result = onConfirm();
			if (result) {
				setPending(true);
				await result;
			}
		} catch {
			// The caller surfaces the error (toast, inline, …); the dialog stays for a retry.
			setPending(false);
			return;
		}
		setPending(false);
		setUncontrolledOpen(false);
		onOpenChange?.(false);
	};

	return (
		<Dialog open={isOpen} onOpenChange={setOpen}>
			{trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{/* Radix wants a description; without one, the title doubles for screen readers. */}
					<DialogDescription className={description ? undefined : "sr-only"}>
						{description ?? title}
					</DialogDescription>
				</DialogHeader>
				{children}
				<DialogFooter>
					<Button
						variant="outline"
						disabled={pending}
						onClick={() => setOpen(false)}
					>
						{cancelLabel}
					</Button>
					<Button
						variant={destructive ? "destructive" : "default"}
						disabled={pending}
						onClick={() => void confirm()}
						className={pending ? "relative" : undefined}
					>
						{pending ? (
							<>
								{/* The label keeps the button's width under the spinner. */}
								<span className="invisible">{confirmLabel}</span>
								<Spinner className="absolute size-4" />
							</>
						) : (
							confirmLabel
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

export type ConfirmOptions = {
	title: string;
	description?: string;
	confirmLabel?: string;
	destructive?: boolean;
};

export type PromptOptions = {
	title: string;
	description?: string;
	confirmLabel?: string;
	/** Field label. */
	label: string;
	defaultValue?: string;
	placeholder?: string;
};

export type DialogsLabels = {
	cancel: string;
	/** The confirm button of a `confirm` that names no `confirmLabel`. */
	confirm: string;
	/** The confirm button of a `promptText` that names no `confirmLabel`. */
	save: string;
};

type Dialogs = {
	/** Resolves true only on confirm; false on Cancel, Esc or a click outside. */
	confirm: (options: ConfirmOptions) => Promise<boolean>;
	/** Resolves the entered text, or null when the user backs out. */
	promptText: (options: PromptOptions) => Promise<string | null>;
};

type Ask =
	| { kind: "confirm"; options: ConfirmOptions; settle: (ok: boolean) => void }
	| {
			kind: "prompt";
			options: PromptOptions;
			settle: (text: string | null) => void;
	  };

const DialogsContext = createContext<Dialogs | null>(null);

const backOut = (a: Ask | null) => {
	if (!a) return;
	if (a.kind === "confirm") a.settle(false);
	else a.settle(null);
};

/**
 * The app's `confirm` / `prompt`, drawn as a `ConfirmDialog`. Promises keep a handler linear:
 * `if (!(await confirm({ … }))) return;`. Mount once, at the root, with the app's labels.
 */
export const DialogsProvider: FC<{
	labels: DialogsLabels;
	children: ReactNode;
}> = ({ labels, children }) => {
	// The last ask stays after it settles, so the dialog keeps its text while it animates out.
	const [ask, setAsk] = useState<Ask | null>(null);
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState("");

	// A second ask while one is open settles the first, so no caller awaits forever.
	const api = useMemo<Dialogs>(() => {
		const show = (next: Ask) => {
			setAsk((prev) => {
				backOut(prev);
				return next;
			});
			setOpen(true);
		};
		return {
			confirm: (options) =>
				new Promise<boolean>((resolve) =>
					show({ kind: "confirm", options, settle: resolve }),
				),
			promptText: (options) =>
				new Promise<string | null>((resolve) => {
					setDraft(options.defaultValue ?? "");
					show({ kind: "prompt", options, settle: resolve });
				}),
		};
	}, []);

	// Every exit (button, Esc, overlay) lands here; a promise settles once, so a later exit for
	// the same ask, like the close that follows a confirm, changes nothing.
	const close = (confirmed: boolean) => {
		if (!ask) return;
		if (ask.kind === "confirm") ask.settle(confirmed);
		else ask.settle(confirmed ? draft : null);
		setOpen(false);
	};

	return (
		<DialogsContext.Provider value={api}>
			{children}
			{ask && (
				<ConfirmDialog
					open={open}
					onOpenChange={(next) => {
						if (!next) close(false);
					}}
					title={ask.options.title}
					description={ask.options.description}
					confirmLabel={
						ask.options.confirmLabel ??
						(ask.kind === "prompt" ? labels.save : labels.confirm)
					}
					cancelLabel={labels.cancel}
					destructive={ask.kind === "confirm" && ask.options.destructive}
					onConfirm={() => close(true)}
				>
					{ask.kind === "prompt" && (
						<div className="space-y-2">
							<Label htmlFor="dialog-prompt">{ask.options.label}</Label>
							<Input
								id="dialog-prompt"
								// A modal prompt exists to be typed into; nowhere else takes focus on its own.
								autoFocus
								autoComplete="off"
								value={draft}
								placeholder={ask.options.placeholder}
								onChange={(e) => setDraft(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										e.preventDefault();
										close(true);
									}
								}}
							/>
						</div>
					)}
				</ConfirmDialog>
			)}
		</DialogsContext.Provider>
	);
};

/**
 * ```ts
 * const { confirm } = useDialogs();
 * if (!(await confirm({ title, confirmLabel, destructive: true }))) return;
 * remove.mutate(id);
 * ```
 */
export const useDialogs = (): Dialogs => {
	const ctx = useContext(DialogsContext);
	if (!ctx) throw new Error("useDialogs outside <DialogsProvider>");
	return ctx;
};
