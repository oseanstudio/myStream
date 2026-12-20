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

## Subpath exports

- `@unom/app-ui/button`, `/card`, `/badge`, `/dialog` — `@unom/ui`'s primitives with the house
  look switched on: `Button` hovers `outline` and `ghost` with the primary wash; `Card` has the
  soft ring and no inset of its own (`CardHeader`, `CardContent` (`flush`), … own it); `Badge`
  defaults to `primary`; `DialogContent` is the surface in its portal and overlay, centred,
  its sections staggered in.
- `@unom/app-ui/stagger` — `Stagger`, `staggerProps(gap)`, `capped(gap)`, `ROW`, `FADE`,
  `ROW_EXIT`, `CARD_EXIT`, `ROW_GAP`, `STAGGER_GAP`: the house cadence for lists and groups,
  capped at ten siblings.
- `@unom/app-ui/query-state` — `<QueryState>`: spinner, failure with Retry, or the server's
  refusal, then `children`. The app passes its `labels` and a `refusal(error)` reader once, in a
  local binding. `retryable(error)` shows a refusal with Retry; `delayMs` holds the spinner back.
- `@unom/app-ui/app-shell` — `<AppShell>`: the sidebar (icon rail from `sm`, full from `lg`),
  the phone's bottom bar with a More list, a skip link and the content column. The app passes
  `nav` as data and `renderLink` for its router; it knows no router itself. `<AppFrame>` is the
  frame of an app without a sidebar. Sets `--app-bottom-inset` for sticky-bottom blocks.
- `@unom/app-ui/page-header` — `<PageHeader>`: the `h1`, its hint, actions, a back link, badges.
- `@unom/app-ui/data-table` — `<DataTable<Row>>`: a controlled table for server-driven lists:
  sortable headers, selection with Shift-click ranges and a bulk bar, rows as links, row tone,
  busy rows, a sticky header, a totals row. Columns marked `wide` fold under the first cell on a
  phone. `/table` holds the parts (`WIDE`, `RowDetails`, `MotionTableRow`), `/pagination` the
  `Pagination` and `LoadMore` that go under it, `/filter-bar` the search and filters above it.
- `@unom/app-ui/menu` — `Menu`, `MenuItem`, `MenuChoice`, `MenuCheck`, `RowMenu`: Radix's
  dropdown in the house tokens, painting above dialogs.
- `@unom/app-ui/field` — `<Field>` (label, hint, error, optional mark wired to one control by a
  render prop), `FieldRow`, `FormSection`.
- `@unom/app-ui/callout`, `/description-list`, `/copy`, `/problem` — a tinted notice, a `dl`
  grid, `CopyButton` and `CopyField`, and the card for a page that cannot show what was asked.
- `@unom/app-ui/segmented` — `<Segmented>`: one of up to four values, every option visible.
- `@unom/app-ui/footer` — `<FooterView>`: the punktfunk footer (link sections,
  socials, tagline). Presentational; data fetching stays in each app's route
  loader. Pass `resolveHref` to rebase root-relative links onto another origin
  (the docs do this so footer links target the marketing site).
- `@unom/app-ui/plugin-shell` — `<PluginShell>`: the in-iframe app frame for
  plugin UIs — staggered pill tab strip, Section-wrapped content column,
  optional standalone header + toaster.
- `@unom/app-ui/settings` — `<SettingsGroup>` + `<SettingsRow>`: a titled card
  of divided label/control rows with a footer slot.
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
bun run storybook  # dev catalog on port 6012 (@unom/ui uses 6011)
```

`dist/` is published (not committed). Releases go to the private Gitea npm
registry under the `@unom` scope via `bun publish`, after a `chore(release)`
commit that bumps `version`.
