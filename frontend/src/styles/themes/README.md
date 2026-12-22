# Token Circles theme system

Each theme is one CSS file that sets the **full token contract** on a
`[data-theme='<id>']` selector (the light theme also binds `:root` as the
no-JS fallback). Components never hardcode colors — they consume tokens only,
so adding a theme means adding one file here, importing it from
`../index.css`, and registering the id in `src/core/theme.ts` (`THEMES`).

## Themes

| id      | file             | ground                                                  |
| ------- | ---------------- | ------------------------------------------------------- |
| `dark`  | `orbit-dark.css` | "Orbital Observatory" deep night indigo (brand default) |
| `light` | `dawn-light.css` | "Dawn" paper-blue daylight                              |

`instrument-deck.css` is **not a theme** — it's a scoped variant
(`.instrument-deck` on a page container, dark theme only) that re-grounds
analytics/portfolio surfaces in graphite terminal colors.

`patina.css` is **not a theme** either: it's a palette one page can wear, in both
themes. The page's component calls `const palette = usePagePalette('progress')`
(`src/core/palette.ts`) and puts it on its root, `data-palette={palette}`.

- Its own names, by meaning, are there in both themes: `--pt-ground --pt-raised
--pt-float` (the page, a sheet, what floats over either), `--pt-line --pt-faint`
  (hairlines), `--pt-ink --pt-soft` (text), `--pt-spent --pt-spent-ink` (copper: a mark,
  and text), `--pt-kept --pt-kept-ink` (verdigris, the same way), `--pt-danger`, `--pt-edge
--pt-sheet-edge --pt-veil` (the edge of what floats, a sheet's edge, what lies behind a sheet).
- Under `[data-palette='patina']` the theme's tokens point at those, so a shared
  control needs nothing of its own.
- While the page is on screen the document, the status bar and the phone's top strip
  take its ground. The rail and the tours stay in the theme.
- On a phone the page's words stand `--pt-gutter` from the screen's edge, title included
  (20 px, 16 under 360 px wide): the page takes back the app's gutter with
  `margin-inline: calc(-1 * var(--main-gutter))` and pads with this one.
- The add button is the page's ink there, and its fan the page's surfaces:
  `OrbitAdd.module.css` points the rail's names it is drawn from (`--sidebar-*`) at the
  palette for itself alone. The add form it opens wears the palette as a dialog does.
- What opens in a `<Portal>` has left the page's root and has to carry the palette: a
  sheet or a dialog sets `data-palette={pagePalette()}`, a tip or a menu
  `data-palette={paletteOf(button)}`. `InfoTip`, `OverflowMenu`, `MultiSelectDropdown`,
  `ConfirmDialog` and the period picker do. So do the toasts, and the notices over the page:
  example data, view only.

`src/__tests__/patinaPalette.test.ts` measures it, and fails when a new theme colour is
not pointed at the palette.

**Signed out is dark.** The sign-in screens (sign-in, Confirm your email, the password-reset
link) stay dark whatever the system theme (the brand's choice: keep it), unless this browser
stored `finance-theme`; the app behind sign-in follows the system. One rule decides both,
`themeFor` in `src/core/screenTheme.ts`: `public/theme-init.js` stamps its answer before first
paint, reading the screen App recorded last time (`finance-screen`, or with none yet whether a
`currentProfileId` is kept), and App applies it again once
it knows who is signed in, so the screen does not change theme after it paints.
`src/__tests__/themeFirstPaint.test.ts` holds the script to the rule.

## Token contract

Grounds: `--bg --bg-secondary --surface --surface-hover --card-bg --stat-bg
--table-header-bg --table-hover --sidebar-bg --sidebar-active-bg` …
Ink: `--text --text-primary --text-secondary` … Action: `--primary
--primary-hover --primary-bg` … Semantic money (never decorative):
`--income --expense --transfer --text-positive --text-negative` …
Brand: `--accent-warm` (the one warm touch per view), `--font-display`
(headings), `--glow-primary` (button/focus glow). Type, shared and declared once
on `:root` in `dawn-light.css`: `--font-inter` (text, IBM Plex Sans),
`--font-display` (headings, titles, the wordmark and card totals, Jost 600 with
IBM Plex Sans behind it), `--font-display-word-spacing` (`0em`, since Jost's own
space is already wider than Plex's) and `--font-mono` (JetBrains Mono). The
token names stay stable (`src/__tests__/typeV2.test.ts`). Floating: `--surface-floating
--border-floating`, painted by every menu, dropdown, popover, tooltip and toast; a
theme sets them where it sets its grounds, with an edge of 2:1 against them in a
light theme and 3:1 in a dark one (`src/__tests__/floatingEdges.test.ts`). Text on a
floating surface reads 4.5:1 on it in every theme, so status text there takes the text
tokens, `--success-text --danger-text --warning-text`, which each theme sets beside its
status colours; the status colours themselves are for marks and edges.
Dialog: `--border-dialog`, the edge of every dialog, and `--border-dialog-sidebar`,
the edge of the two painted in the sidebar's navy (sign-in and Create Profile); a
theme sets them where it sets its grounds and the deck sets its own
`--border-dialog`. The edge measures at least 3:1 in a dark theme and 2:1 in a
light one against the page a dialog's backdrop dims, and at least 2:1 and 1.2:1
on the dialog's own surface (`src/__tests__/dialogEdges.test.ts`).
Sidebar: the navigation rail is navy in both themes. Beside `--sidebar-bg
--sidebar-active-bg --sidebar-text --sidebar-active-text`, each theme sets the
Orbit rail's tokens:
`--sidebar-raise` (pills, flyouts and the popover over the rail),
`--sidebar-edge` (their edge, 3:1 on a dark theme's page grounds and 2:1 on a
light one's, as every floating edge), `--sidebar-line --sidebar-line-strong`
(hairlines and token rings, 2:1 on the rail bare or on a disc),
`--sidebar-token` (a token's resting disc), `--sidebar-hover`, `--sidebar-mute`
(captions), `--sidebar-focus` (the 2 px focus ring) and `--sidebar-accent` (the
arc of a group's flyout, its nodes and the active token's ring, 3:1 on the rail
and on `--sidebar-raise`; the rail never strokes in `--primary`). The warm
accent appears on the rail only in the logo's satellite.
Motion, shared and declared once on `:root` in `dawn-light.css`: `--motion-fast`
(120ms, a reveal or a fade), `--motion-base` (200ms, a surface that opens),
`--motion-slow` (320ms, one thing travelling across the view),
`--ease-standard` (in and settle) and `--ease-exit` (away). Animate transform,
opacity and clip-path, never width. Under `prefers-reduced-motion: reduce` a
component drops its transitions to 0ms and keeps only opacity fades of
`--motion-fast` or less. Both sets are guarded by
`src/__tests__/redesignTokens.test.ts`.

The legacy component-specific tokens (`--loan-stat-bg`, `--amort-th-bg`, …)
remain part of the contract until their call sites are migrated to the
generic tokens.
