---
name: Token Circles
description: Your money, in clear orbit
---

# Design System: Token Circles

The visual rules for the app, the about site and anything filmed or drawn for them. Read
[PRODUCT.md](PRODUCT.md) first for who the product is for and how it speaks. Token-level rules
(the token contract, how to add a theme, the contrast each edge must meet) live in
[frontend/src/styles/themes/README.md](frontend/src/styles/themes/README.md); this file does not
repeat them.

Every rule below is marked one of two ways:

- **Today**: the code on `main` follows it. Legacy counts noted for context come from a census of
  `frontend/src` taken on 10 Dec 2026 (115 CSS files and the inline styles of 343 TSX files) before
  Waves 1 to 3 and removal of the redesign gate.
- **Target**: the code does not follow it yet. The remaining follow-up scope is named alongside
  each rule (for example, migrating PDF report TTF fonts, remaining legacy pages such as Housing
  and Tags, and film assets).

Never describe a Target rule as shipped.

## 1. Modes and dials

- The app is **Operate**: people complete tasks. Scanning, consistency and the expected control
  outrank expression. The brand lives in a few precise places: the light behind the page, the orbit
  lines on it and the dot that rides them (sections 4 and 5).
- The landing page, the about site and the films are **Persuade**.
- Dials on a 1 to 10 scale:

| Surface                | Variance | Motion | Density                         |
| ---------------------- | -------- | ------ | ------------------------------- |
| App                    | 5        | 4      | 6 (tables and lists stay dense) |
| Landing page and films | 6        | 6      | 3                               |

## 2. Typography

**Today (type v2).** Three families, declared once in `styles/themes/shared.css` `:root` and shared
by every theme:

| Role    | Family                         | Weights loaded | Why                                                                                                                               |
| ------- | ------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Text    | IBM Plex Sans (`--font-inter`) | 400, 500, 600  | `I`, `l` and `1` are three different shapes at 13 px; its figures are tabular by default; the firmest small text on a dark ground |
| Display | Jost (`--font-display`)        | 400, 500, 600  | its bowls are drawn on a circle, so the wordmark sits beside the ringed mark as a relative and the zeros of a total read as rings |
| Mono    | JetBrains Mono (`--font-mono`) | 400, 500       | code and figures that ask for it                                                                                                  |

The fonts are self-hosted through `@fontsource` packages (the app's CSP allows no font CDN). A face
for the app needs, in this order: tabular lining figures; clearly different `1 l I` and `0 O`; full
Latin Extended (č ć ž š đ); an OFL licence with an `@fontsource` package.

- Jost's three weights have one use each. 600 is a title and a figure. 500 is the one filled button and the
  word that is chosen. 400 is what a person picks or types large: the digits, the categories and the answers in
  Add transaction. A weight without a file is drawn in the next one, so a test finds it (`typeV2.test.ts`).
- Token names stay `--font-inter`, `--font-display`, `--font-display-word-spacing` (`0em`, since
  Jost's own space is already wider than Plex's) and `--font-mono`.
- The Latin subset file is imported after Latin Extended in `styles/index.css`, so a page without
  č ć ž š đ fetches one file per weight and Latin Extended loads only when a character needs it.
- A font file is fetched only when its family is used, and no font is in the service worker's
  precache.
- PDF reports (`core/reportFonts.ts` and `workers/chartWorker.ts`) still embed Inter and Fraunces as
  static TTF files so each generated PDF stays internally consistent. **Target:** migrate PDF report
  TTFs to IBM Plex Sans and Jost in a follow-up PR and audit column wrapping.
- The arrow `→` is in neither Latin subset, so a system face draws it where literal arrows remain.
  **Target:** replace remaining literal arrows with an icon from the app's set.
- Codes a person may retype (an IBAN, a reference number, card digits) use the mono face, whose zero
  is marked and whose `1`, `l` and `I` differ. The text face keeps a plain zero, since a marked one
  would hurt amounts.

**Ramp and numeric rules (Today on redesigned pages; Target on remaining legacy pages):**

- The ramp is 12, 14, 16, 20, 24, 32 and 40 px. Nothing smaller than 12 px.
- Weights 400, 500 and 600 only.
- Figures in columns set `font-variant-numeric: tabular-nums`: tables, lists, tooltips and chart
  labels. A lone total in the display face keeps that face's own figures.
- A title, a label, a button and a menu have one capital: "Add transaction", "Due date". Names keep
  their own ([docs/languages.md](docs/languages.md)).
- Headings are geometric sans (`Jost 600`), not serif; hierarchy comes from size, weight and space.
- Inputs stay at 16 px on touch screens, so focusing one never zooms the page (Today).

## 3. Colour

Four themes are first-class, each a place with one light. The values live in the theme files; see the
[themes README](frontend/src/styles/themes/README.md).

| Theme                           | Place                                       | Actions and links | Warm point |
| ------------------------------- | ------------------------------------------- | ----------------- | ---------- |
| **Dark** (`dark`), the standard | deep navy under an eclipse at the top right | azure             | amber      |
| **Dusk** (`dusk`)               | indigo over the last light on a horizon     | lilac             | peach      |
| **Patina** (`patina`)           | warm black under a raking light             | warm white        | copper     |
| **Patina light** (`light`)      | warm paper in daylight                      | dark ink          | copper     |

A device set to light gets Patina light, every other one Dark, until a theme is chosen in Settings,
Appearance. The choice follows the account. `data-theme` carries the theme and `data-scheme` whether
it is dark or light; a rule that means every dark theme reads the scheme.

**The Few Colours Rule.** The ground carries the colour and the character; what stands on it is plain.
A control is one flat fill: never a rim in a second colour, a gradient, a shine or a glow
(`materials.test.ts`). A screen holds the text's colour in its steps, one filled action, one warm
point, and its categories' colours where a chart needs them. A change to a theme counts the colours
of its screens before anyone is asked to look at it. Today.

**The One Action Rule.** A filled button is `--action`, one per group of buttons: the theme's lightest
tone with dark ink on it, and in Patina light its darkest with cream. Nothing else on a page is filled
with it but the add button and, in a dialog, what is chosen from a few. On a page what is chosen (a
segment, a pill, a filter) is raised by a step of the theme's ink (`--raise`). While it cannot be pressed
yet the action has no light either: the surface a step up, its words still at 4.5:1. `--primary` is the
colour of links, progress, ticks and focus rings: in both Patinas it is the ink itself, and copper is only
their light (`onPrimaryContrast.test.ts`). No control is copper, gold or any other metal. Delete
beside other buttons is words and an outline in red; once it is the question asked, it is one solid red,
the same in every theme. Today.

**The On-Fill Rule.** Text and icons on the action take `--on-action` (7:1), on a `--primary` fill
`--on-primary`, on a status fill `--on-fill`, on the solid red `--on-danger`: 4.5:1 on every shade of the
fill, the one under the pointer included (`onPrimaryContrast.test.ts`, `brandTextContrast.test.ts`).
Today.

**The logo is blue in every theme.** So are the report, the export and a badge shared as a picture:
what leaves the app wears the brand's own colours. Today.

**The Money Colour Rule.** Income green and expense red (`--income`, `--expense`,
`--text-positive`, `--text-negative`) colour figures, signs and their sparklines. They never fill a
card, a row or a badge. Target, phase two: the census finds 11 backgrounds filled with `--income`
or `--expense`, and the Over badge is an expense-red fill.

**Kept And Spent.** On the pages drawn without cards (Progress, Car costs, Gross to net) a colour says
what became of the money: `--kept` is kept or finished, `--spent` is spent or still being made, with
`--kept-text` and `--spent-text` for the same in words. Each theme has its own pair, the first cool and
the second warm: azure and amber in Dark, lilac and peach in Dusk, verdigris and copper in the
Patinas. Colour-blind eyes tell them apart (`moneyMarks.test.ts`). They stand in for income green and
expense red there, never beside them. The one exception is a chart drawn with strings (section 9), where
`--kept` is a solid string and `--expense` a dashed one: the line says it, and the colour only repeats it.

**The One Warm Touch Rule.** `--accent-warm` appears once per view and means time-sensitive: a bill
due, a budget about to run over. The logo's satellite is its one fixed place. Target, phase two:
today it has 48 declarations outside the themes, many decorative (orbital dividers, pills,
toggles, the branded scrollbar's gradient) and on the circle being worked on (`--circle-now`).

When several things in a view are time-sensitive, the soonest takes the accent and the rest say it
in words. A panel that opens over a page counts as its own view. A switch that is on has its satellite in
this colour, as the logo has: that is its picture, 3 px of it.

**Status badges are solid fills.** On Track, Over, Warning and the savings badges are a solid,
darker fill with text in `--on-fill`. Today.

**The sidebar is dark in every theme.** Today.

**Sign-in screens stay dark** whatever the system theme, unless the browser stored `finance-theme`.
Today (`themeFor` in `src/core/screenTheme.ts` and `public/theme-init.js`).

**No hard-coded colours.** Components consume tokens only. Target, phase two: the census finds 250
hard-coded colours (124 distinct) outside the theme files, and 231 more as `var()` fallbacks.

## 4. The orbit motif, with rules

The name is the brand: circles of money, people and time. A ring on screen means exactly one of
these:

| Meaning            | What it says                                                         |
| ------------------ | -------------------------------------------------------------------- |
| A cycle in time    | where you are in a month or a year                                   |
| Progress           | how far toward a target                                              |
| Membership         | who or what belongs together                                         |
| A place (the rail) | a token is a page, a group is an orbit, the moon marks where you are |

All four meanings are shipped today.

Rules:

- No decorative rings: none on a page, none as ornament. The one ring of light in a background is
  Dark's eclipse, which is that theme's light (section 5).
- No orbit as a loading ornament outside `LoadingOrbit` (`OrbitSpinner`, the boot screen): a small disc
  with the warm dot going round it, as in the logo.
- At most one moving orbit on screen at a time.
- Every orbit has a text equivalent for screen readers, or is `aria-hidden` beside text that says
  the same.
- A share is drawn as bars, not as a ring. On the public Where It Went card (`/where-it-went`), a share may be counted in 100 tokens.

The orbit components that exist today, and what each one means:

| Component                                                                                               | Meaning                       |
| ------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `PeriodOrbit` (the period picker: months on a ring around the year)                                     | A cycle in time               |
| `GuidedOrbit` (quick entry; its ring fills as you answer)                                               | Progress                      |
| `Dashboard/OrbitGauge` (a ring gauge with a goal tick)                                                  | Progress                      |
| `Dashboard` budget orbit (outer ring: the month, with today and the bills due; inner arc: spent budget) | A cycle in time, and progress |
| `guidance/CircleGlyph` (one of the seven circles, filling)                                              | Progress                      |
| `OrbitRail` tokens and moon                                                                             | A place                       |
| `RailHousehold` chip (primary profile disc with a satellite per other profile in view)                  | Membership                    |
| `Logo` (`LogoMark`: core, dashed ring, warm satellite)                                                  | The mark itself               |
| `LoadingOrbit` (a disc with one satellite)                                                              | Loading, the one exception    |

Remaining legacy decorative orbit components (Target: remove as Housing, Tags, and legacy pages
finish cleanup):

- `TokenOrbitLink`: a pill with three tokens orbiting its border. No meaning, and it moves.

## 5. Shape, space, depth

### Today: one light, and what stands in it

Each theme has **one light**, and what takes it takes it from the same side (`--light-angle`): the
ground behind the page, the edge of a card, the face of a dialog. A second glow, a shadow that falls the
other way or an edge lit all round breaks the picture. Buttons, choices and circles take none of it.

- **A card is lit like a dialog, one step under it.** Its face runs through three shades from the light's side on
  (`--card-shades`, at the same places as the dialog's), and its edge is bright where the light meets it and gone on
  the far side. On a dark theme a card that is only dark looks dull beside a sheet. `--card-bg` is the middle shade, for
  small parts on it. Inside a card `--bg` is the card's well, because the page's own ground would be a hole there. Text
  reads at 4.5:1 and a field's outline at 3:1 on every shade (`dialogEdges.test.ts`, `fieldEdges.test.ts`).
- **An outline has to earn its place.** Lines and wells cut a gradient up, and it's the gradient that makes a card look
  rich. Things that stand side by side in a card (circles, badges, figures) need no box each: only the current one
  gets a plate. A note that waits for something is a card whose title has the warm dot (`tc-note`).
- **The ground** is the place itself, drawn behind every page (`components/Ground/`). On the Dashboard
  it is composed on the month line. The stylesheet paints a still picture of the same place first,
  and the drawn one takes over once the first screen is there. **The place stands still:** the page
  scrolls over it, as a line sails over a horizon, and nothing is drawn for that. One that followed the
  page came a frame or two after it, in steps. It draws while the pointer moves or a dialog takes the
  light, and then stops. A browser without a graphics chip keeps the still picture.
- **Materials** are written once in `styles/materials.css` and `controls.css`: card, dialog, scrim, the
  main action, delete, what is chosen, a switcher's track and segments, a badge's seal, ticks. What runs
  along a section line is in `lines.css`. A module takes one with `composes: tc-card from global;` and
  paints no background, edge or shadow of its own over it (`materials.test.ts`).
- **A choice of a few** stands on one track (`tc-track`, `tc-segment`), and one plate slides under the word
  that is chosen. The track is 38 px tall on every screen: a finger's 44 px stand around the drawing, not
  in it. On a page the plate is a quiet step up, in a dialog it is the action's light.
- **Figures side by side are parted by light, not by rules.** In the strip at the head of a page each figure
  stands under a short line of its own: a bead of the section line's light with its tail (`tc-figure`). No
  upright hairline, and none between rows, so a strip reads the same however it wraps
  (`figureStrip.test.ts`).
- **No box has a stripe down one side.** A row that is chosen is a step of `--raise`, and a note that wants to be
  read has a small warm dot at its first line (`oneSet.test.ts`). A colour that is a chart's key keeps its bar.
- **An answer needs no box.** In Add transaction the digits, the categories, the summary's rows, the date and
  the note stand free, and every row of the summary is a press from being changed. The amount keeps one
  size through the three steps. Next and Add are one filled button at the right: at the last step it has
  grown to hold the amount ("Add €12.50"), its right edge where it was. Expense and Income share one track
  in two equal halves, centred under the ring. Saved, the ring closes round a tick, and then the sheet goes.
- **One dialog.** Whatever opens over a page has one corner (`--radius-dialog`), one title
  (`--dialog-title`), one bare cross at the right (`tc-close`), and one filled button. The other answer, Cancel or
  Back, is a word beside it (`tc-word`). On a phone it comes up from the foot of the screen and has its corners
  and its edge along the top only; a drawer at the right edge has its corners on the inner side. `oneSet.test.ts` finds a dialog that has its own.
- **A message** after a save is in the page's ink, with its action as an underlined word. Only a warning and an
  error have a colour. While a drawer is open it stands beside it, clear of its name and its cross, and under the
  title of a sheet that reaches up to it. News (a badge, a print, a new version) waits until the sheet is shut.
- **A chip is small** (`tc-pill`): what is picked from many or opens a budget is drawn 32 px tall on a touch
  screen, inside a box of a finger's 44 px whose rest is clear. A button that does something is 44 px drawn.
- **An icon needs no box** where it stands in a row of its own kind: search, filter, edit, a page's views. Its
  face comes with the pointer, or while what it opens is open.
- **What is done once in a while is in a menu in the corner** (`OverflowMenu`: three dots, a finger's 44 px). A
  row shows what is read and changed each time, and no text button stands in a line of its own under it. The
  menu of a row in a dialog opens in that dialog (`mount`). A sheet's own menu stands beside its cross
  (`SheetMenu`) and holds Delete, Duplicate, Pause and the like, so its foot has one filled button and at most
  one word beside it. Delete asks before it does anything (`showConfirm`), wherever it stands.
- **Facts are lines, not boxes** (`tc-facts`): the name at the left, the fact at the right, a hairline between
  two. A sheet has no box in it but its fields, and says no figure twice.
- **A name takes one line**, cut off at its end, and opening the row shows all of it. In the line under it the
  first part gives way; a day and a state stay whole.
- **Said once.** What every row of a list has in common stands over the list, and a row says what is its own.
- **Buttons side by side on a phone are an icon and one word each**, so that they share a row: Scan, Catalog.
- **One switch** for the whole app (`Toggle`, drawn by `SwitchFace`), in one size, made of the logo: it is built from the
  mark's own numbers (`MARK` in `Logo.tsx`), so a new logo changes it too. Off, an empty ring at the left;
  on, the ring has crossed, turned and opened, and has the mark's core and satellite in it. On shows without
  being read: only it is filled, with a bright edge on a dark card and a dark track on a light one
  (`onPrimaryContrast.test.ts`, `switchFromLogo.test.tsx`).
- **One box round a field.** A dialog paints its fields as wells. A field that already stands in a box, a
  pill of the quick entry bar or a search row, takes `tc-bare` and leaves the filling to that box.
- **A field for money shows its currency's sign**, and a balance that can be below zero has a button for it
  under the field (`BelowZero`): an iPhone's number keys have no minus.
- **Solid ground under whatever stays in place.** A dialog, the phone's top strip, a pinned heading,
  the rail's foot and a menu are opaque: words that scroll under them never show through. No glass and
  no blur. A heading held under the phone's strip has the strip's own ground, from edge to edge.
- **A tall dialog keeps its buttons in sight** at its foot from 769 px up. On a phone they come at the end
  of the sheet: with the keyboard open there is no room for both.
- **Enough pixels for a phone.** A picture has at least as many pixels as the screen shows of it, three
  to a CSS pixel on a phone. The ground comes to rest at the screen's full resolution.
- **Text is 4.5:1 or more** on every shade of what it stands on, the lit side of a gradient included.
  A word is not dimmed by opacity: a quieter one takes `--text-secondary` at full strength. A whole row
  that is dealt with (paused, ticked off, revoked) goes back by `--settled-opacity`, and its words still
  hold 4.5:1. There are two exceptions, both while the page scrolls over the ground. In Dusk the last
  light runs along the lowest 5% of the screen: a line in it reads at 2 to 4:1 until it moves up. In
  Dark, in the first days of a month, the moon's edge passes behind the Dashboard's month name and
  section names: 2:1 at worst, on a tenth of a word at a time.
- **A dialog's edge** reads 3:1 on the dimmed page in the dark themes, all the way round. In Patina
  light the dialog is the brightest thing on the page and stands off it at 2:1 (`dialogEdges.test.ts`).

**A form is questions on a line** (`components/lineForm/`; how to build one: rule 6 in
`.claude/skills/solid-forms/SKILL.md`). Each question is a circle on one orbit, and its answer stands beside it
in the page's own type, with no box round it and no label over it: the name of the question stands in the
answer's place until there is one, and then small at the end of the row. The line is lit as far as the answers
go, and a ring with its satellite marks the question one is at. The name of the thing and what it costs are
the two large ones. What a form can go without is a button under the line. A form for something new
begins at its first question, on a phone with the keyboard for it; an edit waits to be pressed. A sheet is as
high as its questions, and its choices open in it, under the question, never in a window over it. It stands on
the keyboard, and where that leaves hardly any room its cross, its title and its button share one row over the
question.

**Circles** are money, and plain. One is an outline of 1.5 px in the page's ink round an icon, and its area
is the amount; the one that is open, or under the pointer, is filled with that ink (`circleColours.test.ts`).
No filled disc with a rim round it: that is a coin. A line between two circles is an orbit, never a spoke.

**A group opens on its orbit.** On the wheel of bills every category is a circle on one orbit, and the one at
rest brings its own bills out onto a wider one: at the bottom on a phone, with each name under its circle, and
at the right on a wide card, with the names beside them. The wheel turns from anywhere on it, whichever way a
finger swipes, and beside it the page scrolls. As many circles as can be named stand there (three, four or
six), and past that the last one counts the rest. A long name goes on to a second line where nothing hangs under
it. An orbit leaves room for a name that stands on it (`orbitArcs`): a name has no ground of its own, which would
show on a lit card. For a reader whose device draws the text larger, from
115%, the wheel holds fewer bills and names only the open category. While colours are given out, the category that takes one stays filled, the others step back to
their outlines, and the bills keep still. Where each stands is worked out in px, so nothing is scaled
and nothing overlaps (`billWheel.ts`, `billWheel.test.ts`, `bill-wheel.spec.ts`).

**A colour is a person's.** Every category is drawn in one ink until somebody gives it a colour of its own.
Five go together, equally light and equally strong (`shared/categoryColors.ts`): Rose, Amber, Sage, Blue and
Violet. Then its circle is a disc in that colour, its icon and its dot take it, and the circles of its bills
have it for an edge. The app writes colours into new categories itself, and those count as none: the list of
them is in the same file, and a test reads every place that writes one (`categoryColour.test.ts`). A tag keeps
the colour it was made with. What is stored is drawn by its hue only: `categoryColour.ts` says how much colour
it carries, the theme how light it is (`--disc-l`), so whatever was picked, none shouts over the next.
In a row a colour is there once: the icon, on a plain tile, or a dot (`CategoryDot`). Today is a dot of the theme's
light on the month line, with a hair of the ground round it, so it reads where the line crosses the light. A
badge is a seal in the surface's own tone, lit on the side that faces the light, with its glyph in the
text's colour (`BadgeMark`): a drawing of what it stands for, never a number. Months and years grow as a
tree, entries go from a pencil to a bookcase, and the savers fill a jar with coins. Settings offers Classic
instead: the band's glass behind the same glyph, which is light on it in every theme (`core/badgeView.ts`).
One not earned yet is an empty ring in either. No rim and no metal on the seal. The roll on Gross to net
is the one drawing of coins: each edge is one euro of a hundred.

### Today: the numbers

- **Radius.** Three tokens: `--radius` (14 px), `--radius-dialog` (22 px), and `--radius-button`, fully
  round, for every button with words on it. The main action and a delete take it with their material, and the quiet button beside them
  names it (`materials.test.ts`).
- **Spacing.** Mostly on the 4 px grid. The most used are 8, 16, 12, 10 and 6 px.
- **Layering.** No z-index tokens: 23 distinct values, from 1 to 99999.
- **Breakpoints.** 21 distinct widths. The common ones are 768 px and 480 px.

### Target (phase two, page by page)

- Fully round (999 px) is for things that are tokens: navigation tokens, profile circles, filter
  chips, and for buttons with words on them. Cards 12 px, inputs 8 px.
- Spacing on a 4 px grid; section rhythm 24 and 32 px.
- Two elevation levels only: surface and raised. The lit edge does the rest.
- A named z-index scale replaces the literal values.

## 6. Icons

- **SVG only. No emoji anywhere**, including films and mockups. Today.
- **Today (Orbit rail icons):** the rail has its own set in one module
  (`components/OrbitRail/icons.ts`), on a 24 px grid with a 1.6 px stroke and round caps. Every
  page and group has its own glyph, and no two share one. A token's glyph is 20 px (22 px on the
  captioned rail); a glyph drawn smaller thickens its stroke, so every glyph in the rail renders
  between 1.33 and 1.47 px.
- Category icons come from `components/CategoryIcon.tsx`: a 24 px grid, 2 px stroke, round caps and
  joins.
- Badge glyphs come from `components/badgeGlyphs.ts`: a 48 unit box, round caps and joins, one per
  badge and no two the same. The smaller the badge, the larger the glyph in its seal and the heavier
  its line (`MARK_SIZE` in `core/achievements/badgeMarks.ts`). Each is centred by its measured ink
  (`GLYPH_OFFSET`, from `scripts/measure-badge-glyphs.mjs`), and `badgeGlyphs.test.ts` keeps every one
  inside its seal and its empty ring at every size.
- **Target:** unify stroke width across the rail and the category icons in one shared module.

## 7. Navigation

### Today: the Orbit rail

| Width            | Mode                                                                                 | Column |
| ---------------- | ------------------------------------------------------------------------------------ | ------ |
| 1440 px and up   | pinned open by default; the user can unpin                                           | 248 px |
| 1024 to 1439 px  | rail; a pill grows on hover or focus; groups open as orbit flyouts; the user can pin | 76 px  |
| 769 to 1023 px   | captioned rail: 44 px tokens with a 12 px caption, no hover, no pin                  | 96 px  |
| 768 px and below | drawer with 44 px rows                                                               | 304 px |

- **Touch:** nothing hovers on a touch screen (`(hover: none)`), so where the table says rail, a
  touch screen gets the captioned rail. From 1024 px it keeps the pin, and pinned it is the open
  layout; from 769 to 1023 px it has no pin. The layout follows the media query when it changes.

- **Everyday tokens:** Dashboard, Transactions, Categories, Accounts, Bills, Progress.
- **Groups**, one token each: Planning (Budgets, Savings goals, Loans, Retirement), Calculators
  (Gross to net, Compound interest, Emergency fund, Rent vs buy), Reports (Analytics, Portfolio,
  Tags), Tools (Housing, Counterparties, Import). No group is named after one of its pages. Page
  labels do not change.
- **Foot:** Settings, Tours, then the household chip (or Login when signed out).
- **The page on screen is lit:** its token's disc is filled with the accent (`--sidebar-accent`)
  and its glyph drawn in the rail's ground, and so is a group's token while the page is one of its
  own. With flyouts, an open group wears a 1.5 px accent ring; in the open layout it has none.
- **The moon:** a 6 px dot in starlight (`--sidebar-active-text`) on the active token's ring, with a
  2 px ring of the rail's ground that keeps it visible on the lit disc. In the open layout, while
  the page is in a folded group, it sits on that group's ring.
- **Satellites:** on the 76 px and captioned rails a group's token carries a 5 px dot on its ring
  for each of its pages, 18 degrees apart, so one group's dots read as a set: the gap to the next
  group's is at least 1.6 times the spacing inside a group, and every dot stays 2 px clear of the
  next one and of the focus ring. While a token's name pill is out its satellites fade with it, and
  so does the moon when it sits on one of them; they come back as the pill goes.
- **The open layout** sets every row, the chip and Tours included, 8 px in from each side of the
  column, starts every label on one line, a group's pages included, and draws no satellites: the
  rows name the pages, and the chip's label counts the profiles.
- **The pin** is remembered across reloads. The page never moves on hover: pills, flyouts and the
  popover lie over it.
- **The household chip** is the primary profile's token, the one new entries go to: a disc the size
  of a token with its two letters (the first letters of the first two words, or a single word's
  first two), drawn as a resting token and never lit. Each other profile in the household view is a
  satellite on its ring, placed as a group's are. The open rail's label reads the primary profile's
  name and the count, "Example Mid Income + 2": a long name ends in an ellipsis and the count always
  shows. On the 76 px rail the pill stops at 248 px, the open rail's width, and cuts the name the
  same way. A blank name reads "Unnamed profile", on the chip and in the popover, and the letters
  are never under 12 px. With profiles but none in view, the chip says "No profile selected". The
  captioned rail's caption is the name alone. Its accessible name says the count in words: "Example
  Mid Income and 2 more profiles". It opens a 292 px popover beside the rail, navy on the light
  theme as the rail is: switch the current profile, tick profiles into the household view, see where
  new entries go, create a profile, manage the account, log out. Escape closes it and returns focus
  to the chip.
- **When the rail's code does not load**, after the one automatic reload a new deploy gets, or when
  it has not come in 12 s, the column stays and offers a reload: on the open rail the line "The menu
  did not load." and a Reload row, on the narrow rails a Reload token with that line as its title.
  It is drawn by its own copies of the rail's measures, since the rail's rules come with the code
  that did not load. The page beside it keeps working. If the code comes after all, the rail takes
  the column, and focus on the column moves to the rail's first token. A request that stalled and
  then fails leaves the column as it is and reloads nothing by itself: the person may be typing in
  the page. Drawn again in the same page, as when a window narrows and widens, the column comes back
  at once, with no new request and no reload of its own. After a stall the rail still takes it when
  the code arrives; after a failure it stays until Reload is pressed. An error in the rail's code is
  not a failed load: it reaches the app's crash screen, where it can be reported.
- **Phone:** the drawer is the open layout at 304 px (plus the left safe area, capped so at least
  56 px of scrim stays tappable on narrow screens) with 44 px rows, groups that unfold in place
  without moving the row that was tapped, and no satellites; Settings, Tours and the household chip
  stay in its foot, and the chip's popover opens inside the drawer, over it. The drawer slides in
  from the left over a scrim (`--modal-overlay`) with the rail's motion; the rest of the page and
  toasts under the scrim are inert, the page does not scroll, the status-bar ground fades under the
  scrim, and focus moves to the first row. One Escape (after closing an open household popover), the
  scrim, the toggle and a link close it, and focus goes back to the toggle; a quick entry or dialog
  opening from the drawer closes it first too. Under reduced motion it does not slide. While the
  rail's code loads the drawer opens on its placeholder, and if the code fails, on the failed column
  with Reload.
- **Phone strip:** the toggle sits in a 44 px strip of its own across the top (plus the safe area),
  on the page's ground with a hairline under it, so page content never scrolls under it. The toggle
  is a 44 px square on the drawer's token line, drawn in the page's ink, and in the drawer's when
  the drawer opens under it. The page starts 12 px under the strip; whatever is scrolled into view
  stops under it, and the sticky period bar pins 8 px under it. Beside the toggle, on the line
  where the drawer's wordmark stands, the strip names the page once the page's own title has gone
  under it, and all the time on a page without one. The name fades at `--motion-fast`, and swaps
  with no fade under reduced motion.
- **Keyboard:** Tab moves through tokens. On a group with a flyout, Enter, Space or Right Arrow
  opens it and moves focus to its first page; Up and Down move inside; Escape or Left Arrow closes
  it. Focus goes back to the group's token whenever a flyout that holds it closes, the pointer's
  leaving included, and whenever the layout changes under a list that holds it (the window resized,
  or the rail pinned in another tab); in the open layout the token is the group's header. When the
  pointer opens another group's flyout, the token that gets focus back keeps its name pill shut
  while that flyout is open. Keyboard focus opens the pill and fades the satellites in a browser
  that has `:focus-visible` but not `:has()` too (Chrome 86 to 104, Firefox 85 to 120); only the
  pill kept shut beside a flyout and the moon's fade need `:has()`. In the
  open layout a group is a disclosure: Enter or Space folds or
  unfolds it and keeps focus on it, and Right Arrow moves in. Arrow keys inside the rail never step
  the period. Focus ring: 2 px `--sidebar-focus`, offset 2 px, on `:focus-visible` only.
- The logo is not a heading; the page title is the page's `h1`.

### Today: the add button

One button at the bottom right of every page, at the quick-add button's size and place (56 px, 22 px
from the edges; 52 px and 16 px at 620 px and below): a plain disc in the main action's light, with a
thin plus. No rim, no satellites. It takes
the place of every add button in the page headers. What sat beside an add moved next to what it
acts on: Auto-categorize to the three-dot menu at the end of the Transactions filters (on a phone,
beside the filters' button), Scan and Catalog to a row on the Subscriptions tab, Refresh prices
beside the Holdings heading.

- **Two kinds of page.** A page with adds of its own (Bills, Accounts, Categories, Savings goals,
  Loans, Housing, Portfolio, Retirement, Tags, Budgets) names the button "Add", and a press opens
  the menu: the page dims, the button's disc grows into a round menu centred on it, the plus turns into the
  close, and the choices come out to their places round it. It is one disc from start to finish: shut, it
  goes back into the button. Every other page names it "Add transaction", and a press opens the quick
  entry at once. The list lives in one place,
  `frontend/src/core/pageAdds.ts`.
- **"Add transaction" has one place:** the last choice, straight left of the button, on every page with a
  menu. The page's own adds stand above it. A choice is an icon with one short word under it, centred on each
  other, so no word can be read as its neighbour's.
- **Three choices at most:** a page offers two adds of its own, and "Add transaction".
- **Press, slide, let go:** held, the press opens the menu as it comes down, and letting go on a choice picks
  it. The one under the finger is filled. A tap and then a tap does the same.
- **The disc is as large as its choices need** and no larger (`menuRadius` in
  `frontend/src/components/OrbitAdd/orbitAddGeometry.ts`). On a 390 px phone part of the page stays in
  sight beside it.
- **Labels start with a verb** and name the thing: "Add bill", "Add subscription", "Add holding".
  Sentence case, no ellipsis.
- **Keys:** N does what a press does, T opens the quick entry from any page, and in the menu the
  arrows move, Enter picks and Escape closes. Settings, Appearance turns N, T and "?" off
  ("Single-key shortcuts"). The "Add transaction" row shows its T on mouse layouts.
- **One thing open at a time.** While the menu is open, Escape shuts it wherever focus is and puts
  focus back on the button, N shuts it, and T shuts it and opens the quick entry, as the "Add
  transaction" row does. A press on a toast's action does what it says and shuts the menu. The menu
  and a quick entry (or the command bar) are never open together.
- **The full form:** the quick entry's "Transfer or more fields" opens the Transactions form with
  what was entered so far. It is the way to a transfer, tags and exchange rates.
- **On a phone with a home indicator** the button stands above the indicator, as the quick-add
  button does, and the menu opens round it there: one value, `--fab-bottom` on the app shell, places
  both. Under a status bar the dimming reaches the top of the screen: the status bar's flat ground
  (`body::before`) fades out with the menu and back in as it shuts, so the page's own ground, the
  dark theme's glow included, runs on to the top edge, dimmed like the rest.
- **While it loads,** the quick-add button holds its place, and the add button arrives in the same
  box, with focus if the quick-add button had it. **If it never arrives,** the page reloads once on
  its own; after that the quick-add button stays, the page headers draw their own adds again, and
  the tours point at those. **A request still away after 12 s** gets the same, but it is not given
  up: the add button takes its place if it comes, with focus if one of the page's own adds had it
  (or a dialog one opened, once it shuts), and if it fails then, the page does not reload by
  itself.
- **Toasts** go to the top while the menu is open, where they go for a dialog (on a phone, across
  it): no toast covers a row.
- **A fingertip on a phone or a touch screen:** the Recurring list's add row and "Transfer or more
  fields" are 44 px tall there.

### The add button never sits on the page's data

- **From 769 px up, a lane:** a page's content ends 8 px left of the button and its halo at every
  width, 92 px from the screen's right edge. Row tools stay on the right.
- **At 768 px and below, no lane.** A row's tools start at its left: a Bills card's actions under
  the amount, a subscription's amount and tools under its name, the Recurring rows' tools after
  the date, Accounts' "View all" beside its heading and a card's edit and delete in a row under
  its name. A list that runs past the screen ends with room for its last row to scroll clear of
  the button, and a table that scrolls sideways ends with the same room after its last column.
- **Checked by a sweep:** every 2 px of scroll, the resting button with its halo against every
  control and every line of text. From 769 px: nothing under it at any position. Phones: every
  control keeps a fingertip's 44 px free of it at any position, and nothing is under it at the end
  of the scroll; text may pass under it in between.

### Rules for every width

- **The tour button is labelled "Tours"**, because it opens the tour menu. In it a press chooses a tour
  and the one filled button starts it; setup again and starting over are in its three dots.
- **Toasts from 769 px** stand at the bottom beside the quick add button, on its line, their right
  edge where the page's content ends (92 px in); in the top right corner while the add fan or a
  dialog is open. Below 1,100 px they stand over Transactions' Back to top while it shows.
- **Phone toasts** sit at the bottom, full width above the quick add button, at rest; across the
  top while quick add or a dialog is open, under the phone strip when there is one, and just under the
  title of a dialog that reaches up there; under an open
  drawer, so none lies over its rows or the toggle. A dialog opened from the drawer closes the
  drawer first, so focus returns to the toggle afterwards and no toast ever sits over a drawer row.

### Today: the Dashboard's header, focus, and global utilities

- **One row:** the page's `h1`, the period, the focus pills, then the header action buttons
  (search, notifications, the filter by a tag for a profile that has tags, views; plus a compact
  profile shortcut in the phone top strip so the profile switcher is one tap away when the rail
  drawer is closed). No app name (the rail carries the mark) and no duplicate desktop profile button
  (the household chip sits in the rail's foot).
  From 769 to 1199 px the pills take a second row. On a phone there are three rows: title and
  buttons, period, pills.
- **The period** is a stepper and a label. The label opens the period picker, which holds the quick
  periods.
- **Focus** is one of five presets: Overview, Spending, Subscriptions, Wealth, Progress. Each is an
  ordered layout with one hero and answers one question. The pills are filter chips, so they are
  fully round; the lit one is filled with `--primary` and its label takes `--on-primary`. The choice
  is kept on the device and in the link. Arrow keys move between pills and never step the period.
- **Icon buttons** are 36 px, 44 px to a fingertip, with no box at rest. They are not discs: a disc
  is a place or a person. Search and Activity are lifted into `GlobalHeaderActions` and
  `GlobalUtilityHost` so they work from every page. Each opens a panel of the dialogs' material,
  ending above the add button. Escape closes it and returns focus to its
  button.
- **Views** is the list of the page's cards, a switch each. "Reset to defaults" stands at its end only
  while something is changed, and "Refresh data" is in its three dots: the page reads again by itself
  after every change. What the page counts is not a view, so the filter by a tag has a button of its own
  beside it, lit while a tag is chosen.

### Today: the example month

"One month" is a screen of its own over the app (`features/firstMonth`): an example month to turn day by day,
a screen for each thing the app answers on the way, and at its end a month of one's own. The owner picked it
from two moving designs, because it shows the app itself and the Dashboard after it has the same ring.

- **The ring is the month,** in the shape of the Dashboard's Monthly budget: its days run round the orbit, and
  the band inside is what is left to spend. The band goes from `--ring-a` to `--ring-b` on `--ring-track`, as the
  app's other rings do. On the page's ground the track is 55% of itself with a little of `--orbit`, because there
  is no card under it. A car's share of the pay is `--expense`.
- **On paper the print is softer.** In Patina light the days gone are `--text-secondary`, so that the day it
  stands on is the one dark thing on the orbit. What a ring, a bar or the strip has left empty is `--orbit` at 36
  to 40%, and the dot has a plain disc round it: a glow of ink would be a smudge.
- **One turn, one stop.** However far a finger turns the ring, it goes to the next stop or the one before, and
  gives a little past it. A tap goes to the stop nearest to it, a swipe or an arrow key one step, the back
  gesture one step back. The ring is a slider for a screen reader, which hears the day and what is left. A
  keyboard's mark goes round the dot: round the whole ring it would run over the words beside it.
- **Warm is the next bill due,** and on the last day what was kept. That second one is an exception the owner
  picked: in a chart kept is `--kept`, and its strings are, apart from the month that has just ended.
- **Sizes off the ramp,** because the screen holds one sentence and one figure: the title is 28 to 35 px on a
  phone and up to 62 px on a wide screen, the figure in the ring 11% of the ring's width.
- **Paper in every theme:** the example mail, the receipt and Claude's answer are light with dark print, since
  they stand for things that come from outside the app.
- **The ring stands still and never lies under anything.** Every step has room for a title of two lines and for
  the tallest of the panels, so neither its place nor its size changes before the offer. Its dot, its arrows and
  its bills stay a finger's size however large it is. On a phone the screen has the theme's light without the
  edge the ground draws in that corner, which would stand behind "Not now".
- **In the person's own colours** (forced colours) what was drawn with a plain ground keeps an edge or takes the
  highlight: the bars, the car's strip and its slider, and the choice between Free and Basic.
- **It rocks twice and then rests.** The dot shows which way it goes, 1.3 s after the screen opens and once more.
  Under reduced motion nothing moves, and every step is simply there.
- **It opens by itself once:** on the first visit of a browser, before the Dashboard, and for nobody who has data,
  a profile or an account, or came for a page or a demo. From its first step Back leaves the page, as it would
  without the month.
- **Somebody with an account** has "Sign in" on the first step: text over the main button, beside it on a wide
  screen, in room that is free there, so nothing moves for it. The note over the example data has it too.
- **The way back in** is one pill in the Dashboard's flow, "Show me a month", while only the example data is
  there. Its cross hides it for good.
- **The note over the example data has the same door.** Until there is a profile of one's own, "Start with no
  account" is its main button and "Create account" the one beside it.

## 8. Motion

Motion explains something or it does not ship. CSS transitions or the Web Animations API only; no
animation library enters the app bundle. WebGL runs in two places, each in a lazy chunk of its own:
the ground behind the app (section 5) and the coins on `/where-it-went`, where Play runs once on the
page and only exported GIF/video files repeat.

### Tokens (Today)

One set for the whole app. What a thing does says which one it takes, never where it stands.

| Token             | Value                                                     | What takes it                                                                        |
| ----------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `--move-slide`    | 420 ms, `cubic-bezier(0.3, 0.9, 0.3, 1)`                  | the choice moves to what was tapped: a switcher's plate, a switch, a dialog step     |
| `--move-open`     | 590 ms, a spring (stiffness 190, damping 22)              | something comes out of its place: the add menu, a group's bills, a button that grows |
| `--move-turn`     | 730 ms, a heavier spring (120, 19), which doesn't go past | something goes round: the wheel of bills, the ring that closes on "saved"            |
| `--move-after`    | 40 ms                                                     | between one circle and the next, where several come out                              |
| `--motion-fast`   | 120 ms                                                    | hover feedback, opacity changes                                                      |
| `--motion-base`   | 200 ms                                                    | popovers, flyouts, a figure under a moving ring                                      |
| `--motion-slow`   | 320 ms                                                    | the moon moving between tokens                                                       |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)`                              | entering and moving, with a `--motion-*` duration                                    |
| `--ease-exit`     | `cubic-bezier(0.3, 0, 1, 1)`                              | leaving                                                                              |
| `--ease-travel`   | `cubic-bezier(0.55, 0, 0.25, 1)`                          | crossing the screen, watched on the way                                              |

A `--move-*` holds the duration and the curve together, since a spring's length belongs to its curve:
`transition: transform var(--move-turn)`. What code animates takes the same three from `MOVE` in
`src/core/motion.ts`, and `oneSet.test.ts` holds the two together and finds a curve written anywhere else.
Declared once on `:root` in `shared.css` and guarded by `src/__tests__/redesignTokens.test.ts`.

### Lines and corners (Today)

| Token             | Value   | What is drawn with it                                                         |
| ----------------- | ------- | ----------------------------------------------------------------------------- |
| `--line-orbit`    | 1.25 px | an orbit, a ring, the edge of a switch and of a track: what something runs on |
| `--line-circle`   | 1.5 px  | the edge of a circle that is money, and of a category's mark                  |
| `--line-mark`     | 1.75 px | a mark or an icon the app draws itself                                        |
| `--radius-button` | 999 px  | every button with words on it, and every choice of a few                      |
| `--radius`        | 14 px   | a card, a menu that is not round                                              |
| `--radius-dialog` | 22 px   | a dialog, and the top of one that comes up on a phone                         |

An orbit that circles stand on is `--orbit`: a step of the theme between a hairline and its quiet words, 2.5:1
or more on a card, so it is seen and stays behind them (`circleColours.test.ts`).

### Rules

- Animate `transform`, `opacity` and `clip-path` only, and `stroke-dashoffset` to draw one line or
  one arc. Never `width`, `height` or layout: the two exceptions are a switcher's plate, which takes its
  place and width from the word it goes to, and the main button of Add transaction, which grows to the left
  over clear space. Neither moves anything round it. A colour or a shadow may ease at `--motion-fast` as
  hover feedback: that is a state, not a movement.
- One moving thing at a time. The Dashboard's entrance counts as one: the cards rise 12 px to their
  places, nearest the top first, as the light comes up and the month line runs to today, all inside
  a second and a half. Its words can be read from the first frame.
- **One thing repeats:** about every 20 s, one section line in view sends its spark again. Never two at
  once, never on a page nobody looks at, never under reduced motion. Nothing else loops at rest.
- With `prefers-reduced-motion: reduce`, every duration is 0 except opacity fades of up to 120 ms.
  Today across the rail, add menu, and all 14 redesigned pages; Target on remaining legacy pages.

### What moves, and why (Today)

| Element            | Motion                                                                                                                                                                    | Why                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Rail token         | after a 120 ms dwell a pill is revealed by `clip-path` in 200 ms                                                                                                          | shows what the token is before you commit              |
| Satellites         | fade out with their token's pill, at its pace, and back as it goes                                                                                                        | no dot sits on the pill                                |
| Orbit flyout       | opens from its token by `clip-path: circle()`, 280 ms; closes after a 250 ms grace                                                                                        | the group reads as one set                             |
| The moon           | travels to the new page's token in one 320 ms move                                                                                                                        | tells you where you went                               |
| Lit token          | `clip-path: circle()` from the moon's side: out in 120 ms, while in takes 320 ms                                                                                          | never fades or blinks, never all dark                  |
| Pin and unpin      | labels fade; the column changes width in one step                                                                                                                         | no per-frame layout                                    |
| The page           | opens through `clip-path: circle()` from the destination's token, 320 ms, on the moon's clock; a 1.5 px accent line rides the edge and fades in the last 120 ms           | tells you where you went, and from where               |
| Switcher plate     | slides from the word chosen before to the one chosen now, `--move-slide`; on the Dashboard the layout below swaps with a 120 ms fade                                      | one control, whatever it switches                      |
| Summary mark       | travels to the chosen row in 200 ms; the hero's plot, title and sentence cross-fade in 120 ms                                                                             | shows which figure the chart draws                     |
| A chart            | draws once when it is first seen: the light goes along the line in 900 ms and each string rises as it passes, `--move-open`; the hero's only on its first data in a visit | shows the direction of time                            |
| A chart's strings  | the point that is taken has its strings plucked once, 730 ms, one after the other; the marks travel to it by `--move-slide`                                               | shows which point the figures are for                  |
| A form's sheet     | grows and shrinks with the choices that open in it, `--move-slide`: on a phone its top moves and the buttons stay, on a PC its foot; the questions below go the same way  | the choices belong to the question above them          |
| The ring in a form | goes along the line to the question one is at, `--move-slide`                                                                                                             | shows which question the choices are for               |
| Month line         | draws once as its dot goes along it to today, 620 ms                                                                                                                      | shows how far into the month you are                   |
| Section line       | draws once when it first comes into view, and a spark runs along it to its dot, 900 ms                                                                                    | says where a section starts                            |
| Add menu           | the button's disc grows into the menu and the choices come out to their places, `--move-open`; shut, it goes back into the button                                         | the menu is the button, opened                         |
| A tapped digit     | its ring leaves the key and settles into the progress ring, 420 ms; none from the keyboard                                                                                | every digit counts toward the amount                   |
| A switch           | the ring crosses to the other side, turns and opens round its satellite, `--move-slide`                                                                                   | shows which way it stands now                          |
| The wheel of bills | follows the finger; let go or tapped, the category comes round to where the wheel opens, `--move-turn`, and its bills come out of it one after the other, `--move-open`   | the bills belong to that circle                        |
| Add transaction    | the next step slides in from the side it comes from, 16 px, `--move-slide`, and the main button grows round "Add" and the amount, `--move-open`                           | shows which way you went, and what the press will do   |
| Saved              | in Add transaction the progress ring closes round a tick, `--move-turn`, and the sheet goes; elsewhere a ring as wide as the message does                                 | the thing is in, and where it went is said beside it   |
| The ground         | its light comes up once, 1.4 s; then it follows the mouse a little                                                                                                        | the page stands in a place                             |
| A dialog           | grows from the tap that opened it, and the light narrows toward it; from the keyboard it is there at once                                                                 | shows what opened it                                   |
| Toasts             | sent to the top by a dialog, or back, they fade in at their new place                                                                                                     | they do not jump                                       |
| Theme change       | opens over the page as a circle from the picture that was tapped, 620 ms                                                                                                  | shows what changed, and from where                     |
| Loading mark       | the dot goes round its disc until the page is there; it stands still under reduced motion                                                                                 | the app is still working                               |
| A figure           | cross-fades in place in 120 ms when its value changes; an unchanged figure does not move                                                                                  | shows which numbers changed                            |
| Header panel       | opens from its button by `clip-path: circle()`, 200 ms; closes by a 120 ms fade                                                                                           | the panel belongs to that button                       |
| Earned badge       | lit once by the token's circle wipe, 320 ms, the first time it is on screen                                                                                               | shows which badge is new                               |
| Strip of figures   | the lines draw once from their beads, one after the other, `--move-slide`; a figure that opens something sends its bead along its line                                    | says where each figure starts, and which can be opened |
| A calendar day     | under a mouse, from the keyboard or as it is opened, a light goes once round its edge, 900 ms, and its icons come forward one after the other, `--move-open`              | the day can be opened, and these are its bills         |
| Page not found     | the satellite leaves the zero once, `--move-turn`                                                                                                                         | the page went off its orbit                            |

Phase two adds: a comparison's figures cross-fade when a template changes (shows which numbers
changed).

**The page change (Today).** One move: the moon leaves, the token lights and the page
opens on the same frame, for `--motion-slow`, with `--ease-standard`. Nothing else moves until it
ends. It uses the View Transitions API, with the rail, the add button, the phone strip, its menu button
and toasts lifted out of the snapshot; a browser without the API swaps the page at once. The old page stays up
to 100 ms for the new page's code and first figures. On a phone, a page chosen in the drawer is
swapped under the scrim, and the drawer's slide is the move. Two page changes in a row under 45
frames a second turn the wipe off for the session. Under reduced motion the page swaps at once.

**Loading (Today).** A card is drawn at its size before its figures come: its frame,
title and sentence are real, and blocks stand where figures and plots will be. Nothing moves when
they land: the blocks give way in a 120 ms fade, all that arrived together at once. After 400 ms of
waiting the blocks pulse in opacity on one clock, the one loop besides the loading mark; under reduced
motion they do not. After 12 s the pulse stops, and the card says so and offers Retry.

**A figure that changes (Today).** When the period or the data changes, a figure whose
value changed cross-fades in place. It never counts, rolls or slides. If the new value is not there
after 100 ms, a block takes its place: an old figure never stands under a new period's name. The same period
read again, after an entry was added, keeps its figures up until the new ones are in.

### Never

Numbers counting up (they delay reading the figure), content that moves with the scroll at another
speed or waits for it to appear, bouncing easings, looping decoration other than the one spark above.

## 9. Data visualisation

Today across the Dashboard and the 14 redesigned pages (Target on remaining legacy pages):

- Direct labels instead of legends wherever there is room.
- A comparison uses two series only: scenario A in the accent, B in strong neutral ink.
- Money colours only for money in and out.
- **Lines and bars are drawn with strings (Today).** A line is the page's ink, 2 px, and thin upright strings
  stand under it, 5.4 px apart and 4.4 on a phone (`components/charts/stringLayout.ts`, `ChartStrings`):
  - Income over expenses: a string is as long as the larger of the two. Its lit part, `--kept`, is what was
    left; a dashed one in `--expense` is what was missing. Growth over what was paid in is the same drawing.
  - One line: they hang from it and fade before the axis, so nothing looks filled down to an axis that doesn't
    start at zero. Where the axis crosses zero they stop there, and below it they hang from zero, dashed in ink.
  - Two lines that compete: they are the lead, lit for the first and dashed for the second.
  - A bar is a bundle of three or more, fewer where it is thin, under a line at its amount.
  - One point is in hand. The others stand at 74% and still read at 3:1 or more.
- **The income and expenses chart says its figures above it (Today).** `IncomeExpenseChart`: the month in hand,
  its Income, Expenses and Kept, each with the mark that is its part of the drawing. So it has no legend, no end
  labels and no tooltip over the lines. It is one stop for the keyboard, and the arrow keys take a month.
- Axes use the same amount and date formats as the rest of the app; tabular figures in tooltips
  and labels.
- Every chart has one sentence above it that says what it shows.
- Charts are set in the app's text face (IBM Plex Sans). The
  charts inside PDF reports follow the report's own fonts (section 2).
- **The Summary drives the hero (Today).** The Summary card lists Net worth, Income,
  Expenses and Kept. The chosen row drives the chart beside it: the chart draws that figure by
  month over the 12 months ending with the period, and its sentence names the figure, the change
  and the period. One row is always chosen; Kept is chosen first.
- A line chart labels its scale: at least the lowest and the highest gridline, in the app's amount
  format. Points are joined by straight segments.
- A ranked list of bars uses one hue, the accent. A category is named by its label and icon.
- Redesigned pages (Dashboard, Accounts, Budgets, Categories, Bills, Portfolio, Goals, Retirement,
  Analytics, Counterparties, and the three Calculators) draw their charts in flat SVG from the
  theme's tokens, with tooltips in HTML. Chart.js draws only what goes into a PDF report.
- **No label covers another (Today).** Labels on a chart are placed by
  `frontend/src/components/charts/labelLayout.ts`, most important first: on Retirement the end
  value, then the lifestyle targets, then the crossing tags, then +3% and -3%. Each label tries a
  short list of places and may slide; it must stay clear of every placed label and every marker
  dot, and a place clear of the lines is preferred. A label moved away from its point gets a thin
  leader back to it. A label with no room at all goes to a legend under the plot, never silently
  away. The Dashboard's bills line follows the same rule with its own layout
  (`subscriptionLineLayout.ts`): a callout stays within 24 px of its node, on its own side, then
  the other, then a second row.
- **The bills line uses its width, then scrolls (Today).** On the Dashboard's Subscriptions focus,
  charges share a node only when they fall on the same day. That node is a stack of up to three
  overlapping brand circles, with "+N" as a circle of its own for the rest, captioned like a single
  charge: its day, then the count and total ("3 · €243.85"). Its accessible name gives the date,
  the count, the total and every name, and a tap opens the day's list, which its Close button
  shuts. A node with a single bill opens that bill's editor in one tap; where the editor can't open
  it (View only, a recurring rule), the node opens the day's list instead. Neighbouring nodes keep at least 52 px between centres. When the card is too narrow for
  that, the line never squeezes: it takes the width it needs plus a quarter and scrolls sideways,
  opening on today. Touch scrolls natively, a mouse drags (a press that moves 6 px or more is a
  drag and opens nothing), the trackpad, shift-wheel and the arrow keys scroll it, and the edge
  that hides more of the line fades out. A month that fits never scrolls.
- **A chart fills its card (Today).** `frontend/src/components/charts/chartBox.ts` measures the
  chart's box and draws 1 SVG unit per CSS px at the height the card gives it, within limits: 39 to
  95% of the width, 220 to 560 px, on wider cards; 85 to 105%, 220 to 420 px, below 460 px. Text on
  a chart is never under 12 px as drawn: a drawing that scales down sets its small text larger in
  units to match.
- **Lifestyle colours (Today).** `--chart-lifestyle-1` to `--chart-lifestyle-4`, in every theme,
  colour the Retirement lifestyles in order and repeat from the first after four. Each reads at
  least 4.5:1 as text on the card and on `--bg-secondary`, and none is `--primary`, which stays the
  projection's line. A test holds the floor.
- **Retirement's lifestyle labels (Today).** Each lifestyle draws its target as a dashed line in
  its colour, named on the line with its target ("Cosy · €450k"). Where the projection reaches it,
  a dot on the line, a drop line and a tag edged in its colour: "Age 60 · Cosy" on wider charts,
  "Age 60" on a phone. Tags stack rather than overlap. The lifestyle rows carry a swatch in the same
  colour, and the sentence above the chart says when each target is reached, or which stay out of
  reach through the end year. Simple mode charts the first two lifestyles; Advanced charts all of
  them.

## 10. States

Every new or redesigned surface ships with all of these, and the phase two audit checks every page
against the list:

- **Empty:** says what goes here and how to add the first one.
- **Loading:** skeletons for content (shimmer blocks painted from `--skeleton-base` and
  `--skeleton-shine`); the loading mark only for whole screens. The
  boot screen takes a label, which is where a message such as "close your other tabs" belongs.
- **Error:** what happened and what to do next, in plain words.
- **Offline:** says which actions wait for a connection; local-first mode needs none.
- **Save failed:** the entry is kept, the reason is shown, and retrying is one action.
- **200 % zoom:** nothing clips or overlaps; the rail is checked at 200 %.
- **Reduced motion:** see Motion.
- **Forced colours:** focus, selection and state stay visible. Today 2 stylesheets have a
  `forced-colors` block.

## 11. Beyond the app

Anything drawn for the about site keeps the
orbit rules: a ring means a cycle, progress, membership or a place, never decoration, and at most
one thing moves.

## 12. What not to do

None of these appear in the app, on the about site or in a film:

- Gradient hero backgrounds, mesh gradients, glow blobs, glassmorphism. A theme's ground is one place
  under one light, not a blend of colours.
- Three feature cards with an icon in a circle; bento grids as decoration.
- Orbits or rings as background decoration; planets, stars, sparkles, rockets. The eclipse, Dusk's
  horizon and the spark on a section line are the exceptions, and there are no others.
- Emoji; "AI sparkle" icons.
- Invented testimonials, user counts or savings claims; placeholder people ("John Doe") or
  companies ("Acme").
- Money colours on surfaces; more than one accent; more than one moving thing.
- Width or height animations; numbers that count up; bouncing easings.
- Copy that breaks the voice in PRODUCT.md: em dashes, "calm", "seamless", "effortless",
  "unlock", "journey" and the rest of that list.

## 13. Decisions

| Date       | Decision                                                                                                             | Reason                                                                                                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-10-30 | Text on a primary fill takes `--on-primary` in every theme                                                           | White on the dark theme's azure measured 2.69:1, under 4.5:1                                                                                                                                     |
| 2026-11-04 | Status badges stay solid, with darker fills and `--on-fill` text                                                     | The darker fills let the text pass AA                                                                                                                                                            |
| 2026-11-04 | Sign-in screens stay dark whatever the system theme                                                                  | Chosen over following the system theme before sign-in                                                                                                                                            |
| 2026-11-04 | The button that opens the tour menu is labelled "Tours"                                                              | The label names what it opens                                                                                                                                                                    |
| 2026-11-04 | Phone toasts at the bottom at rest, at the top while quick add or a dialog is open                                   | At the top they covered header controls on 14 of 18 pages; at the bottom alone they covered the quick add keypad                                                                                 |
| 2026-11-19 | The sidebar becomes the Orbit rail                                                                                   | From 769 to 1439 px the page gains 152 to 164 px over the 240 px sidebar, and pages and groups take the brand's tokens and orbits                                                                |
| 2026-12-10 | Phase one is the rail, type v2 and this document, behind one gate on the dev build                                   | One switch to compare old and new; the loan comparison follows in phase two                                                                                                                      |
| 2026-12-10 | The rail is pinned open from 1440 px and a rail from 1024 to 1439 px; the user can pin; phones keep a drawer         | At 1440 px the 248 px open rail still leaves the page 1192 px; below that a 76 px rail gives the page the width; a phone needs all of its width                                                  |
| 2026-12-10 | From 769 to 1023 px the rail is 88 px wide with captions                                                             | Touch has no hover, so the tablet rail carries its labels                                                                                                                                        |
| 2026-12-10 | Group names "Reports" and "Tools"                                                                                    | No group is named after one of its pages                                                                                                                                                         |
| 2026-12-10 | The moon is starlight, not azure                                                                                     | It stays visible beside an azure active token                                                                                                                                                    |
| 2026-12-10 | The phone's drawer toggle gets a 44 px top strip                                                                     | The floating toggle covered page content as it scrolled                                                                                                                                          |
| 2026-12-10 | The page on screen is lit with the accent, revealed by a circle wipe                                                 | A ringed disc read 1.2:1 beside the rest; mid-move a cross-fade leaves 99% of changing pixels between states, a wipe 1%                                                                          |
| 2026-12-10 | Type v2: IBM Plex Sans for text, Jost for display, JetBrains Mono kept                                               | Plex's `I` reads as different from `l` at 13 px and its figures are tabular by default; Jost's circles echo the mark                                                                             |
| 2026-12-10 | The household chip shows two letters a profile; one profile alone is a disc the size of a token                      | Profiles that share a first letter read apart; one profile reads as one more token in the foot                                                                                                   |
| 2026-12-10 | The household panel stays navy on the light theme                                                                    | It opens from the rail as part of it, and the rail is navy in both themes                                                                                                                        |
| 2026-12-11 | With several profiles in view, the chip is the primary profile's token with a satellite per other one                | Linked circles hid the middle profile's letters, and their label ran off the label column and named another profile first                                                                        |
| 2026-12-11 | Satellites 20 degrees apart                                                                                          | At 30 degrees Planning's last dot sat closer to Calculators' first than to its own neighbour                                                                                                     |
| 2026-12-11 | The page coming in starts lighting as the page going out empties                                                     | When it waited for the old light to go out, both discs were dark for a moment on every move                                                                                                      |
| 2026-12-11 | Only rail code that did not arrive gets the failed column; other errors in the rail reach the crash screen           | A bug in the rail stays visible and can be reported; the column and its reload are for code that did not arrive                                                                                  |
| 2026-12-11 | Rail code that has not come in 12 s gets the failed column                                                           | A stalled request left a column with no navigation and no control for as long as the browser waited                                                                                              |
| 2026-12-11 | Rail code that stalled takes the column when it comes, also after the rail is drawn again                            | A stall is not a failure: the same request is still on its way, and the column only stands in for it                                                                                             |
| 2026-12-11 | A rail request that stalls and then fails reloads nothing by itself                                                  | The column already offers Reload, and a reload of its own could take what the person is typing in the page                                                                                       |
| 2026-12-11 | With profiles but none in view, the chip says "No profile selected"                                                  | "Not Logged In" is wrong for someone who keeps their data in the browser and is logged in to nothing                                                                                             |
| 2026-12-13 | The Dashboard's header is one row: title, period, focus, then search, notifications and views                        | The rail shows the mark and the household chip the profile; two rows of controls stood above the first figure                                                                                    |
| 2026-12-13 | Five focus presets: Overview, Spending, Subscriptions, Wealth, Progress                                              | One page answered every question at once, and its first figure came 45% down the first screen                                                                                                    |
| 2026-12-13 | The Summary card takes the place of the four metric cards, and its chosen row drives the hero chart                  | The four sparklines had no scale: a 2% move and a 50% drop looked the same                                                                                                                       |
| 2026-12-13 | Kept is the row chosen first                                                                                         | Net worth does not follow the period, so the hero would not answer to the period control                                                                                                         |
| 2026-12-13 | A page change is one circle wipe from the destination's token, on the moon's clock                                   | It tells where you went with the rail's own move; a dissolve into tokens needs an animated mask and adds a stage to every navigation                                                             |
| 2026-12-13 | The old page waits up to 100 ms for the new page's figures                                                           | Figures that come in 50 ms never show a loading state                                                                                                                                            |
| 2026-12-13 | A changed figure cross-fades in place; digits never roll                                                             | Rolling digits delay reading the figure, as counting up does                                                                                                                                     |
| 2026-12-13 | `stroke-dashoffset` may draw one line or arc                                                                         | Section 8 promised that a balance chart's line draws once, and the three allowed properties cannot draw a stroke                                                                                 |
| 2026-12-13 | The Dashboard's charts are SVG; Chart.js stays elsewhere for now                                                     | Chart.js animates with its own engine, plays under reduced motion, and cannot follow forced colours or the keyboard                                                                              |
| 2026-12-13 | A share is drawn as bars; the category orbits leave the Dashboard                                                    | A ring means a cycle, progress, membership or a place                                                                                                                                            |
| 2026-12-13 | Ranked bars use one hue                                                                                              | Five category hues read as income, expense and the warm accent                                                                                                                                   |
| 2026-12-13 | The Sankey leaves the Dashboard and the budget radar is hidden                                                       | With two categories the Sankey spent two thirds of a row on three numbers; the radar's sweep loops                                                                                               |
| 2026-12-13 | Levels and points stay in mockups                                                                                    | A level drawn for a real profile is a figure the app did not work out                                                                                                                            |
| 2026-12-15 | Redesign gate removed; Orbit rail, OrbitAdd, type v2, and all 14 redesigned pages ship by default                    | Every build (dev, preview, production) runs one navigation, one type stack, and one page set; legacy page files queued for follow-up removal                                                     |
| 2026-12-17 | Four lifestyle colour tokens, repeating after four                                                                   | The old planner coloured each lifestyle; new tokens keep 4.5:1 as text on both surfaces in both themes                                                                                           |
| 2026-12-17 | Simple mode charts the first two lifestyles                                                                          | Simple mode shows two lifestyles in its pair; Advanced, where more are entered, charts all                                                                                                       |
| 2026-12-17 | A chart label with no room goes to a legend under the plot                                                           | Dropping it would hide a target or a value without saying so                                                                                                                                     |
| 2026-12-17 | A bills-line callout with no room is cut narrower, then left off                                                     | Its node still names the charge in its label and its list; when the pills do not fit either, they drop their totals                                                                              |
| 2026-12-17 | Chart text that scales down is set larger in units                                                                   | A drawing shown narrower than its viewBox drew 12 px text at 8.9 to 11.6 px                                                                                                                      |
| 2026-12-17 | On a narrow phone the add fan stands its chips in a column                                                           | Wrapping labels to two lines would not help: "transaction" alone needs about 74 px, all the room left of the button at 360 px                                                                    |
| 2026-12-18 | Charges pay bills when bills are read, not when a charge is written                                                  | Add, edit, delete, CSV import, the sheet sync cron, restore, MCP and bulk edits all bring charges; one idempotent call covers them                                                               |
| 2026-12-18 | The match runs before every read that says whether a bill is paid                                                    | Some answers move with the date, not with a write: a charge window closing, and later autopay's due date and a payment turning missed                                                            |
| 2026-12-18 | A repeated or concurrent match writes each payment once                                                              | The unique keys on bill_payments and the guarded batches keep a second run, or a second tab, from writing it twice                                                                               |
| 2026-12-18 | A failed match never fails the read                                                                                  | GET /api/bills, /upcoming, /calendar and /payments-to-check answer the bills as they are, in both runtimes                                                                                       |
| 2026-12-18 | No guard that skips the match when nothing has changed, for now                                                      | It is the follow-up if D1 writes or read latency ever call for it                                                                                                                                |
| 2026-12-18 | Autopay adds the expense only on an account kept by hand; where you import, the bank's line pays the bill            | maff's rule. Imported: an import_id or source row on the bill's account, else the profile. No import by month end: it asks                                                                       |
| 2026-12-22 | Toasts from 769 px stand beside the quick add button, not in the top right corner                                    | At the top right they lay over header buttons on 19 to 23 of 23 pages; beside the button on 2 to 5 at rest, and on none at a page's end                                                          |
| 2026-12-22 | On a phone every figure strip starts its words where the cards under it do (17 px)                                   | The strips started them at 9, 11, 13 or 15 px, page by page; two-row and three-across strips share the shell's rules now                                                                         |
| 2026-12-22 | Satellites 18 degrees apart, not 20                                                                                  | Calculators grows to five pages beside Planning's four. The gap between the two has to be 1.6 times the step inside them: 20 leaves 1.19, 19 leaves 1.39, 18 gives 1.63                          |
| 2026-12-22 | Progress, Car Costs and Gross to Net keep their new layout and type, in the app's own blue                           | maff's decision, on pictures of both looks. In colours of their own the three read as another app. The copper look comes later, as a theme for the whole app                                     |
| 2026-12-22 | On Progress a badge is its band's glass with a white number or glyph; one still to earn is a ring                    | The app's own badges in the new layout. The glass is one picture per band, so an album of 34 loads four                                                                                          |
| 2026-12-22 | `/where-it-went` and `/in-the-jar` render with a shared lazy Three.js PBR mint engine                                | Keeps the main entry bundle under budget while delivering studio-lit 3D coins and glass core samples                                                                                             |
| 2026-12-22 | `/where-it-went` uses nine fixed Patina metal alloys, first-coin icons, and a phone-native `MobileView`              | Fixed alloys keep groups recognisable across months and exports without a colour solver; on phones, a coin-only tray and hairline key replace shrunk desktop boxes                               |
| 2026-12-24 | Four themes: Dark as the standard, Patina light for a device set to light, Dusk and Patina to choose                 | The owner's decision on a working prototype. They replace the app's two blue themes                                                                                                              |
| 2026-12-24 | One light per theme, in the ground; what stands on it is plain                                                       | The owner's decision, over two previews. The grounds, the colours and the motion stayed. Rimmed coins, two-tone buttons and a coin for a switch's knob were bulky, with too many colours at once |
| 2026-12-24 | The action is the theme's light, not its accent; the plus opens as a disc                                            | The owner's picks from a board of 60 examples: white ink, one plate that slides, a disc that grows. Copper and gold were turned down on every element they were shown on                         |
| 2026-12-24 | Add transaction keeps one filled button, the switch is made of the logo, and the wheel of bills turns under a finger | The owner's picks from a second board of 21 examples. All of them move by one set of curves and are drawn with one set of lines, which was the condition                                         |
| 2026-12-24 | One ink for every category until a person picks its colour                                                           | Colours nobody chose were the most colourful thing on a page. The five to pick from go together in every theme. No new column: a colour the app gave out itself counts as none                   |
| 2026-12-24 | Patina light stands on paper, never on white                                                                         | The owner: white "burns my eyes"                                                                                                                                                                 |
| 2026-12-25 | Every dialog has one corner, title and cross, and one filled button with a word beside it                            | The owner's condition for the second board: all elements in one design language. Twenty dialogs had nine titles, six corners and four kinds of Cancel                                            |
| 2026-12-24 | The logo stays blue in every theme                                                                                   | The owner's decision. The mark is the brand's, not the theme's                                                                                                                                   |
| 2026-12-24 | The theme follows the account; Match device is a choice of its own                                                   | A choice made on one device is in use on the next. Only a choice made in Settings is sent, so a device's old one never overrides it                                                              |
| 2026-12-24 | The spark on a section line repeats about every 20 s                                                                 | As in the prototype the owner saw. One line at a time, and none under reduced motion                                                                                                             |
| 2026-12-25 | Figures side by side are parted by a line of light over each, not by upright rules                                   | The owner: "those vertical dividers are like non creative [...] as our horizontal dividers"                                                                                                      |
| 2026-12-25 | The calendar's icons stand on a lighter tile in one ink, and a day answers with a light round its edge               | The owner: "a tad lighter, so they pop out more", or a flash on the day. The tiles were 1.1:1 off the day                                                                                        |
| 2026-12-25 | A badge wears a drawing of what it stands for, never a number                                                        | The owner: a number such as 120 is "not beautiful and also confusing". The glyph is larger now that it has the seal to itself                                                                    |
| 2026-12-25 | Badges are Special or Classic, chosen in Settings, Appearance                                                        | The owner kept the old badges as a choice, "at least for now". Special, the seal, is the standard; both wear the same drawings                                                                   |
| 2026-12-25 | The app's line and bar charts are drawn with strings (`LineChart`, `BarChart`, Analytics, Tags, the calculators)     | The owner: the red and green lines with dots are "plain/basic and all apps have it ugly like that". They picked Strings out of four drawings                                                     |
| 2026-12-25 | Cards have a dialog's three shades, one step under it, and small things in a card have no outline                    | The owner found a form's ground richer than the app's. The cards were 19 to 24% darker than the dialogs with up to 40% less colour, and boxes cut both up                                        |
| 2026-12-25 | With a dialog open, news waits until it is shut; other messages stand clear of its title and its cross               | On a phone a message covered the name and the cross of a tall sheet; at the bottom it covered the buttons                                                                                        |
| 2027-01-01 | An example month to turn day by day shows the app, with the Dashboard's own ring                                     | The owner, out of two moving designs: "it shows the app itself, and the Dashboard after it has the same ring"                                                                                    |
