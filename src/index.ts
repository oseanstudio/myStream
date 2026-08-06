// The runner's entry point. It discovers plugins by their DEFAULT EXPORT, which must be the
// `PluginDef` — `defineLibraryPlugin` returns that as `.def` alongside the CLI entry, so the two
// entry points stay thin and the definition lives in one place (./plugin.ts).
import { plugin } from "./plugin.js";

export default plugin.def;
