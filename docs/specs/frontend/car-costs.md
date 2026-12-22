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

## 2. Where things are

| What                                                 | Where                                                |
| ---------------------------------------------------- | ---------------------------------------------------- |
| Arithmetic (parts, rounding, readings, registration) | `shared/carCosts/model.ts`                           |
| What a person typed, its checks and defaults         | `shared/carCosts/plan.ts`                            |
| Typical figures, each with its source and date       | `shared/carCosts/typical.json`, read by `typical.ts` |
| What entries, bills and loans say about the car      | `shared/carCosts/entries.ts`, names in `words.ts`    |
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

## 4. What a name suggests

`shared/carCosts/words.ts` reads the names of categories, payees, bills and loans, in English and
Croatian. "Car insurance" is the car's; "Insurance" alone is not. "Gas" and "Garage" can mean two
things, so the list asks. A pass, a train, a ride or a rented car is getting around without the car. A
word goes in there with a line in `frontend/src/core/__tests__/carCostsWords.test.ts` for what it must
match and one for what it must not.

An entry under "Car" or "Transport" can also have bought the car instead of running it, and then its
name seldom says so. `shared/carCosts/entries.ts` takes it for an installment when its words name a
loan, a lease or an installment and no part ("Kasko, rata 3" is insurance), or when nothing in them
says what it paid and it is a payment of a loan on record to within 1%. One entry of €2,000 or more,
converted like the typical figures, may be the car's price unless its name says fuel, insurance or
another part that isn't a repair. Both get a row that asks.

## 5. Changing a typical figure

Prices, fees and rates live in `shared/carCosts/typical.json`, one entry each with `value`, `asOf`,
`checked` and either a `source` or `"basis": "chosen"` for a round figure no published one was found
for. Change the value and both dates together. The page shows them as they stand there, and
`frontend/src/core/__tests__/carCostsModel.test.ts` checks the registration against a published total.
