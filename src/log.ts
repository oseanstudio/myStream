// A tiny stamped logger, matching the runner's line format so a plugin's output reads consistently in
// the runner journal. `child` prefixes a scope (e.g. `[scan]`).
export type Logger = (line: string) => void;

export const makeLogger = (prefix = "rom-manager"): Logger => {
	return (line: string) =>
		console.log(`${new Date().toISOString()} [${prefix}] ${line}`);
};

export const log: Logger = makeLogger();
