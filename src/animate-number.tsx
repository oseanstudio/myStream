import type { Variants } from "motion";
import {
	AnimatePresence,
	motion,
	type Transition,
	useReducedMotion,
} from "motion/react";
import { type FC, useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

type Group = "prefix" | "integer" | "fraction" | "suffix";
type Direction = "up" | "down";

type Slot = {
	slotKey: string;
	group: Group;
	value: string;
};

export type AnimateNumberProps = {
	/** The numeric value to display. When it changes, the slot whose character
	 *  changed animates in the direction matching whether the overall value
	 *  went up or down. */
	children: number;

	/** Options passed to `Intl.NumberFormat` as the second arg. Controls
	 *  currency, units, grouping, fraction digits, compact notation, etc. */
	format?: Intl.NumberFormatOptions;
	/** Locale(s) passed to `Intl.NumberFormat` as the first arg. Defaults to
	 *  the host locale. */
	locales?: Intl.LocalesArgument;
	/** Motion transition applied to every per-character slide + fade. */
	transition?: Transition;

	className?: string;
	/** Extra classes applied to leading non-numeric chars (currency, signs). */
	prefixClassName?: string;
	/** Extra classes applied to integer-side digits and group separators. */
	integerClassName?: string;
	/** Extra classes applied to the decimal separator and fraction digits. */
	fractionClassName?: string;
	/** Extra classes applied to trailing non-numeric chars (percent, units). */
	suffixClassName?: string;
};

const DEFAULT_TRANSITION: Transition = {
	type: "spring",
	stiffness: 320,
	damping: 28,
	mass: 0.6,
};

// up   = value went up → digits roll DOWN (new enters from top, old exits bottom)
// down = value went down → digits roll UP   (new enters from bottom, old exits top)
const SLOT_VARIANTS: Variants = {
	enter: (dir: Direction) => ({
		y: dir === "up" ? "-100%" : "100%",
		opacity: 0,
	}),
	visible: { y: 0, opacity: 1 },
	exit: (dir: Direction) => ({
		y: dir === "up" ? "100%" : "-100%",
		opacity: 0,
	}),
};

// Outer wrapper variants — used when a whole slot is added (e.g. 99 → 100) or
// removed (e.g. 100 → 99). Subtle fade so the digit-count change isn't a snap.
const WRAPPER_VARIANTS: Variants = {
	enter: { opacity: 0 },
	visible: { opacity: 1 },
	exit: { opacity: 0 },
};

const partition = (
	value: number,
	locales: Intl.LocalesArgument | undefined,
	format: Intl.NumberFormatOptions | undefined,
): Slot[] => {
	const parts = new Intl.NumberFormat(locales, format).formatToParts(value);

	const isIntChar = (t: Intl.NumberFormatPart["type"]) =>
		t === "integer" || t === "group";
	const isFracChar = (t: Intl.NumberFormatPart["type"]) =>
		t === "decimal" || t === "fraction";

	const firstNumericIdx = parts.findIndex(
		(p) => isIntChar(p.type) || isFracChar(p.type),
	);
	let lastNumericIdx = -1;
	for (let i = parts.length - 1; i >= 0; i--) {
		const p = parts[i];
		if (!p) continue;
		if (isIntChar(p.type) || isFracChar(p.type)) {
			lastNumericIdx = i;
			break;
		}
	}

	let intCharCount = 0;
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i];
		if (!p) continue;
		if (isIntChar(p.type)) intCharCount += p.value.length;
		else if (isFracChar(p.type)) break;
	}

	const out: Slot[] = [];
	let intPosFromStart = 0;
	let fracPosFromStart = 0;
	let prefixSeq = 0;
	let suffixSeq = 0;

	parts.forEach((p, i) => {
		const beforeNumeric = i < firstNumericIdx;
		const afterNumeric = i > lastNumericIdx;

		if (beforeNumeric) {
			for (const ch of p.value) {
				out.push({
					slotKey: `pre-${prefixSeq++}-${p.type}`,
					value: ch,
					group: "prefix",
				});
			}
			return;
		}

		if (afterNumeric) {
			for (const ch of p.value) {
				out.push({
					slotKey: `suf-${suffixSeq++}-${p.type}`,
					value: ch,
					group: "suffix",
				});
			}
			return;
		}

		if (isIntChar(p.type)) {
			for (const ch of p.value) {
				const posFromEnd = intCharCount - 1 - intPosFromStart;
				out.push({
					slotKey: `int-${posFromEnd}`,
					value: ch,
					group: "integer",
				});
				intPosFromStart += 1;
			}
			return;
		}

		if (p.type === "decimal") {
			out.push({ slotKey: "decimal", value: p.value, group: "fraction" });
			return;
		}

		if (p.type === "fraction") {
			for (const ch of p.value) {
				out.push({
					slotKey: `frac-${fracPosFromStart}`,
					value: ch,
					group: "fraction",
				});
				fracPosFromStart += 1;
			}
			return;
		}
	});

	return out;
};

const groupClassName = (
	group: Group,
	prefix?: string,
	integer?: string,
	fraction?: string,
	suffix?: string,
) => {
	switch (group) {
		case "prefix":
			return prefix;
		case "integer":
			return integer;
		case "fraction":
			return fraction;
		case "suffix":
			return suffix;
	}
};

interface SlotViewProps {
	slot: Slot;
	direction: Direction;
	transition: Transition;
	groupClass?: string;
}

const SlotView: FC<SlotViewProps> = ({
	slot,
	direction,
	transition,
	groupClass,
}) => {
	// Bump a tick on every value change so each transition uses a fresh React
	// key. Without this, a value that re-appears before the prior exit finishes
	// would reuse the still-exiting motion node (visual glitch on fast sweeps).
	const tickRef = useRef(0);
	const prevValueRef = useRef<string | null>(null);
	if (prevValueRef.current !== slot.value) {
		tickRef.current += 1;
		prevValueRef.current = slot.value;
	}

	return (
		// No `layout` prop here on purpose: when the parent (e.g. a slider's
		// popover) is transforming via motion values, motion's layout system
		// would re-measure each slot's viewport rect every frame and spring
		// toward the new position, which lags the parent transform and looks
		// like the digits drift in the slide direction. Slot adds/removes
		// (e.g. 99 → 100) snap instead of animating position — acceptable.
		<motion.span
			aria-hidden="true"
			variants={WRAPPER_VARIANTS}
			initial="enter"
			animate="visible"
			exit="exit"
			transition={transition}
			className="relative inline-block overflow-hidden align-baseline leading-[1em]"
		>
			<AnimatePresence mode="popLayout" initial={false} custom={direction}>
				<motion.span
					key={tickRef.current}
					custom={direction}
					variants={SLOT_VARIANTS}
					initial="enter"
					animate="visible"
					exit="exit"
					transition={transition}
					className={cn("inline-block", groupClass)}
				>
					{slot.value === " " ? " " : slot.value}
				</motion.span>
			</AnimatePresence>
		</motion.span>
	);
};

/**
 * Animates between numeric values by sliding each character into place. Uses
 * `Intl.NumberFormat` for locale-aware formatting (currency, units, grouping,
 * compact notation, etc.).
 *
 * Stable digits stay put across renders; only the slots whose character
 * actually changed animate. When the overall value increases, digits roll
 * down (new enters from above); when it decreases, digits roll up.
 *
 * For composite displays like `mm:ss`, compose multiple `AnimateNumber`
 * instances with literal separators between them.
 */
export const AnimateNumber: FC<AnimateNumberProps> = ({
	children,
	format,
	locales,
	transition = DEFAULT_TRANSITION,
	className,
	prefixClassName,
	integerClassName,
	fractionClassName,
	suffixClassName,
}) => {
	const shouldReduceMotion = useReducedMotion();

	const slots = useMemo(
		() => partition(children, locales, format),
		[children, locales, format],
	);
	const fullFormatted = useMemo(
		() => new Intl.NumberFormat(locales, format).format(children),
		[children, locales, format],
	);

	// Compare to previous render's value to derive scroll direction. Updated
	// in an effect so Strict Mode's double-render doesn't desync the ref.
	const prevValueRef = useRef(children);
	const direction: Direction =
		children >= prevValueRef.current ? "up" : "down";
	useEffect(() => {
		prevValueRef.current = children;
	}, [children]);

	if (shouldReduceMotion) {
		return (
			<span
				className={cn("inline-flex items-baseline tabular-nums", className)}
			>
				{fullFormatted}
			</span>
		);
	}

	return (
		<span
			className={cn(
				"inline-flex items-baseline tabular-nums relative",
				className,
			)}
		>
			<span className="sr-only">{fullFormatted}</span>
			<AnimatePresence initial={false} mode="popLayout">
				{slots.map((slot) => (
					<SlotView
						key={slot.slotKey}
						slot={slot}
						direction={direction}
						transition={transition}
						groupClass={groupClassName(
							slot.group,
							prefixClassName,
							integerClassName,
							fractionClassName,
							suffixClassName,
						)}
					/>
				))}
			</AnimatePresence>
		</span>
	);
};
