# Four looks

Dark, Dusk, Patina and Patina light replace Orbit (dark) and Dawn (light). The prototype is
[#1003](https://github.com/Komediruzecki/token-circles/pull/1003); this plan is the real version.

## Decided

- All four stay. Dark is the standard. A device set to light gets Patina light. Dusk and Patina are
  choices in Settings.
- The logo stays blue in all four.
- DESIGN.md changes with the looks, within limits: one light per look, text at 4.5:1 or more,
  nothing drawn at rest, enough pixels for a phone, solid ground under whatever stays in place.
- One pull request. It merges after the preview has been seen, and not before v6.1.0 is tagged.
- After the first preview: the colours, the grounds and the motion stay. The coins, the two-tone
  buttons, the add button and the new switches go. Circles and controls are plain, there is one switch
  (the sun and the moon the app had), and one screen shows fewer colours.

## How it is built

1. **Ids.** `dark`, `dusk`, `patina`, `light` in `data-theme`, and `data-scheme` (`dark` or `light`)
   for a rule that means any dark theme. `dark` and `light` keep the meaning they have in storage and
   in backups, so nothing is migrated.
2. **Where the choice lives.** On the device in `finance-theme`, which the first paint reads. On the
   account in `user_state` under the key `look`, so it follows the person: no new column. Only a
   choice made in Settings is written to the account. At the next start the account's choice wins,
   unless one made here has not reached it yet: that one goes first.
3. **Settings.** The four looks as swatches, and Match device. The new look opens from the swatch as a
   circle.
4. **Stylesheets.** One file per look in `styles/themes/` holds everything that look decides: colours,
   the direction of its light, its ground. The materials (card, dialog, scrim, the main action, delete,
   what is chosen, a switcher) are written once in `styles/materials.css` and a module takes one with
   `composes`.
   No rule reaches into a module by part of its class name.
5. **The ground.** The stylesheet paints it first, at rest. The drawn one loads after the first
   screen, in its own chunk and worker, and stays away where a browser draws WebGL in software.
6. **Texts.** Names, sentences, months and dates go through the language layer (docs/languages.md).

## Order

- [x] Theme ids, scheme and first paint
- [x] The account's choice
- [x] The picker in Settings
- [x] Theme files and materials, modules moved over, old themes removed
- [x] The ground, its lights and the entrance loaded apart; the entry chunk within its limit
- [x] Section lines and month line through the language layer
- [x] Previous-month button, weekday row, messages on a wide screen, first visit's message
- [x] Unit tests, browser tests, DESIGN.md, themes README, dev changelog
- [x] Every page compared with the prototype in all four looks
- [x] Dialogs, menus, states and the lower parts of pages looked at in all four
- [x] The guided tours walked on this branch, wide and phone: 59 of 59 steps each
- [x] The first preview seen by the owner
- [x] Second round: plain circles and controls, one switch, slim switchers on a phone
- [x] An outside reader over the second round, and what it still saw put right
- [x] The drawing of the buttons, the add button, the circles and the switch, from two boards of picks
- [ ] The second preview seen by the owner, v6.1.0 tagged
- [ ] On the main of that day: the language pull requests (1014, 1015, 1017, 1018, 1020) go in first

## After v6.1.0 is tagged

The tag's own commit moves everything under `[Unreleased]` to 6.1.0. This branch's lines in
`CHANGELOG.md` and `dev-changelog.md` stay under the new, empty `[Unreleased]`.

## When the language pull requests are in

They clash with this one in four files, each in one or two places. The drawing stays this one's, the
words are theirs:

1. `App.tsx`, the page that is still loading: `<Show when={!slow()} fallback={BOOT.pageStill}>` and
   `<LoadingOrbit size={36} label={BOOT.loading} late />`. Nothing reads `BOOT.page` then, so it goes
   from `components/boot.messages.ts`.
2. `OrbitSpinner.tsx`, twice: `aria-label={props.label ?? BOOT.loading}` on the wrapper,
   `label={props.label ?? BOOT.preparing}` on the mark.
3. `SupportContact.tsx`: `busyLabel={captcha.busyLabel(SUPPORT.sending)}`, beside the new class.
4. `UpdatingOverlay.tsx`: `<OrbitSpinner label={UPDATING.label} />`.

A new sentence in a file that has moved goes into its messages file (`movedTexts.test.ts` names it).

Four more files have changed markup here, so a language branch that moves their texts meets it: the
dialogs' menus lost their own class (`AccountsRedesign.tsx`, `BillEditorDialog.tsx`,
`CategoriesRedesign.tsx`), and `Housing.tsx` draws a service's tile where it had a dot. Keep this one's
markup and take the words.

## The picks are in, and drawn

Decided and built on 24 Dec 2026 from the owner's picks on a board of examples. Copper and gold were
turned down on every element they were shown on; the schemes and the lit grounds stay.

- **The main action** is the theme's light (`--action`, `--on-action`), not its accent.
- **A choice of a few** has one plate that slides (`tc-track::before`, tied to the chosen word with CSS
  anchors; a browser without them paints each word's own). In a dialog the plate is the action's light.
- **Add transaction**: keys without a box, a thin ring that each tapped key feeds, hairline categories, a
  summary without rules, and Next and Add in one place at the right.
- **The plus**: a plain disc that grows into a round menu. The quarter orbit, its pills and the blur
  behind it are gone.
- **One shape**: every button with words on it is fully round, by one token (`--radius-button`). Main
  buttons had ten different corners before.
- **Patina light** is drawn in dark ink. Its links, its progress rings and its rail were the last copper.

## The second board is drawn too

21 more examples, picked on 24 Dec 2026, on one condition: "all animations and elements are similar
style and have their design language". So one set of movements and lines came first (DESIGN.md, section 8),
and each part takes them by name.

- **Add transaction**: one filled button at the right that springs open round "Add" and the amount;
  Expense and Income in equal halves, centred under the ring.
- **The add menu**: the choices round the button, each an icon with one word; a press can be held and slid.
- **The switch** is drawn from the logo, so a new logo changes it.
- **The wheel of bills** opens a category on its own orbit and turns under a finger, any way it goes. Fewer
  and larger circles on a phone.
- **Colours** are a person's: one ink until somebody picks one of five. No new column. The colours the app
  wrote itself count as none.
- **Saved** is one ring that closes round the tick.
- **Patina light** has an off-white ground: white was too bright.
- Not built: a sentence as the form of Add transaction and a number as the gauge (both turned down); a
  light that closes the month, and the next month arriving, which have no moment of their own on these
  pages yet.

**Open:** two hand tests, on an iPhone and on an older Android phone or tablet with a slow graphics chip.
Merging waits for the owner's yes to the new preview.
