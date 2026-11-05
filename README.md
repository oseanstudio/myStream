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

`CardHeader`, `CardTitle`, `CardDescription`, `CardContent` (`flush` for full bleed) and
`CardFooter` own a card's inset; put them in a card with `padding={false}`.

`@unom/app-ui` turns these on for the unom apps, and `@unom/style/static/theme.css` is the theme
they assume.

## Release

Bump `version` in `package.json` in a `chore(release)` commit, merge it, then
`bun run build && bun publish` (the `@unom` scope resolves to git.unom.io's npm registry).
