// A tiny stamped logger, matching the runner's line format so the plugin's output reads consistently
// in the runner journal.
export type Logger = (line: string) => void;

export const makeLogger = (prefix = "playnite"): Logger => {
	return (line: string) =>
		console.log(`${new Date().toISOString()} [${prefix}] ${line}`);
};

export const log: Logger = makeLogger();
