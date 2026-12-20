"use client";

import { cn } from "@unom/ui/lib/utils";
import {
	ExternalLink,
	FileArchive,
	FileAudio,
	File as FileIcon,
	FileImage,
	FileSpreadsheet,
	FileText,
	FileVideo,
	TriangleAlert,
	UploadCloud,
	X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
	type DragEvent,
	type FC,
	type ReactNode,
	useId,
	useRef,
	useState,
} from "react";
import { Button, buttonVariants } from "../button";
import { ROW, ROW_EXIT, ROW_GAP, staggerProps } from "../stagger";

/** Why a file was refused. The app words it. */
export type FileRejectReason =
	/** Not one of `accept`. */
	| "type"
	/** Over `maxSize`. */
	| "size"
	/** Past `maxFiles`, or a second file where `multiple` is off. */
	| "count";

export type FileRejection = { file: File; reason: FileRejectReason };

export type FileRules = {
	/** What the file picker's `accept` takes: `.pdf`, `image/*`, `application/pdf`, comma separated. */
	accept?: string;
	/** Bytes in one file. */
	maxSize?: number;
	multiple?: boolean;
	/** Files in one drop or pick; with `multiple` off it is one. */
	maxFiles?: number;
};

/** Whether `file` is one of the `accept` tokens: an extension, a type, or a `type/*` family. */
export const acceptsFile = (file: File, accept?: string) => {
	const tokens = accept
		?.split(",")
		.map((t) => t.trim().toLowerCase())
		.filter(Boolean);
	if (!tokens?.length) return true;
	const name = file.name.toLowerCase();
	const type = file.type.toLowerCase();
	return tokens.some((t) =>
		t.startsWith(".")
			? name.endsWith(t)
			: t.endsWith("/*")
				? type.startsWith(t.slice(0, -1))
				: type === t,
	);
};

/** Sorts `files` into the ones to take and the ones to refuse, with a reason each. */
export function checkFiles(files: readonly File[], rules: FileRules = {}) {
	const room = rules.multiple ? (rules.maxFiles ?? Infinity) : 1;
	const accepted: File[] = [];
	const rejected: FileRejection[] = [];
	for (const file of files) {
		if (!acceptsFile(file, rules.accept))
			rejected.push({ file, reason: "type" });
		else if (rules.maxSize !== undefined && file.size > rules.maxSize)
			rejected.push({ file, reason: "size" });
		else if (accepted.length >= room) rejected.push({ file, reason: "count" });
		else accepted.push(file);
	}
	return { accepted, rejected };
}

export type FileDropzoneLabels = {
	/** Above the button, e.g. "Drop files here, or". */
	prompt: string;
	/** The button, e.g. "Choose files". */
	browse: string;
	/** Shown in the prompt's place while files are over the zone, e.g. "Drop to add". */
	over: string;
};

const hasFiles = (e: DragEvent) =>
	Array.from(e.dataTransfer?.types ?? []).includes("Files");

/**
 * A zone to drop files on, and a button that opens the file picker. It uploads nothing: it
 * checks each file against `accept`, `maxSize`, `multiple` and `maxFiles`, hands the good ones
 * to `onFiles` and the rest, each with a reason, to `onReject`.
 */
export const FileDropzone: FC<
	FileRules & {
		/** The files that passed, in one call; it runs before `onReject`. */
		onFiles: (files: File[]) => void;
		/** The files that did not, each with a reason; the caller words the message. */
		onReject?: (rejected: FileRejection[]) => void;
		labels: FileDropzoneLabels;
		/** What may be added: "PDF or image, up to 10 MB". Read with the button. */
		hint?: ReactNode;
		disabled?: boolean;
		/** The button's id, for a `Field` label or for handing focus back to it. */
		id?: string;
		className?: string;
	}
> = ({
	onFiles,
	onReject,
	labels,
	hint,
	disabled,
	id,
	className,
	...rules
}) => {
	const picker = useRef<HTMLInputElement>(null);
	const hintId = useId();
	const auto = useId();
	const buttonId = id ?? auto;
	const [over, setOver] = useState(false);
	// A drag enters and leaves each child in turn; the zone is over until the last leave.
	const depth = useRef(0);

	const take = (list: Iterable<File>) => {
		const { accepted, rejected } = checkFiles(Array.from(list), rules);
		// The good ones first: a caller that clears its messages in `onFiles` keeps the refusals.
		if (accepted.length) onFiles(accepted);
		if (rejected.length) onReject?.(rejected);
	};
	const drag = (e: DragEvent) => {
		if (disabled || !hasFiles(e)) return false;
		e.preventDefault();
		return true;
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the drop target for a pointer; the button inside is the keyboard's way in.
		<div
			data-over={over}
			className={cn(
				"flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors data-[over=true]:border-primary data-[over=true]:bg-primary/10",
				disabled && "opacity-50",
				className,
			)}
			onDragEnter={(e) => {
				if (!drag(e)) return;
				depth.current++;
				setOver(true);
			}}
			onDragOver={(e) => {
				if (drag(e)) e.dataTransfer.dropEffect = "copy";
			}}
			onDragLeave={(e) => {
				if (!hasFiles(e)) return;
				depth.current = Math.max(0, depth.current - 1);
				if (depth.current === 0) setOver(false);
			}}
			onDrop={(e) => {
				if (!drag(e)) return;
				depth.current = 0;
				setOver(false);
				take(e.dataTransfer.files);
			}}
		>
			<UploadCloud
				className={cn(
					"size-6",
					over ? "text-primary" : "text-muted-foreground",
				)}
				aria-hidden
			/>
			<p className="text-sm">{over ? labels.over : labels.prompt}</p>
			<input
				ref={picker}
				type="file"
				accept={rules.accept}
				multiple={rules.multiple}
				className="sr-only"
				tabIndex={-1}
				aria-hidden
				onChange={(e) => {
					take(Array.from(e.target.files ?? []));
					// The same file may be picked again.
					e.target.value = "";
				}}
			/>
			<Button
				id={buttonId}
				// A `Field` label for this id would replace the visible text as the button's name.
				aria-labelledby={buttonId}
				type="button"
				variant="outline"
				size="sm"
				disabled={disabled}
				aria-describedby={hint ? hintId : undefined}
				onClick={() => picker.current?.click()}
			>
				{labels.browse}
			</Button>
			{hint && (
				<p id={hintId} className="text-xs text-muted-foreground">
					{hint}
				</p>
			)}
		</div>
	);
};

export type FileKind =
	| "image"
	| "pdf"
	| "text"
	| "sheet"
	| "archive"
	| "audio"
	| "video"
	| "file";

/** What a file is, from its type or else its extension: for the icon. */
export function fileKind(name: string, type = ""): FileKind {
	const ext = name.toLowerCase().split(".").pop() ?? "";
	if (type.startsWith("image/")) return "image";
	if (type.startsWith("audio/")) return "audio";
	if (type.startsWith("video/")) return "video";
	if (type === "application/pdf" || ext === "pdf") return "pdf";
	if (/(zip|gzip|tar|rar|7z)/.test(type) || /^(zip|gz|tar|rar|7z)$/.test(ext))
		return "archive";
	if (/(sheet|excel|csv)/.test(type) || /^(xlsx?|ods|csv)$/.test(ext))
		return "sheet";
	if (type.startsWith("text/") || /^(txt|md|docx?|odt|rtf)$/.test(ext))
		return "text";
	return "file";
}

const KIND_ICON = {
	image: FileImage,
	pdf: FileText,
	text: FileText,
	sheet: FileSpreadsheet,
	archive: FileArchive,
	audio: FileAudio,
	video: FileVideo,
	file: FileIcon,
} as const;

const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

/** "1.2 MB" in the reader's language, from a byte count (powers of 1000). */
export function formatFileSize(bytes: number, locale?: string) {
	let n = bytes;
	let i = 0;
	while (n >= 1000 && i < UNITS.length - 1) {
		n /= 1000;
		i++;
	}
	return new Intl.NumberFormat(locale, {
		style: "unit",
		unit: UNITS[i],
		unitDisplay: "narrow",
		maximumFractionDigits: i > 0 && n < 10 ? 1 : 0,
	}).format(n);
}

export type Attachment = {
	id: string;
	name: string;
	/** Bytes. */
	size?: number;
	/** The MIME type, for the icon. */
	type?: string;
	state?: "ready" | "uploading" | "failed";
	/** 0 to 1 while uploading; leave out when it is not known. */
	progress?: number;
	/** What went wrong, under the name when `failed`; `labels.failed` otherwise. */
	error?: string;
	/** Where the file opens, in a new tab. Without it the row has no Open button. */
	href?: string;
};

export type AttachmentLabels = {
	/** Names the list, e.g. "Attachments". */
	list: string;
	/** Names a row's open link, e.g. `(name) => "Open " + name`. */
	open: (name: string) => string;
	/** Names a row's remove button. */
	remove: (name: string) => string;
	/** Beside the size of a file on its way up, e.g. "Uploading". */
	uploading: string;
	/** Under the name of a file that did not go up, e.g. "Couldn't upload". */
	failed: string;
};

const ICON_BTN = "relative before:absolute before:-inset-1";

/**
 * The files attached: an icon for the kind, the name, the size, and Open and Remove. A file on
 * its way up shows a bar; one that failed shows why. Removing a row hands focus to its
 * neighbour. `locale` formats the sizes.
 */
export const AttachmentList: FC<{
	items: readonly Attachment[];
	onRemove: (id: string) => void;
	labels: AttachmentLabels;
	locale?: string;
	className?: string;
}> = ({ items, onRemove, labels, locale, className }) => {
	const list = useRef<HTMLUListElement>(null);
	if (items.length === 0) return null;
	return (
		<motion.ul
			ref={list}
			{...staggerProps(ROW_GAP)}
			aria-label={labels.list}
			// Focus lands here when the last row goes.
			tabIndex={-1}
			className={cn("divide-y outline-none", className)}
		>
			<AnimatePresence initial={false}>
				{items.map((a) => {
					const Icon = KIND_ICON[fileKind(a.name, a.type)];
					const failed = a.state === "failed";
					const up = a.state === "uploading";
					return (
						<motion.li
							key={a.id}
							variants={ROW}
							exit={ROW_EXIT}
							className="flex min-h-14 items-center gap-3 py-2"
						>
							<span
								aria-hidden
								className={cn(
									"grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground",
									failed && "bg-destructive/10 text-destructive",
								)}
							>
								{failed ? (
									<TriangleAlert className="size-4" />
								) : (
									<Icon className="size-4" />
								)}
							</span>
							<div className="min-w-0 flex-1 space-y-0.5">
								<p className="truncate text-sm" title={a.name}>
									{a.name}
								</p>
								<p
									className={cn(
										"truncate text-xs text-muted-foreground",
										failed && "text-destructive",
									)}
								>
									{failed
										? (a.error ?? labels.failed)
										: [
												up ? labels.uploading : null,
												a.size !== undefined
													? formatFileSize(a.size, locale)
													: null,
											]
												.filter(Boolean)
												.join(" · ")}
								</p>
								{up && (
									<div
										role="progressbar"
										aria-label={a.name}
										aria-valuemin={0}
										aria-valuemax={100}
										aria-valuenow={
											a.progress === undefined
												? undefined
												: Math.round(a.progress * 100)
										}
										className="h-1 overflow-hidden rounded-full bg-muted"
									>
										<div
											className={cn(
												"h-full rounded-full bg-primary transition-[width]",
												a.progress === undefined &&
													"w-1/3 motion-safe:animate-pulse",
											)}
											style={
												a.progress === undefined
													? undefined
													: { width: `${Math.round(a.progress * 100)}%` }
											}
										/>
									</div>
								)}
							</div>
							{a.href && !up && !failed && (
								<a
									href={a.href}
									target="_blank"
									rel="noreferrer"
									aria-label={labels.open(a.name)}
									title={labels.open(a.name)}
									className={cn(
										buttonVariants({
											variant: "ghost",
											size: "icon",
											wash: true,
										}),
										ICON_BTN,
									)}
								>
									<ExternalLink className="size-4" aria-hidden />
								</a>
							)}
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className={ICON_BTN}
								aria-label={labels.remove(a.name)}
								title={labels.remove(a.name)}
								onClick={(e) => {
									// The button leaves with its row: focus moves to a neighbour's, or the list.
									const row = e.currentTarget.closest("li");
									const next =
										row?.nextElementSibling ?? row?.previousElementSibling;
									onRemove(a.id);
									queueMicrotask(() => {
										const to = next?.querySelector<HTMLElement>("button");
										(to ?? list.current)?.focus();
									});
								}}
							>
								<X className="size-4" aria-hidden />
							</Button>
						</motion.li>
					);
				})}
			</AnimatePresence>
		</motion.ul>
	);
};
