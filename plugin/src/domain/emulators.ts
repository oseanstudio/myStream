// The emulators this host has, as the host found them (`GET /emulators`): what hermir installed
// and every copy it detected. The plugin looks for nothing itself; it would see only what its
// sandbox shows it.
import type { DetectedEmulator } from "@rom-manager/contract";

export type { DetectedEmulator };

const str = (v: unknown): string | undefined =>
	typeof v === "string" && v !== "" ? v : undefined;

/**
 * One copy per emulator: the host's own install first, else the first copy it detected. Rows
 * the host does not have a copy of are left out.
 */
export const detectedFromHost = (rows: unknown): DetectedEmulator[] =>
	(Array.isArray(rows) ? rows : []).flatMap((row): DetectedEmulator[] => {
		const r = row as {
			id?: unknown;
			name?: unknown;
			managed?: { exe?: unknown } | null;
			detected?: ReadonlyArray<{
				kind?: unknown;
				exe?: unknown;
				config_root?: unknown;
			}>;
			cores?: unknown;
		};
		const id = str(r.id);
		if (!id) return [];
		const first = r.detected?.[0];
		const exe = str(r.managed?.exe) ?? str(first?.exe);
		if (!exe) return [];
		const cores = Array.isArray(r.cores)
			? r.cores.filter((c): c is string => typeof c === "string")
			: null;
		return [
			{
				id,
				name: str(r.name) ?? id,
				kind: r.managed?.exe ? "managed" : (str(first?.kind) ?? "native"),
				exe,
				configRoot: str(first?.config_root) ?? null,
				cores,
			},
		];
	});
