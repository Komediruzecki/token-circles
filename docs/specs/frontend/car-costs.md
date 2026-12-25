# Car Costs Specification (Frontend)

**Module:** Car Costs (UI)
**Version:** 1.0
**Status:** Active
**Priority:** Should

## 1. Overview

Car Costs works out what a person's car really costs them: a month, a kilometre and a year. It counts
what they pay (fuel, insurance, registration, service, tyres, parking, tolls, loan interest) and what
they lose without a payment (the value the car loses, and the interest their own money in it does not
earn). Two ways of reading the year stand side by side: what leaves the account, and what the car
costs.

It has three tabs. Costs is the car. What if sets it beside selling it, a cheaper one, an electric one
and driving less. Afford sets it, and another car, beside a month's net pay.

## 2. Where things are

| What                                                 | Where                                                |
| ---------------------------------------------------- | ---------------------------------------------------- |
| Arithmetic (parts, rounding, readings, registration) | `shared/carCosts/model.ts`                           |
| What a person typed, its checks and defaults         | `shared/carCosts/plan.ts`                            |
| Typical figures, each with its source and date       | `shared/carCosts/typical.json`, read by `typical.ts` |
| What entries, bills and loans say about the car      | `shared/carCosts/entries.ts`, names in `words.ts`    |
| What if and Afford: arithmetic, and what is typed    | `shared/carCosts/whatIf.ts`, `whatIfPlan.ts`         |
| Page                                                 | `frontend/src/features/carCosts/`                    |
| Local-first route                                    | `frontend/src/core/storage/handlers/carCosts.ts`     |
| Worker route                                         | `worker/src/routes/car-costs.ts`                     |
| Both runtimes answer alike                           | `shared/contract/scenarios/carCosts.ts`              |

## 3. Requirements

| ID      | Description                                                                                                                 | Type |
| ------- | --------------------------------------------------------------------------------------------------------------------------- | ---- |
| CAR-001 | Every rounded figure on the page adds up on the page: parts to groups, groups to the total, dashes to the cents a kilometre | Must |
| CAR-002 | A figure nobody typed is marked typical, and says its source and date behind the i                                          | Must |
| CAR-003 | A payment on a loan is not a cost; its interest is                                                                          | Must |
| CAR-004 | Only the person's own money in the car (worth less what is owed) counts as tied up                                          | Must |
| CAR-005 | A field that does not fit says so when it is left, and the other answers are still saved                                    | Must |
| CAR-006 | What is typed is saved to the profile it was typed on, also when another is chosen meanwhile, as soon as its field is left  | Must |
| CAR-007 | A profile shared as View only or Totals only can be tried out; nothing is saved                                             | Must |
| CAR-008 | The road has room for 60 whole dashes, a part may end on a shorter one, and the legend says how much one is                 | Must |
| CAR-009 | No sideways scroll from 320 px, with nine-digit amounts too                                                                 | Must |
| CAR-010 | A typed debt is read as it stands today: the payments since the day it was typed are behind it, and a repaid one is nothing | Must |
| CAR-011 | A typed worth never moves; from six months on, the day it was typed stands under its label                                  | Must |
| CAR-012 | What is typical is an answer of its own in a list, so the same value can be picked and then stays                           | Must |
| CAR-013 | An answer still being typed when the page goes is saved, or taken up by the next page in the same tab within a minute       | Must |
| CAR-014 | Entries, bills and loans are only suggested: nothing of them counts before the person ticks it                              | Must |
| CAR-015 | An entry counts once, whatever else is ticked, and a loan's installments are never a running cost                           | Must |
| CAR-016 | A typed figure wins over an entry, an entry over a typical figure; taking the typed one away goes back to the entry         | Must |
| CAR-017 | A partner's entries count only while their profile is in view, and the choice is kept while it is not                       | Must |
| CAR-018 | The page works when the entries can't be read, says so, and asks again on a press                                           | Must |
| CAR-019 | An installment or a payment of €2,000 or more under a category about cars is asked about, never ticked beforehand           | Must |
| CAR-020 | The list shuts when the page is left                                                                                        | Must |
| CAR-021 | Both sides of a comparison count what is paid, the value lost, and a deposit's interest on the money in the car             | Must |
| CAR-022 | On What if every gap is the difference of the two figures shown beside it                                                   | Must |
| CAR-023 | Everything a comparison takes for granted opens where it stands and can be changed                                          | Must |
| CAR-024 | Only the page's own tabs are underlined; each has an address, which reload and Back keep                                    | Must |
| CAR-025 | Net pay is what was typed, else the average of the tracked months, else the median, marked typical                          | Must |
| CAR-026 | What is typed on What if or Afford is saved with the car, and does not make a car for someone without one                   | Must |
| CAR-027 | While a price that counts is missing, no side wins: the page says what it waits for                                         | Must |
| CAR-028 | What is kept with another car adds back what the entries hold for this one, not a bill or loan they never paid              | Must |

## 4. What a name suggests

`shared/carCosts/words.ts` reads the names of categories, payees, bills and loans, in English and
Croatian. "Car insurance" is the car's; "Insurance" alone is not. "Gas", "Garage" and "Ina" (an oil
company, and a first name) can mean two things, so the list asks. A pass, a train, a ride or a
rented car is getting around without the car. A word goes in there with a line in
`frontend/src/core/__tests__/carCostsWords.test.ts` for what it must match and one for what it must
not.

An entry under "Car" or "Transport" can also have bought the car instead of running it, and then its
name seldom says so. `shared/carCosts/entries.ts` takes it for an installment when its words name a
loan, a lease or an installment and no part ("Kasko, rata 3" is insurance), or when nothing in them
says what it paid and it is a payment of a loan on record to within 1%. One entry of €2,000 or more,
converted like the typical figures, may be the car's price unless its name says fuel, insurance or
another part that isn't a repair. Both get a row that asks.

## 5. How a comparison counts

Both sides count the same three things, over the same years and in today's money: what is paid, the
value lost, and a deposit's interest on the money in the car at the start of each year. What becomes
of the money a change saves is not counted. Another car keeps the person's own fuel, service, tyres
and tolls, moved with the distance, and their parking as it is. Its registration is worked out again
from its age, and its value falls as is typical for that age. A cheaper car has only the insurance
the law asks for. Each is bought used from a person, with the fee that takes; a dealer who sells
with VAT in the price has none, and the i says so.

In a currency the typical figures have no rate for, a side without a price would win for costing
nothing. So the comparison names what it waits for instead (`needsOf`), until each price that counts
is typed.

"You would keep" on Afford goes by the ledger alone, as "You keep now" does. The finder adds up the
entries of each ticked row (`FoundCosts.held`): for a bill those that paid it, and for a loan those
that paid a bill naming it or lie within 1% of its payment under a category about cars.

The rules of thumb on Afford go by net pay. 20/4/10 is an American rule on pay before tax, so here it
allows less, which the i says.

## 6. Changing a typical figure

Prices, fees and rates live in `shared/carCosts/typical.json`, one entry each with `value`, `from`,
`checked` and either a `source` or `"basis": "chosen"` for a round figure no published one was found
for. `source` and `note` are names, and their words are in `typical.messages.ts` beside it. Some of those
carry a period or an amount of their own ("for October 2026", "The average is 1,555"), so change the
value, both dates and these words together. `frontend/src/core/__tests__/carCostsModel.test.ts` holds
which page each figure is from, and checks the registration against a published total.
