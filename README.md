# ui

`@unom/ui`: the unom primitives (button, card, dialog, form fields, badge, tabs, toast, …), one
subpath export each. Run `bun run storybook` for the catalogue.

## Opt-in looks

The defaults stay as they are; these switch a correction on where a page wants it.

| Prop | On | Does |
|---|---|---|
| `wash` | `Button`, `AnimatedButton` (`outline`, `ghost`) | hover with `bg-primary/15` under `text-main`, instead of the accent wash |
| `ring="soft"` | `Card`, `AnimatedCard` | a 1 px ring at `accent/40` |
| `variant="primary"` | `Badge` | the `--primary` tint, which lightens in dark mode where `--brand` does not |
| `size="sm"` | `InputText`, `InputNumber`, and the decimal and date fields | 2.25rem tall with `text-sm`, for dense rows |
| `autosize`, `maxRows` | `Textarea` | grows with its content, up to `maxRows` |
| `quiet` | `Checkbox` | unchecked border in the quiet text colour instead of `border-input` |
| `block` | `SelectTrigger` | fills its row (`w-full`) instead of hugging the value |
| `wash` | `SelectItem` | highlight with `bg-primary/15` under `text-foreground` |
| `label`, `labels` | `Spinner`, `CodeBlock` | the screen-reader strings, for an app that is not in English |

`CardHeader`, `CardTitle`, `CardDescription`, `CardContent` (`flush` for full bleed) and
`CardFooter` own a card's inset; put them in a card with `padding={false}`.

`Avatar` comes in 28, 32, 36 and 48 px (`size` `sm`, `md`, `default`, `lg`) and sends no referrer to
the host of the picture.

`@unom/app-ui` turns these on for the unom apps, and `@unom/style/static/theme.css` is the theme
they assume.

## Locale-aware fields

`InputDecimal`, `InputMoney`, `InputPercent`, `DatePicker`, `DateRangePicker`, `PeriodPicker` and
`Calendar` take a `locale` (BCP 47) and read and write that locale's notation: `1.234,56` in
`de-DE`, `1,234.56` in `en-US`. Values are canonical strings (`"1234.5"`, `"2026-12-24"`,
`"2026-Q4"`), never floats or `Date`s. `InputMoney` puts the currency sign where the locale does:
before the figure in `en-US`, after it in `de-DE`. These fields have no English built in: the strings a screen
reader needs come in as `labels`.

## Release

Bump `version` in `package.json` in a `chore(release)` commit, merge it, then
`bun run build && bun publish` (the `@unom` scope resolves to git.unom.io's npm registry).
