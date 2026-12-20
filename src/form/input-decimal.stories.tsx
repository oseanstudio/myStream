import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { InDialog } from "../../.storybook/story-frame";
import { InputDecimal, InputMoney, InputPercent } from "./input-decimal";
import { Label } from "./label";

const meta: Meta<typeof InputDecimal> = {
	title: "form/InputDecimal",
	component: InputDecimal,
};

export default meta;

type Story = StoryObj<typeof InputDecimal>;

type Common = {
	size?: "default" | "sm";
	disabled?: boolean;
	"aria-invalid"?: boolean;
	allowNegative?: boolean;
	min?: string;
	max?: string;
};

/** The same value in both locales: type `1.234,56` or `1,234.56`; blur or Enter commits. */
const Pair = ({
	initial,
	render,
}: {
	initial: string | null;
	render: (
		locale: string,
		value: string | null,
		set: (v: string | null) => void,
		id: string,
	) => React.ReactNode;
}) => {
	const [value, setValue] = useState<string | null>(initial);
	return (
		<div className="flex w-full max-w-xl flex-col gap-4">
			{["en-US", "de-DE"].map((locale) => (
				<div key={locale} className="flex flex-col gap-1.5">
					<Label htmlFor={`d-${locale}`}>{locale}</Label>
					{render(locale, value, setValue, `d-${locale}`)}
				</div>
			))}
			<p data-testid="value" className="text-muted-foreground text-xs">
				value = {JSON.stringify(value)}
			</p>
		</div>
	);
};

const Decimal = ({
	initial = "1234.5",
	...rest
}: Common & { initial?: string | null }) => (
	<Pair
		initial={initial}
		render={(locale, value, set, id) => (
			<InputDecimal
				id={id}
				locale={locale}
				value={value}
				onValueChange={set}
				minScale={2}
				{...rest}
			/>
		)}
	/>
);

export const Default: Story = { render: () => <Decimal /> };

export const Empty: Story = {
	render: () => (
		<Pair
			initial={null}
			render={(locale, value, set, id) => (
				<InputDecimal
					id={id}
					locale={locale}
					value={value}
					onValueChange={set}
					placeholder="0,00"
				/>
			)}
		/>
	),
};

export const Small: Story = { render: () => <Decimal size="sm" /> };

export const Disabled: Story = { render: () => <Decimal disabled /> };

export const Invalid: Story = { render: () => <Decimal aria-invalid /> };

/** `allowNegative`, and `min`/`max` clamped on blur: try 500 (becomes 100) or -3. */
export const Bounds: Story = {
	render: () => <Decimal initial="25" allowNegative min="-10" max="100" />,
};

/** The sign sits where the locale puts it: before the figure in en-US, after it in de-DE. */
export const Money: Story = {
	render: () => (
		<div className="flex w-full max-w-xl flex-col gap-4">
			<Pair
				initial="1234.5"
				render={(locale, value, set, id) => (
					<InputMoney
						id={id}
						locale={locale}
						currency="EUR"
						value={value}
						onValueChange={set}
					/>
				)}
			/>
			<div className="grid grid-cols-3 gap-3">
				{[
					["JPY", "1500"],
					["KWD", "12.345"],
					["USD", "9.9"],
				].map(([currency, v]) => (
					<InputMoney
						key={currency}
						locale="en-US"
						currency={currency ?? "USD"}
						value={v ?? null}
						onValueChange={() => {}}
						aria-label={currency}
						size="sm"
					/>
				))}
			</div>
		</div>
	),
};

/** The same rule for other locales and currencies: `CHF 1’234.50` in de-CH, `1 234,50 €` in fr-FR. */
export const MoneySignPosition: Story = {
	render: () => (
		<div className="flex w-full max-w-xl flex-col gap-3">
			{[
				["en-US", "USD"],
				["en-GB", "GBP"],
				["de-DE", "EUR"],
				["de-CH", "CHF"],
				["fr-FR", "EUR"],
				["ja-JP", "JPY"],
			].map(([locale, currency]) => (
				<div key={locale} className="flex flex-col gap-1.5">
					<Label htmlFor={`m-${locale}`}>
						{locale} {currency}
					</Label>
					<InputMoney
						id={`m-${locale}`}
						locale={locale ?? "en-US"}
						currency={currency ?? "USD"}
						value="1234.5"
						onValueChange={() => {}}
					/>
				</div>
			))}
		</div>
	),
};

export const MoneyWithCode: Story = {
	render: () => (
		<Pair
			initial="1234.5"
			render={(locale, value, set, id) => (
				<InputMoney
					id={id}
					locale={locale}
					currency="EUR"
					currencyDisplay="code"
					value={value}
					onValueChange={set}
				/>
			)}
		/>
	),
};

export const Percent: Story = {
	render: () => (
		<Pair
			initial="19"
			render={(locale, value, set, id) => (
				<InputPercent
					id={id}
					locale={locale}
					value={value}
					onValueChange={set}
					max="100"
				/>
			)}
		/>
	),
};

/** A prefix sits before the number: `align="start"` keeps both together. */
export const PrefixAndAlign: Story = {
	render: () => (
		<div className="flex w-full max-w-xl flex-col gap-3">
			<InputDecimal
				locale="en-US"
				value="42.5"
				onValueChange={() => {}}
				prefix="$"
				aria-label="Prefix"
			/>
			<InputDecimal
				locale="en-US"
				value="42.5"
				onValueChange={() => {}}
				prefix="$"
				align="start"
				aria-label="Start"
			/>
			<InputDecimal
				locale="de-DE"
				value="2.5"
				onValueChange={() => {}}
				suffix="kg"
				scale={3}
				aria-label="Weight"
			/>
		</div>
	),
};

export const InADialogForm: Story = {
	render: () => (
		<InDialog title="New line item">
			<form
				className="flex flex-col gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					const data = new FormData(e.currentTarget);
					e.currentTarget.dataset.posted = String(data.get("amount"));
				}}
			>
				<Label htmlFor="amount">Amount</Label>
				<InputMoney
					id="amount"
					name="amount"
					locale="de-DE"
					currency="EUR"
					value="19.9"
					onValueChange={() => {}}
				/>
			</form>
		</InDialog>
	),
};
