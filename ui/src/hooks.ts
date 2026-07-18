import { useCallback, useEffect, useState } from "react";
import { type Config, getConfig, putConfig } from "./api.js";

/** Load + save the plugin config, with a local editable copy. */
export const useConfig = () => {
	const [config, setConfig] = useState<Config | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string>();

	const reload = useCallback(() => {
		getConfig()
			.then(setConfig)
			.catch((e) => setError(String(e)));
	}, []);
	useEffect(reload, [reload]);

	const save = useCallback(async (next: Config): Promise<boolean> => {
		setSaving(true);
		setError(undefined);
		try {
			setConfig(await putConfig(next));
			return true;
		} catch (e) {
			setError(String(e));
			return false;
		} finally {
			setSaving(false);
		}
	}, []);

	return { config, setConfig, reload, save, saving, error };
};

/** The platform id out of an `external_id` (`snes/Foo.sfc` → `snes`; `snes/0/Foo.sfc` → `snes`). */
export const platformOf = (externalId: string): string =>
	externalId.split("/")[0] ?? "";
