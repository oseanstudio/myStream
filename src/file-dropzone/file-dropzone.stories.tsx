import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { Callout } from "../callout";
import { Field } from "../field";
import {
	type Attachment,
	AttachmentList,
	FileDropzone,
	type FileRejectReason,
	formatFileSize,
} from "./index";

const meta: Meta<typeof FileDropzone> = {
	title: "file-dropzone/FileDropzone",
	component: FileDropzone,
};

export default meta;

type Story = StoryObj<typeof FileDropzone>;

const MAX = 5_000_000;

const sentence = (reason: FileRejectReason, name: string) =>
	({
		type: `„${name}“ ist kein PDF, keine XML-Datei und kein Bild`,
		size: `„${name}“ ist größer als ${formatFileSize(MAX, "de-DE")}`,
		count: `„${name}“ passt nicht mehr dazu, höchstens drei Dateien`,
	})[reason];

const labelsDe = {
	list: "Anhänge",
	open: (name: string) => `${name} öffnen`,
	remove: (name: string) => `${name} entfernen`,
	uploading: "Wird hochgeladen",
	failed: "Hochladen fehlgeschlagen",
};

/** Drop files or choose them; each goes up for a second and a half, and a name with "fehler" fails. */
export const Default: Story = {
	render: () => {
		const [items, setItems] = useState<Attachment[]>([
			{
				id: "a1",
				name: "Angebot-2026-017.pdf",
				size: 184_320,
				type: "application/pdf",
				href: "#angebot",
			},
			{
				id: "a2",
				name: "Leistungsnachweis Dezember.xlsx",
				size: 52_480,
				href: "#leistung",
			},
		]);
		const [refused, setRefused] = useState<string[]>([]);
		const seq = useRef(0);
		const patch = (id: string, change: Partial<Attachment>) =>
			setItems((now) =>
				now.map((a) => (a.id === id ? { ...a, ...change } : a)),
			);
		const upload = (file: File) => {
			const id = `up-${++seq.current}`;
			setItems((now) => [
				...now,
				{
					id,
					name: file.name,
					size: file.size,
					type: file.type,
					state: "uploading",
					progress: 0,
				},
			]);
			let p = 0;
			const t = setInterval(() => {
				p += 0.1;
				if (p < 1) return patch(id, { progress: p });
				clearInterval(t);
				if (file.name.includes("fehler"))
					patch(id, {
						state: "failed",
						error: "Die Verbindung wurde unterbrochen",
					});
				else patch(id, { state: "ready", progress: undefined, href: "#neu" });
			}, 150);
		};
		return (
			<div className="grid max-w-xl gap-4 p-4">
				<Field label="Anhänge" hint="Höchstens drei Dateien">
					{(ids) => (
						<FileDropzone
							{...ids}
							multiple
							maxFiles={3 - items.length > 0 ? 3 - items.length : 1}
							accept=".pdf,.xml,image/*"
							maxSize={MAX}
							hint="PDF, XML oder Bild, bis 5 MB"
							labels={{
								prompt: "Dateien hierher ziehen oder",
								browse: "Dateien auswählen",
								over: "Zum Hinzufügen loslassen",
							}}
							onFiles={(files) => {
								setRefused([]);
								for (const f of files) upload(f);
							}}
							onReject={(r) =>
								setRefused(r.map((x) => sentence(x.reason, x.file.name)))
							}
						/>
					)}
				</Field>
				{refused.length > 0 && (
					<Callout tone="error" title="Nicht hinzugefügt">
						{refused.join(". ")}
					</Callout>
				)}
				<AttachmentList
					items={items}
					locale="de-DE"
					labels={labelsDe}
					onRemove={(id) => setItems((now) => now.filter((a) => a.id !== id))}
				/>
			</div>
		);
	},
};

/** Every state of a row: ready with a link, uploading with and without a known share, failed. English. */
export const Rows: Story = {
	render: () => (
		<div className="max-w-xl p-4">
			<AttachmentList
				items={[
					{
						id: "1",
						name: "contract-signed.pdf",
						size: 1_204_000,
						type: "application/pdf",
						href: "#c",
					},
					{
						id: "2",
						name: "site-photo-front-door.jpg",
						size: 3_480_000,
						type: "image/jpeg",
						href: "#p",
					},
					{
						id: "3",
						name: "annual-figures-2026.xlsx",
						size: 640_000,
						state: "uploading",
						progress: 0.45,
					},
					{
						id: "4",
						name: "backup-november.zip",
						size: 48_200_000,
						state: "uploading",
					},
					{
						id: "5",
						name: "scan-0042-with-a-very-long-name-that-has-to-be-cut-somewhere-sensible.pdf",
						size: 912_000,
						type: "application/pdf",
						state: "failed",
						error: "The file is over 5 MB",
					},
					{
						id: "6",
						name: "interview.m4a",
						size: 9_800_000,
						type: "audio/mp4",
						href: "#a",
					},
				]}
				onRemove={() => {}}
				labels={{
					list: "Attachments",
					open: (n) => `Open ${n}`,
					remove: (n) => `Remove ${n}`,
					uploading: "Uploading",
					failed: "Couldn't upload",
				}}
			/>
		</div>
	),
};

/** One file only, English: a second file in a drop is refused as a count. */
export const Single: Story = {
	render: () => {
		const [name, setName] = useState<string | null>(null);
		const [why, setWhy] = useState<string | null>(null);
		return (
			<div className="grid max-w-md gap-3 p-4">
				<FileDropzone
					accept="image/png,image/jpeg"
					maxSize={2_000_000}
					hint="PNG or JPEG, up to 2 MB"
					labels={{
						prompt: "Drop your logo here, or",
						browse: "Choose a file",
						over: "Drop to use it",
					}}
					onFiles={(f) => {
						setWhy(null);
						setName(f[0]?.name ?? null);
					}}
					onReject={(r) =>
						setWhy(r.map((x) => `${x.file.name}: ${x.reason}`).join("; "))
					}
				/>
				{name && <p className="text-sm">Using {name}</p>}
				{why && <p className="text-sm text-destructive">{why}</p>}
			</div>
		);
	},
};
