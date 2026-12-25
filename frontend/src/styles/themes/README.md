# Token Circles theme system

A theme is one CSS file that sets **every token** on `[data-theme='<id>']`. Components read tokens and
take the shared materials; none of them names a theme or a colour. [DESIGN.md](../../../../DESIGN.md)
says what the themes are for and the rules they keep.

| id       | name in Settings | scheme | place                                                         |
| -------- | ---------------- | ------ | ------------------------------------------------------------- |
| `dark`   | Dark             | dark   | deep navy under an eclipse at the top right (the standard)    |
| `dusk`   | Dusk             | dark   | indigo over the last light on a horizon                       |
| `patina` | Patina           | dark   | warm black under a raking light, copper with verdigris        |
| `light`  | Patina light     | light  | warm paper in daylight, dark ink on it; also bound to `:root` |

`src/core/themes.ts` is the registry. `data-scheme` (`dark` or `light`) stands beside `data-theme` for a
rule that means every dark theme.

## Which theme a page opens in

1. The one chosen in Settings, Appearance. It is kept in `finance-theme` on the device, which the
   first paint reads, and in the account's state under `look`, so it is in use on the next device
   from its next start (`src/core/themeChoice.ts`).
2. **Signed out is dark** (the brand's choice: keep it), unless this browser stored a theme.
3. Otherwise the device decides: `light` on a light one, `dark` on every other.

`themeFor` in `src/core/screenTheme.ts` is that rule. `public/theme-init.js` stamps its answer before
first paint, reading the screen App recorded last time (`finance-screen`, or with none yet whether a
`currentProfileId` is kept), and App applies it again once it knows who is signed in.
`themeFirstPaint.test.ts` holds the script to the rule and its literal colours to the stylesheets.

## The files

- `shared.css`: what is the same in every theme: the type families, the motion tokens, the radius, and
  the ink and navy of a badge's glass in the classic view (`--glass-*`), a picture that is the same in all four.
- `dark.css`, `dusk.css`, `patina.css`, `light.css`: the themes. All four set the same tokens
  (`themeTokens.test.ts`).
- `../materials.css`, `../controls.css`: card, dialog, scrim, the main action, delete, what is chosen, a
  switcher, a badge's seal, the browser's own controls. Written once, drawn from the tokens.
- `../lines.css`: the section line and what runs along it.
- `../ground.css`: the still picture of the place, until `components/Ground/` draws it.

A module takes a material with `composes: tc-card from global;` and keeps its own size, padding and
layout. The two weigh the same and the module loads later, so a background, an edge colour or a
shadow left in the module would win over the material: `materials.test.ts` lists the exceptions.

## What the tokens have to reach

| Tokens                                                             | Held to                                                                                   | Test                                       |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------ |
| text and status text on every ground                               | 4.5:1                                                                                     | `successTextContrast`, `brandTextContrast` |
| `--on-primary`, `--on-danger`, `--on-fill` on their fills          | 4.5:1 on every shade of the fill                                                          | `onPrimaryContrast`, `brandTextContrast`   |
| `--on-action` on `--action`, and `--action` on a card and a dialog | 7:1                                                                                       | `onPrimaryContrast`                        |
| `--night`, the track of a switch that is on                        | 4.5:1 off the card, by its edge or its track                                              | `onPrimaryContrast`                        |
| `--disc-l`, how light a stored colour is drawn                     | 3:1 off a card and a dialog, whatever colour was picked                                   | `categoryColour`                           |
| the text on what is chosen, on a card and in a dialog              | 4.5:1, and 1.3:1 off the surface                                                          | `onPrimaryContrast`                        |
| `--on-heat`                                                        | 4.5:1 on the heat map's third step                                                        | `onPrimaryContrast`                        |
| `--border-field`                                                   | 3:1 on every ground a field stands on                                                     | `fieldEdges`                               |
| `--surface-floating`, `--border-floating`                          | an edge of 3:1 in a dark theme, 2:1 in a light one; every text on it 4.5:1                | `floatingEdges`                            |
| `--dialog-face`, `--dialog-edge`, `--dialog-edge-lit`              | solid; the edge 3:1 on the dimmed page in a dark theme; the face 2:1 on it in a light one | `dialogEdges`                              |
| `--kept`, `--spent` and their `-text`                              | 3:1 as a mark, 4.5:1 as text                                                              | `moneyMarks`                               |
| `--chart-lifestyle-1` to `-4`                                      | 4.5:1 as text, none the same as `--primary`                                               | `chartLifestyleContrast`                   |
| `--seal-*`                                                         | the seal readable on its sheet                                                            | `sealContrast`                             |
| `--sidebar-*`                                                      | the rail is dark in every theme: labels 4.5:1, focus ring and accent 3:1, hairlines 2:1   | `redesignTokens`                           |
| the grounds brand marks stand on                                   | every registered brand 4.5:1; a changed ground also goes into `features/brandInk.ts`      | `brandMarks`                               |

`--raise` is the ink a step is taken of: what is chosen, a seal, a tile, an action not ready yet. The
text's own colour, but a warm brown in Patina light, where the text's step is a cold grey on paper.

Money colours (`--income --expense --transfer`) are never decoration. `--accent-warm` is the one warm
touch in a view. Animate transform, opacity and clip-path, never width; under
`prefers-reduced-motion: reduce` only opacity fades of `--motion-fast` or less are left.

## Pages without cards

Progress, Car costs and Gross to net are drawn straight on the ground, with hairlines and space
between their parts. On a phone their words stand `--page-gutter` from the screen's edge, title
included (20 px, 16 under 360 px wide): the page takes back the app's gutter with `margin-inline:
calc(-1 * var(--main-gutter))` and pads with this one.

## Adding a theme

1. Copy the nearest theme's file, change its id and its values, and import it in `../index.css`.
2. Add the id and its scheme to `src/core/themes.ts`, the id to `THEME_CHOICES` in
   `shared/accountStateKeys.ts`, and the name to `features/settings/appearance.messages.ts`.
3. Add its scheme and top colour to `public/theme-init.js`, and its place to `Ground/groundShader.ts` and
   `drawGround.ts`.
4. Run the tests above: they take the themes from the registry, so a new one is measured at once.
