// The registry through advapi32, in-process: UTF-16 end to end and nothing spawned. A plugin's
// AppContainer refuses to start PowerShell, and `reg.exe` prints the OEM code page, which garbles
// a path outside ASCII. Windows only: elsewhere a key never opens and a list is empty.
import { dlopen, FFIType } from "bun:ffi";

export const HKEY_LOCAL_MACHINE = 0xffff_ffff_8000_0002n;
export const HKEY_USERS = 0xffff_ffff_8000_0003n;
export const ERROR_ACCESS_DENIED = 5;
/** `KEY_READ | KEY_WOW64_64KEY`: the 64-bit view, `WOW6432Node` named where it is wanted. */
const KEY_READ_64 = 0x2_0019 | 0x0100;
/** `RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND`. */
const STRING_VALUE = 0x2 | 0x4 | 0x1000_0000;
const ERROR_MORE_DATA = 234;

const load = () =>
	dlopen("advapi32.dll", {
		RegOpenKeyExW: {
			args: [FFIType.u64, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr],
			returns: FFIType.i32,
		},
		RegEnumKeyExW: {
			args: [
				FFIType.u64,
				FFIType.u32,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.ptr,
			],
			returns: FFIType.i32,
		},
		RegGetValueW: {
			args: [
				FFIType.u64,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.u32,
				FFIType.ptr,
				FFIType.ptr,
				FFIType.ptr,
			],
			returns: FFIType.i32,
		},
		RegCloseKey: { args: [FFIType.u64], returns: FFIType.i32 },
	}).symbols;
type Advapi = ReturnType<typeof load>;
let loaded: Advapi | null | undefined;

/** advapi32, loaded once; `null` off Windows or when it does not load. */
const advapi = (): Advapi | null => {
	if (loaded === undefined) {
		try {
			loaded = process.platform === "win32" ? load() : null;
		} catch {
			loaded = null;
		}
	}
	return loaded;
};

/** Whether this process can read the registry at all. */
export const available = (): boolean => advapi() !== null;

const wide = (s: string): Buffer => Buffer.from(`${s}\0`, "utf16le");

/** Run `use` on `path` under `root`, opened for reading; otherwise the Win32 error code. */
export const withKey = <T>(
	root: bigint,
	path: string,
	use: (key: bigint) => T,
): { value: T } | { error: number } => {
	const api = advapi();
	if (!api) return { error: -1 };
	const opened = new BigUint64Array(1);
	const rc = api.RegOpenKeyExW(root, wide(path), 0, KEY_READ_64, opened);
	if (rc !== 0) return { error: rc };
	const key = opened[0] ?? 0n;
	try {
		return { value: use(key) };
	} finally {
		api.RegCloseKey(key);
	}
};

/** The immediate subkey names of an open key, or of a root such as `HKEY_USERS`. */
export const subKeys = (key: bigint): string[] => {
	const api = advapi();
	if (!api) return [];
	const out: string[] = [];
	for (let i = 0; ; i++) {
		// A key name is at most 255 characters.
		const name = Buffer.alloc(512);
		const len = new Uint32Array([256]);
		const rc = api.RegEnumKeyExW(key, i, name, len, null, null, null, null);
		if (rc !== 0) return out;
		out.push(name.subarray(0, (len[0] ?? 0) * 2).toString("utf16le"));
	}
};

/** A string value of `sub` under an open key (`""` for the key itself), unexpanded. */
export const stringValue = (
	key: bigint,
	sub: string,
	name: string,
): string | undefined => {
	const api = advapi();
	if (!api) return undefined;
	const size = new Uint32Array([1024]);
	for (let attempt = 0; attempt < 2; attempt++) {
		const data = Buffer.alloc(size[0] ?? 0);
		const rc = api.RegGetValueW(
			key,
			wide(sub),
			wide(name),
			STRING_VALUE,
			null,
			data,
			size,
		);
		if (rc === 0) {
			return data.subarray(0, size[0]).toString("utf16le").replace(/\0+$/, "");
		}
		if (rc !== ERROR_MORE_DATA) return undefined;
	}
	return undefined;
};
