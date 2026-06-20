import { useWindowVirtualizer } from "@tanstack/react-virtual";
import {
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { cn } from "@/lib/utils";

type Props<T> = {
	items: T[];
	columns: number;
	estimateRowHeight: number;
	renderItem: (item: T, index: number) => ReactNode;
	getItemKey: (item: T, index: number) => string;
	hasNextPage?: boolean;
	isFetchingNextPage?: boolean;
	onLoadMore?: () => void;
	overscan?: number;
	className?: string;
	rowClassName?: string;
	rowGap?: string;
	loadingRow?: ReactNode;
};

export function VirtualizedGrid<T>({
	items,
	columns,
	estimateRowHeight,
	renderItem,
	getItemKey,
	hasNextPage,
	isFetchingNextPage,
	onLoadMore,
	overscan = 3,
	className,
	rowClassName,
	rowGap = "var(--spacing-card)",
	loadingRow,
}: Props<T>) {
	const parentRef = useRef<HTMLDivElement | null>(null);
	const [scrollMargin, setScrollMargin] = useState(0);

	useLayoutEffect(() => {
		const update = () => {
			if (!parentRef.current) return;
			const rect = parentRef.current.getBoundingClientRect();
			setScrollMargin(rect.top + window.scrollY);
		};
		update();
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	}, []);

	const rowCount = Math.ceil(items.length / columns);
	const totalCount = rowCount + (hasNextPage ? 1 : 0);

	const rowKeys = useMemo(() => {
		const keys: string[] = [];
		for (let row = 0; row < rowCount; row++) {
			const first = items[row * columns];
			keys.push(first ? getItemKey(first, row * columns) : `row-${row}`);
		}
		return keys;
	}, [items, rowCount, columns, getItemKey]);

	const virtualizer = useWindowVirtualizer({
		count: totalCount,
		estimateSize: () => estimateRowHeight,
		overscan,
		scrollMargin,
		getItemKey: (index) =>
			index < rowCount
				? (rowKeys[index] ?? `row-${index}`)
				: `sentinel-${index}`,
	});

	const virtualRows = virtualizer.getVirtualItems();

	useEffect(() => {
		if (!hasNextPage || !onLoadMore || isFetchingNextPage) return;
		const last = virtualRows[virtualRows.length - 1];
		if (last && last.index >= rowCount) {
			onLoadMore();
		}
	}, [virtualRows, rowCount, hasNextPage, isFetchingNextPage, onLoadMore]);

	return (
		<div
			ref={parentRef}
			className={className}
			style={{ height: virtualizer.getTotalSize(), position: "relative" }}
		>
			{virtualRows.map((virtualRow) => {
				const isSentinel = virtualRow.index >= rowCount;
				const rowItems = isSentinel
					? []
					: items.slice(
							virtualRow.index * columns,
							virtualRow.index * columns + columns,
						);

				return (
					<div
						key={virtualRow.key}
						data-index={virtualRow.index}
						ref={virtualizer.measureElement}
						style={{
							position: "absolute",
							top: 0,
							left: 0,
							width: "100%",
							transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
						}}
					>
						{isSentinel ? (
							loadingRow
						) : (
							<div
								className={cn("grid", rowClassName)}
								style={{ paddingBottom: rowGap }}
							>
								{rowItems.map((item, i) => {
									const absoluteIndex = virtualRow.index * columns + i;
									return (
										<div key={getItemKey(item, absoluteIndex)}>
											{renderItem(item, absoluteIndex)}
										</div>
									);
								})}
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
