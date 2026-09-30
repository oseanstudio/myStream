// A platform's firmware as a RomM server keeps it (`/api/firmware`), staged into a folder of
// this plugin's own. The host then puts it where the emulator reads it, or runs the emulator's
// own installer: that knowledge is hermir's catalog, not ours.
import * as fs from "node:fs";
import * as path from "node:path";

/** A firmware file as RomM lists it. */
export interface FirmwareFile {
	readonly id: number;
	readonly file_name: string;
	readonly file_size_bytes: number;
}

export interface FirmwareClient {
	firmware(platformId: number): Promise<FirmwareFile[]>;
	download(p: string, dest: string): Promise<void>;
}

const present = (file: string, size: number): boolean => {
	try {
		const st = fs.statSync(file);
		return st.isFile() && (size <= 0 || st.size === size);
	} catch {
		return false;
	}
};

/** Files RomM lists that cannot be written safely stay on the server. */
const safeName = (name: string): boolean =>
	name !== "" &&
	!name.includes("/") &&
	!name.includes("\\") &&
	name !== ".." &&
	name !== ".";

/**
 * Download what the server lists for the platform into `dir`, skipping files already there at
 * their full size. `true` when the server has firmware for it, so `dir` is worth handing over.
 */
export const stageFirmware = async (
	client: FirmwareClient,
	platformId: number,
	dir: string,
): Promise<boolean> => {
	const files = (await client.firmware(platformId)).filter((f) =>
		safeName(f.file_name),
	);
	if (files.length === 0) return false;
	fs.mkdirSync(dir, { recursive: true });
	for (const f of files) {
		const dest = path.join(dir, f.file_name);
		if (present(dest, f.file_size_bytes)) continue;
		await client.download(
			`/api/firmware/${f.id}/content/${encodeURIComponent(f.file_name)}`,
			dest,
		);
	}
	return true;
};
