import type { ButtonHTMLAttributes, ReactNode } from "react";
import { createContext, useCallback, useContext, useState } from "react";

export const Card = ({
	title,
	hint,
	right,
	children,
}: {
	title?: string;
	hint?: string;
	right?: ReactNode;
	children: ReactNode;
}) => (
	<div className="card">
		{(title || right) && (
			<div className="row spread" style={{ marginBottom: hint ? 0 : 8 }}>
				{title && <h2>{title}</h2>}
				{right}
			</div>
		)}
		{hint && <p className="hint">{hint}</p>}
		{children}
	</div>
);

export const Button = ({
	primary,
	children,
	...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) => (
	<button type="button" className={`btn${primary ? " primary" : ""}`} {...rest}>
		{children}
	</button>
);

export const Badge = ({
	tone,
	children,
}: {
	tone?: "ok" | "warn" | "accent";
	children: ReactNode;
}) => <span className={`badge${tone ? ` ${tone}` : ""}`}>{children}</span>;

// ── Toasts ────────────────────────────────────────────────────────────────────────────────────
const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export const ToastHost = ({ children }: { children: ReactNode }) => {
	const [msg, setMsg] = useState<string>();
	const show = useCallback((m: string) => {
		setMsg(m);
		window.setTimeout(() => setMsg(undefined), 2600);
	}, []);
	return (
		<ToastCtx.Provider value={show}>
			{children}
			{msg && <div className="toast">{msg}</div>}
		</ToastCtx.Provider>
	);
};
