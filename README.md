# @unom/app-ui

Composite, app-level UI blocks shared across the unom/punktfunk apps (the
marketing site, the docs site, plugin UIs). One layer up from
[`@unom/ui`](https://git.unom.io/unom/-/packages), which is primitives only —
this package hosts larger blocks/sections that more than one app renders, so
they stay in sync instead of being hand-mirrored per repo.

Components are themed entirely through `@unom/style`'s semantic tokens
(`neutral-accent`, `main`, `brand`, …). Each consumer maps those tokens to
its own surfaces (the marketing site's blue theme, the docs' Fumadocs
violet/dark chrome, the console's translucent dark chrome), so the markup is
identical while each site keeps its palette.

The 0.2.0 blocks are the plugin-composite layer: the console design language
(entry stagger, quint ease-out, brand hover-wash, translucent chrome) packaged
for plugin UIs. They compose `@unom/ui` ≥ 0.9.1 primitives, are generic (zero
punktfunk imports) and weightless — no sound or material providers required.

The 0.4.0 blocks are the app layer of the unom web apps (accounts, translate, the console's
patterns): the house primitives, the loading and error state, the motion helpers and the
promise-style dialogs. They need `@unom/ui` ≥ 0.11 and the theme in
`@unom/style/static/theme.css`; add `@source "../node_modules/@unom/app-ui/dist/**/*.{js,mjs}"`
to the app's stylesheet so Tailwind keeps their classes.

The 0.5.0 blocks are the data-heavy app pieces (invoicing, bookkeeping): the menu, tables, lists,
forms and shell that accounts, translate, improve and the console each copied by hand. They also
need `radix-ui` ^1.6.7 as a peer (`@unom/ui` already does), and `motion` 13 or 14. `@unom/ui` 0.11
or 0.12 and `@unom/style` 0.5 or 0.6 both work.

The 0.6.0 blocks are the pickers, the chart and the small flow pieces: `combobox`, `multi-select`,
`tag-input`, `command`, `chart`, `file-dropzone`, `sortable-list`, `stepper` and `timeline`. The
peer ranges of 0.5.0 still hold, with three exceptions that only matter to the blocks named:
`combobox`, `multi-select` and `tag-input` open their list in `@unom/ui`'s `popover`, which
exists from 0.12; `chart` takes its series colours from `--chart-1` to `--chart-5`, which
`@unom/style` has from 0.6. `command` needs the optional peer `cmdk` ^1.1 and `chart` the
optional peer `recharts` ^3; an app that imports neither never installs them.

0.6.0 also adds to blocks of 0.5.0, all optional and none changing what it did: `DataTable`
columns take `phone`, `isEmpty` and `truncate`; `CopyField` takes `multiline`; `Field` gives out
its label's id; `SettingsGroup` and `SettingsRow` draw with the theme's tokens only.

0.7.0 adds `select`, `api-tokens` and `fill`, and optional parts to `menu`, `page-header`,
`problem` and `app-shell`. Nothing changes its name or its default. `select`, and with it the page
sizes of `Pagination`, needs `@unom/ui` 0.12.

## Subpath exports

- `@unom/app-ui/button`, `/card`, `/badge`, `/dialog` — `@unom/ui`'s primitives with the house
  look switched on: `Button` hovers `outline` and `ghost` with the primary wash; `Card` has the
  soft ring and no inset of its own (`CardHeader`, `CardContent` (`flush`), … own it); `Badge`
  defaults to `primary`; `DialogContent` is the surface in its portal and overlay, centred,
  its sections staggered in.
- `@unom/app-ui/select` — `@unom/ui`'s select with both of its quiet switches on: `SelectTrigger`
  fills its row (`block={false}` hugs the value) and `SelectItem` highlights with the house wash.
- `@unom/app-ui/stagger` — `Stagger`, `staggerProps(gap)`, `capped(gap)`, `ROW`, `FADE`,
  `ROW_EXIT`, `CARD_EXIT`, `ROW_GAP`, `STAGGER_GAP`: the house cadence for lists and groups,
  capped at ten siblings.
- `@unom/app-ui/query-state` — `<QueryState>`: spinner, failure with Retry, or the server's
  refusal, then `children`. The app passes its `labels` and a `refusal(error)` reader once, in a
  local binding. `retryable(error)` shows a refusal with Retry; `delayMs` holds the spinner back.
- `@unom/app-ui/app-shell` — `<AppShell>`: the sidebar (icon rail from `sm`, full from `lg`),
  the phone's bottom bar with a More list, a skip link and the content column. The app passes
  `nav` as data and `renderLink` for its router; it knows no router itself. `<AppFrame>` is the
  frame of an app without a sidebar: `header`, the page, and a `footer` in line with the header.
  Sets `--app-bottom-inset` for sticky-bottom blocks.
- `@unom/app-ui/page-header` — `<PageHeader>`: the `h1`, its hint, actions that wrap, a back link,
  badges. `entrance={false}` draws it at once, so the server's HTML shows the title; a title still
  loading keeps its line.
- `@unom/app-ui/data-table` — `<DataTable<Row>>`: a controlled table for server-driven lists:
  sortable headers, selection with Shift-click ranges and a bulk bar, rows as links, row tone,
  busy rows, a sticky header, a totals row. Columns marked `wide` fold under the first cell on a
  phone. A column with `phone: "hide"` is dropped there instead of folded; a folded line leaves
  out an empty cell (`isEmpty(row)`; by default a cell that renders nothing, an empty string or a
  lone dash); `truncate` cuts a column to one line with its text in `title`, and wants a `width`.
  `/table` holds the parts (`WIDE`, `RowDetails`, `MotionTableRow`), `/pagination` the
  `Pagination` and `LoadMore` that go under it, `/filter-bar` the search and filters above it.
- `@unom/app-ui/menu` — `Menu`, `MenuItem`, `MenuChoice`, `MenuCheck`, `MenuGroup`, `RowMenu`:
  Radix's dropdown in the house tokens, painting above dialogs, in either reading direction.
  `MenuChoice` takes an `icon`, `tick="end"` for the tick at the option's far side, and
  `showValue={false}`; `MenuGroup` is a named group between two lines.
- `@unom/app-ui/field` — `<Field>` (label, hint, error, optional mark wired to one control by a
  render prop), `FieldRow`, `FormSection`. The render prop's second argument holds `labelId`, and
  `useField()` gives it further down, for a group of controls that `aria-labelledby` the label.
- `@unom/app-ui/callout`, `/description-list`, `/copy`, `/problem` — a tinted notice, a `dl`
  grid, `CopyButton` and `CopyField` (`multiline` wraps a long command in a box with the button
  in its corner), and the card for a page that cannot show what was asked, its title the `h1`.
- `@unom/app-ui/fill` — `fill(text, parts)`: a translated sentence with a link or another node in
  the place of each `{name}`.
- `@unom/app-ui/api-tokens` — `<ApiTokens>`: a person's API tokens in three cards. A form with name
  and expiry, the new token shown this once, the list with Revoke, and how to use one. The app
  passes its query, its bound `QueryState`, `onCreate`, `onRevoke`, a required `onFail`, and every
  word; `scopes` is a slot in the form. Needs `DialogsProvider`.
- `@unom/app-ui/segmented` — `<Segmented>`: one of up to four values, every option visible.
- `@unom/app-ui/combobox` — `<Combobox>`: one value from a list that is given (`options`) or
  asked for (`onSearch(query, signal)`, debounced; an answer that arrives late is dropped and
  the request it came from is aborted). The first options show before anyone types; `onCreate`
  adds a `Create "text"` row; loading, empty and error lines and a footer are slots. The input is
  the ARIA combobox and keeps focus; clear is a labelled button. Needs `@unom/ui` 0.12.
  `/multi-select` (`<MultiSelect>`: chips in the field, Backspace removes the last) and
  `/tag-input` (`<TagInput>`: free text becomes a chip on Enter or a comma, suggestions are
  optional, duplicates are refused quietly, `max` and `maxLength`) share its search contract.
- `@unom/app-ui/command` — `<CommandPalette>`: the console's palette over `cmdk`, with groups and
  items as data and an async `onSearch` group. `useCommandShortcut` binds Cmd+K or Ctrl+K and
  `useShortcutLabel` names it. Needs the optional peer `cmdk`.
- `@unom/app-ui/chart` — `<ChartFrame>` (title, description, fixed aspect, empty state, a
  visually hidden table of the same numbers) around one `recharts` chart, with `BarSeries`,
  `LineSeries`, `ChartXAxis`, `ChartYAxis`, `ChartGrid`, `ChartLegend` and `ChartTooltip` in
  the theme's colours. No animation under reduced motion. Needs the optional peer `recharts`.
- `@unom/app-ui/file-dropzone` — `<FileDropzone>`: `accept`, `maxSize`, `multiple`; a refused
  file reaches `onReject` with a reason code and the app words it. The picker is a real button.
  It uploads nothing: `onFiles` gets the files. `<AttachmentList>` lists what was added, with
  open, remove and uploading or failed rows.
- `@unom/app-ui/sortable-list` — `<SortableList>`: a pointer drag by the handle and a keyboard
  path (Space lifts, Up and Down move, Space drops, Escape puts back), each step said in a live
  region in the sentences the app passes.
- `@unom/app-ui/stepper`, `/timeline` — `<Stepper>` (steps as data, `aria-current="step"`,
  stacked on a phone) and `<Timeline>` (dated events with icon, title, body and actor; the
  time as `<time>` with its absolute value and a relative text).
- `@unom/app-ui/footer` — `<FooterView>`: the punktfunk footer (link sections,
  socials, tagline). Presentational; data fetching stays in each app's route
  loader. Pass `resolveHref` to rebase root-relative links onto another origin
  (the docs do this so footer links target the marketing site).
- `@unom/app-ui/plugin-shell` — `<PluginShell>`: the in-iframe app frame for
  plugin UIs — staggered pill tab strip, Section-wrapped content column,
  optional standalone header + toaster.
- `@unom/app-ui/settings` — `<SettingsGroup>` + `<SettingsRow>`: a titled house card of divided
  label/control rows with a footer slot. Label and hint sit left and the control, as wide as its
  content, at the row's end from `sm`; below `sm` it stacks. Theme tokens only.
- `@unom/app-ui/stat-card` — `<StatCard>`: one metric on the house card; numeric values roll
  through `AnimateNumber`, tones tint icon + value, `trend` and `footer` sit under it.
- `@unom/app-ui/confirm-dialog` — `<ConfirmDialog>`: the question, its
  consequence, Cancel and the action; an async `onConfirm` drives a pending
  state and the dialog closes on resolve, stays open on reject. Children render
  between the question and the buttons. `<DialogsProvider labels>` and
  `useDialogs()` give `confirm()` and `promptText()` as promises over it.
- `@unom/app-ui/path-list-editor` — `<PathListEditor<T>>`: generic editable
  path row list (lens-style `get`/`set`, per-row extras slot, animated
  add/remove).
- `@unom/app-ui/event-feed` — `<EventFeed>`: live mono log column with
  `HH:MM:SS` stamps and level dots; sticks to the bottom unless the user
  scrolled up.

```tsx
import { FooterView } from "@unom/app-ui/footer";

<FooterView
  sections={footer?.sections}
  tagline={footer?.tagline}
  socials={footer?.socials}
  socialsLabel={m.footer_socials()}
/>;
```

## Develop

```sh
bun install
bun run build      # tsdown → dist/ (esm + d.ts)
bun run typecheck
bun run check      # biome
bun run test       # bun test, files beside each block
bun run storybook  # dev catalog on port 6012 (@unom/ui uses 6011)
```

`dist/` is published (not committed). Releases go to git.unom.io's npm registry, which anyone
can read, under the `@unom` scope via `bun publish`, after a `chore(release)` commit that bumps
`version`.
