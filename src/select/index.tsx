import {
	SelectItem as Item,
	SelectTrigger as Trigger,
} from "@unom/ui/form/select";
import type { ComponentProps } from "react";

/** @unom/ui's trigger as a form field: it fills its row. `block={false}` hugs the value instead. */
export const SelectTrigger = (props: ComponentProps<typeof Trigger>) => (
	<Trigger block {...props} />
);

/** @unom/ui's option with the house wash under the highlighted one. */
export const SelectItem = (props: ComponentProps<typeof Item>) => (
	<Item wash {...props} />
);

export {
	Select,
	SelectContent,
	SelectGroup,
	SelectLabel,
	SelectScrollDownButton,
	SelectScrollUpButton,
	SelectSeparator,
	SelectValue,
} from "@unom/ui/form/select";
