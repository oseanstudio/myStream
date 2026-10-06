// A text field that saves on Enter or when it loses focus, and only when the text changed.
// Empty saves as `null`. Give it `key={value}` so a change from elsewhere resets it.
import { InputText } from "@unom/ui/form/input-text";
import { cn } from "@unom/ui/lib/utils";
import { useState } from "react";

export const CommitInput = ({
	value,
	label,
	onCommit,
	placeholder = "none",
	className,
	type,
}: {
	value: string | null;
	label: string;
	onCommit: (v: string | null) => void;
	placeholder?: string;
	className?: string;
	type?: "text" | "password";
}) => {
	const [text, setText] = useState(value ?? "");
	const commit = () => {
		if (text.trim() !== (value ?? "")) onCommit(text.trim() || null);
	};
	return (
		<InputText
			type={type}
			value={text}
			onChange={(e) => setText(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === "Enter") commit();
			}}
			placeholder={placeholder}
			className={cn("w-64", className)}
			aria-label={label}
		/>
	);
};
