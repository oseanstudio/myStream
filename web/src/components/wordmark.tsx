import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
	return (
		<span className={cn("inline-flex items-center font-semibold leading-none text-highlight", className)}>
			myStream
		</span>
	);
}

export default Wordmark;
