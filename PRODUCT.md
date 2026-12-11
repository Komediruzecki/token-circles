# Product

<!-- impeccable:product-schema 1 -->

Who Token Circles is for, what they come to do and how it speaks. Every design tool and agent reads
this before [DESIGN.md](DESIGN.md), which holds the visual rules.

## Platform

web

A SolidJS app that installs as a PWA and runs on phones, tablets and desktops in the browser.

## Users

People who run a household's money. Often that is two people with a profile each, looking at their
own figures one day and at the household's the next: the app selects several profiles at once and
marks the one new entries go to.

The euro is the default currency, and names carry letters such as č, ć, ž, š and đ. Amounts and
dates are written in English formats in most places today (`€1,234.00`, `Dec 28, 2026`); a few
dates follow the browser's language.

They choose where their data lives:

- **In the browser (local-first).** No account and no server. Everything stays on this device.
- **In the account (cloud).** Signed in, the same data follows them to every device.

The app works the same way in both. A screen never assumes an account exists.

## Product Purpose

To show where the money went, what is coming, and what to do next, worked out from the person's own
entries. Success is a person who opens the app, reads the month in a glance, adds what happened and
leaves knowing their next step.

## What people come to do

The pages, grouped as the navigation groups them.

| Group       | Pages                                                          | The job                                                                                                           |
| ----------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Everyday    | Dashboard, Transactions, Categories, Accounts, Bills, Progress | Read the month, add and fix entries, see what is due, and follow the seven circles, badges and prints on Progress |
| Planning    | Budgets, Savings Goals, Loans, Retirement                      | Set limits and targets, pay a loan down, see a retirement number                                                  |
| Calculators | Compound Interest, Emergency Fund, Rent vs Buy                 | Answer one question with the arithmetic shown                                                                     |
| Reports     | Analytics, Portfolio, Tags                                     | Look back: trends, holdings, spending by tag                                                                      |
| Tools       | Housing, Counterparties, Import                                | Find an affordable home cost, track who owes whom, bring in a statement or a spreadsheet                          |
| Footer      | Settings, Tours                                                | Preferences, storage mode, exports; the guided tours of each page                                                 |

"Reports" and "Tools" are the group names of the new navigation, which is behind the redesign gate
(see DESIGN.md, Navigation). Today's sidebar calls the third group "Analytics" and leaves the fourth
unnamed. Page names are the same in both.

## Positioning

The name is the idea: circles of money, people and time, each kept in view. The app's own line
says it:

> Your money, in clear orbit

It appears under the logo in the sidebar and as the installed app's description. Use it as written.

## Brand Commitments

### Voice

Write what a person would say about this product: a concrete detail, a useful observation, an
active verb. A welcome screen can have character; a failed payment gets a precise explanation and
the next step.

- No em dashes in new copy. Use a full stop, a colon, parentheses or a shorter sentence.
- None of these as mood or sales words: calm (and its forms), seamless, effortless, intuitive,
  delightful, elevate, empower, unlock, journey, reimagine, curated. Literal uses stay (unlocking a
  device).
- No stock filler (leverage, delve, foster, at its core, it's worth noting), no staged openers
  ("Here's the thing"), no "It's not X, it's Y", no three-part slogans.
- No emoji anywhere. Icons are SVG.
- Name the thing and the number. Never claim a figure, a user count or a saving the app did not
  work out.

`frontend/src/__tests__/productVoiceCopy.test.ts` enforces the banned words and the em dash on the
pages whose copy has been through the pass, and grows as more pages are.

Three strings from the app and how they read in this voice. These are examples; this file does not
change the strings in the app.

| Today                                                                                                                                                                                                        | In this voice                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Passkey added — next sign-in is one tap" (toast, `PasskeyNudge.tsx`)                                                                                                                                        | "Passkey added. Next time, sign in with one tap."                                                                                                                                                           |
| "Only category transactions on/after this date count. Defaults to today so past history doesn't fill the goal — set it earlier to include prior activity." (Savings Goals field hint, `Goals.tsx`)           | "Counts this category's transactions from this date on. It starts at today, so past activity doesn't fill the goal. Pick an earlier date to include it."                                                    |
| "An unexpected error occurred. Try reloading, or clear the app cache. Clearing stored data is a last resort — it erases local accounts and transactions on this device." (error screen, `ErrorBoundary.tsx`) | "Something went wrong on this page. Reload to try again; if it keeps happening, clear the app cache. Clearing stored data is the last resort: it erases the accounts and transactions kept on this device." |

### Name and marks

- The name is Token Circles, two words, both capitalised.
- The mark is `LogoMark` (`frontend/src/components/Logo.tsx`): a core, a dashed ring and one warm
  satellite.

## Evidence on Hand

- Demo data: local-first mode opens with seeded example profiles. Names, merchants and amounts in
  demo data, fixtures and mockups are invented, never copied from a real statement.
- No testimonials, user counts, reviews, savings figures or press exist for this product. Do not
  write any, and do not use placeholder people ("John Doe") or companies ("Acme") in mockups.
- Numbers shown in screenshots, films and mockups come from the app's own engine run on invented
  data, never from a real statement.

## Product Principles

1. **The person's own numbers.** Every figure, hint and next step is worked out from their entries
   or from a calculation the page shows.
2. **Both storage modes are whole.** Nothing important waits behind an account.
3. **A household, not a crowd.** Two profiles side by side are the normal case, not an edge case.
4. **Tasks first.** The app is a tool people use every week. Scanning a list, adding an entry and
   reading a figure come before decoration.
5. **Say what is true.** Copy and visuals never imply a feature, a result or a guarantee that does
   not exist.

## What the product is not

- Not a bank or a payment app. It records and plans money; it never moves it.
- Not an adviser. Calculators and the circles show arithmetic on the person's own figures; they do
  not pick financial products.

## Accessibility & Inclusion

The standard, which new and changed screens must meet. DESIGN.md says where the code does not
yet.

- Text meets WCAG AA contrast (4.5:1; 3:1 for large text and marks) in every theme. Theme tests
  already measure the edges of floating surfaces and dialogs (`floatingEdges.test.ts`,
  `dialogEdges.test.ts`).
- Touch targets are at least 44 px on phones and tablets.
- `prefers-reduced-motion` is honoured: nothing needed to understand a screen depends on motion.
- Every page works by keyboard; every orbit drawing has a text equivalent.
- Copy is in English, and so are most number and date formats today. Names with diacritics must
  render in every face the app uses.
