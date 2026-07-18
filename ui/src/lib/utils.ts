import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** shadcn/ui's class combiner: merge conditional classes, dedupe Tailwind conflicts (same as the console). */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
