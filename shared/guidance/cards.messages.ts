/**
 * The benchmark cards: a person's number beside the official figures where they live (cards.ts). The
 * benchmarks gate holds them back, so cards.ts alone reads them, in the chunk it loads as.
 *
 * An amount goes in written, "€1,000", and so do a share, "12.5%", and a month, "August 2026".
 */
import { defineCopy, plural, select } from '../i18n/copy';

const EN = {
  // The region: {region} in a sentence, {region} at its start, {inRegion}, and before "household
  // average" or "average".
  region: select({ DE: 'Germany', HR: 'Croatia', EU27: 'the EU', UK: 'the UK', US: 'the US' }),
  regionFirst: select({
    DE: 'Germany',
    HR: 'Croatia',
    EU27: 'The EU',
    UK: 'The UK',
    US: 'The US',
  }),
  inRegion: select({
    DE: 'in Germany',
    HR: 'in Croatia',
    EU27: 'in the EU',
    UK: 'in the UK',
    US: 'in the US',
  }),
  whose: select({ DE: 'German', HR: 'Croatian', EU27: 'EU', UK: 'UK', US: 'US' }),

  // The tags at the top of a card.
  band: select({ low: 'Below typical', typical: 'Typical', high: 'Above typical' }),
  figuresOf: select({
    DE: "Germany's figures",
    HR: "Croatia's figures",
    EU27: "The EU's figures",
    UK: "The UK's figures",
    US: "The US's figures",
  }),
  noFigure: select({ DE: 'No German figure', UK: 'No UK figure' }),
  noLine: select({
    DE: 'No German line',
    HR: 'No Croatian line',
    EU27: 'No EU line',
    UK: 'No UK line',
    US: 'No US line',
  }),

  // A card as a screen reader names it.
  named: '{card}: {title}',

  // The bar in words.
  typical: 'Typical {inRegion}: {range}.',
  range: '{from} to {to}',
  rangeFrom: '{from} or more',
  rangeUnder: 'under {to}',
  yours: 'Yours: {value}.',

  // The fold with the sources, and how strong the figures are.
  where: 'Where this comes from',
  strength: select({
    strong: 'Strong evidence: official figures, recent.',
    moderate: 'Moderate evidence: official figures, older or less direct.',
    weak: 'Thin evidence: a convention or a survey, not an official line.',
  }),

  // Savings rate.
  savings: 'Savings rate',
  ranAhead: plural({
    other: 'Over the last {n} finished months, spending ran ahead of income.',
  }),
  oneInFour:
    'About 1 in 4 households in the EU spends more than its income over a year (Eurostat, around 2020).',
  heaviest: '{month} was the heaviest month.',
  heaviestMostly: '{month} was the heaviest month, mostly {category}.',
  seeHeavier: 'See what made {month} heavier',
  seeWhereItWent: 'See where it went',
  savingsAbove: "That's above the {whose} household average of {average} ({year}).",
  leads: 'The retirement calculator shows where this rate leads in 10 or 20 years.',
  seeWhereItLeads: 'See where it leads',
  savingsClose: 'Close to the {whose} average of {average} ({year}).',
  onePoint: 'One more point is {amount} a month.',
  tryOnePoint: 'Try one point more',
  savingsBelow:
    "Households {inRegion} save about {average} on average ({year}), much of it through pension payments taken from pay, which bank statements don't show.",
  flexible: 'Your largest flexible line was {category}, {amount} a month.',
  lookAt: 'Look at {category}',
  seeWhereItGoes: 'See where it goes',
  // The Dashboard gauge: beside the band's colour, and the same for a screen reader.
  legend: 'Typical {inRegion}: {range}',
  legendSaid: 'typical range {range}',

  // Cash cushion.
  cushion: 'Cash cushion',
  coversMonths: plural({
    one: 'Your cash covers {n} month of essentials',
    other: 'Your cash covers {n} months of essentials',
  }),
  coversDays: plural({
    one: 'Your cash covers {n} day of essentials',
    other: 'Your cash covers {n} days of essentials',
  }),
  firstCushion: 'The first cushion is one month of essential spending: {amount}.',
  away: "You're {gap} away.",
  startCushion: 'Start a one-month cushion',
  pastSix:
    "That's past the six months most guides stop at. Money beyond it could go toward your next goal; the compound interest calculator shows what time does to it.",
  planNextGoal: 'Plan your next goal',
  threeToSix:
    'Most guides aim for three to six months. That range is a convention, not a tested line; if your income moves around, the top of it fits better.',
  nextMilestone: plural({ other: 'Next milestone: {n} months, {gap} away.' }),
  openEmergency: 'Open the emergency fund calculator',
  // {names} are the categories nobody has sorted yet, one or several.
  countsUnsorted: plural({
    one: 'That counts {names} ({amount} a month) as needed until you sort it.',
    other: 'That counts {names} ({amount} a month) as needed until you sort them.',
  }),
  // The regions with an official figure, and the two without.
  cushionContext: select({
    EU27: "About half of EU households couldn't keep their usual living standard for three months on savings alone (Eurostat, 2020).",
    HR: "About a third of households in Croatia couldn't keep their usual living standard for three months on savings alone (Eurostat, 2020).",
    US: '55% of US adults have three months of expenses set aside (Federal Reserve, 2025).',
  }),
  cushionNoFigure: select({
    DE: 'Germany has no official figure for how many households could live three months on savings.',
    UK: 'The UK has no official figure for how many households could live three months on savings.',
  }),
  edgeMonths: plural({ one: '{n} month', other: '{n} months' }),
  cushionBar: 'Typical: 1 to 6 months. Yours: {months}.',

  // Unexpected bill. {source} is who publishes the figure, "Eurostat".
  bill: 'Unexpected bill',
  billOver: 'An unexpected {amount} bill would be more than your cash today',
  billCovered: 'You could pay an unexpected {amount} bill from cash',
  billOverToo:
    "{share} of people {inRegion} couldn't pay one from their own money either ({source}, {year}).",
  billGap: '{gap} more in savings would cover it.',
  billOthers: "{share} of people {inRegion} couldn't ({source}, {year}).",
  buildToward: 'Build toward {amount}',
  nextMonth: 'Next: one month of essentials',
  billBar: 'The test: {amount}. Your money in reach: {money}.',

  // Interest rate, on each debt. {debt} is its own name, or "A card".
  rate: 'Interest rate',
  debtCosts: '{debt} costs {rate} a year',
  payFirst:
    'Debt at 10% or more is where most guides put extra money first, once a one-month cushion is in place.',
  marketAverage: select({
    loan: 'New consumer loans {inRegion} average {rate} ({month}).',
    card: 'Credit cards {inRegion} average {rate} ({month}).',
    overdraft: 'Overdrafts {inRegion} average {rate} ({month}).',
  }),
  marketClose: select({
    loan: 'Close to what new consumer loans cost {inRegion} ({rate}, {month}).',
    card: 'Close to what credit cards cost {inRegion} ({rate}, {month}).',
    overdraft: 'Close to what overdrafts cost {inRegion} ({rate}, {month}).',
  }),
  marketBelow: select({
    loan: 'Below what new consumer loans cost {inRegion} ({rate}, {month}).',
    card: 'Below what credit cards cost {inRegion} ({rate}, {month}).',
    overdraft: 'Below what overdrafts cost {inRegion} ({rate}, {month}).',
  }),
  marketAbove: select({
    loan: 'Above what new consumer loans cost {inRegion} ({rate}, {month}).',
    card: 'Above what credit cards cost {inRegion} ({rate}, {month}).',
    overdraft: 'Above what overdrafts cost {inRegion} ({rate}, {month}).',
  }),
  fasterIsAChoice: 'Paying it faster is a choice, not an emergency; the cushion comes first.',
  cheap: "Cheap by today's rates. Paying it early saves little interest.",
  cheapLoan:
    "Cheap by today's rates. Paying it early saves little interest; the Loans page shows exactly how much.",
  comparePayoff: 'Compare paying it off faster',
  seePayoff: 'See its payoff date',
  seeNumbers: 'See the numbers',
  openAccounts: 'Open Accounts',
  rateBar: 'Typical: 4% to 10% a year. {debt}: {rate}.',
  rateNote: 'These edges are a rule of thumb from personal-finance guides, not an official line.',

  // Debt payments.
  payments: 'Debt payments',
  paymentsTake: 'Debt payments take {share} of your take-home pay',
  noPayments: 'No debt payments',
  othersRepay: '{share} of households {inRegion} repay a loan other than a mortgage ({year}).',
  noLineNote: '{region} has no official line for debt payments against income.',
  // Over the line in Croatia, the US, and where there is none.
  overLineHR:
    "In Croatia, banks may lend past {line} of income only as a limited exception (Croatian National Bank, 2025). It's a lending limit, not a verdict, and a useful line to get back under.",
  overLineUS:
    "For US mortgages, Fannie Mae's standard limit is 36% of income before tax, higher in some cases. Measured on take-home pay, your share reads higher than theirs would.",
  overLineBorrowed:
    "There's no official line {inRegion}; Croatia's central bank uses {line} as its limit for new loans.",
  nextToEnd: '{debt} is the next to end, in {month}; that frees {amount} a month.',
  seePayoffs: 'See payoff dates',
  seeFirstToEnd: 'See which loan ends first',
  paymentsBar: 'The line: {line} of take-home pay. Yours: {share}.',

  // Subscriptions. The US and the UK have figures of their own; the others are set beside the UK's.
  subscriptions: 'Subscriptions',
  noSubscriptions: 'No subscriptions on Bills',
  subscriptionsCost: plural({
    one: '{n} subscription, about {amount} a month',
    other: '{n} subscriptions, about {amount} a month',
  }),
  aYear: "That's about {amount} a year.",
  manyUS:
    "People in the US report about 3 subscriptions, and $35 to $111 a month on average depending on the survey (Self Financial and CNET, 2026). In the March poll, 6 in 10 paid for at least one they hadn't used in a month.",
  usualUS:
    "That's in the usual range in the US. Recent surveys put the average between $35 and $111 a month, depending on what they count.",
  fewUS: 'Fewer than most people in the US, who report about 3.',
  manyUK:
    'Adults in the UK hold about 3 subscriptions and spend about £41 a month on them (Department for Business and Trade, 2023).',
  usualUK:
    "That's in the usual range in the UK, where adults hold about 3 and spend about £41 a month on them (Department for Business and Trade, 2023).",
  fewUK: 'Fewer than most adults in the UK, who hold about 3.',
  manyBorrowed:
    '{region} has no official count yet; in the UK, where there is one, adults hold about 3 (Department for Business and Trade, 2023). In an EU survey, 37% of people said they often keep paying for subscriptions they no longer use (European Commission, 2024).',
  usualBorrowed:
    "That's in the usual range for the UK, where adults hold about 3 (Department for Business and Trade, 2023); {region} has no official count yet.",
  fewBorrowed:
    'Fewer than most adults in the UK, who hold about 3; {region} has no official count yet.',
  keepOrDrop:
    'Want fewer, or more out of the ones you keep? Each one on Bills is a quick yes or no.',
  notHereYet:
    "If some are paid from a card that isn't here yet, import that statement and the scan will find them. And if there's a chore you repeat every week, a service that does it might be worth its price in time saved.",
  reviewOnBills: 'Review them on Bills',
  openBills: 'Open Bills',
  importAnother: 'Import another account',
  // 3 stands for three or more.
  perAdult: select({
    '2': "The surveys count per adult: with 2 adults here, that's {count} each.",
    '3': "The surveys count per adult: with 3 or more adults here, that's {count} each.",
  }),
  subscriptionsBar: 'Typical {inRegion}: {from} to {to} per adult. Yours: {count}.',
  noSpendFigure:
    '{region} has no official figure for what subscriptions cost, so only the count is compared.',

  // Groceries, eating out and transport.
  shares: 'Groceries, eating out and transport',
  sorted: '{share} of your spending has a category',
  sortedNeeds: "They're compared with households {inRegion} once {share} has one.",
  sortEntries: 'Sort the entries without a category',
  shareTypical:
    'Close to what households {inRegion} spend: {range} on average, depending on income ({year}).',
  groceries: 'Groceries',
  groceriesTake: 'Groceries are {share} of your spending',
  groceriesHigh:
    'Households {inRegion} spend {range}, depending on income ({year}). A high share often means the rest of the budget is already lean, not that the shopping is lavish.',
  groceriesLow:
    "Below most households {inRegion}. If you also buy food in cash or on a card that isn't here, add it; otherwise eating out may be carrying the meals.",
  groceryBudget: 'Set a grocery budget',
  lastYear: 'Compare with last year',
  checkFood: 'Check how food is sorted',
  eatingOut: 'Eating out',
  eatingOutTakes: 'Eating out is {share} of your spending',
  eatingOutTakesMuch: 'Eating out is {share} of your spending, about {amount} a month',
  eatingOutHigh:
    "Households {inRegion} spend {range} ({year}). It's the line most people can move fastest, if they want to.",
  eatingOutLow:
    'Below most households {inRegion}. If some meals are sorted under Groceries or Other, moving them sharpens this.',
  eatingOutBudget: 'Set an eating-out budget',
  monthByMonth: 'See it month by month',
  checkSorting: 'Check the sorting',
  eatingOutNote: 'These figures come from the 2020 survey wave and run low.',
  transport: 'Transport',
  transportTakes: 'Transport is {share} of your spending',
  transportHigh: 'Households {inRegion} spend {range}, car purchases included ({year}).',
  transportLow: 'Below most households {inRegion}.',
  transportLowEarly:
    'Below most households {inRegion}. With fewer than 12 months here, yearly costs like insurance may not have come round yet.',
  transportByMonth: 'See transport by month',
  importRest: 'Import the rest of your year',

  // Housing costs.
  housing: 'Housing costs',
  housingTakes: 'Housing takes {share} of your take-home pay',
  housingOverUS:
    "That's over the 50% line US housing agencies call a severe burden. They measure before tax, so their figure for you would be a little lower.",
  housingOver:
    "That's over the 40% line Eurostat uses for a heavy housing burden. Rent changes slowly, so room usually comes from the lines that move faster.",
  housingOverToo:
    "That's over the 40% line Eurostat uses for a heavy housing burden; {share} of people {inRegion} are over it too ({year}). Rent changes slowly, so room usually comes from the lines that move faster.",
  housingOverRenters:
    "That's over the 40% line Eurostat uses for a heavy housing burden; {share} of people renting at market rates {inRegion} are over it too ({year}). Rent changes slowly, so room usually comes from the lines that move faster.",
  seeTheRest: 'See where the rest goes',
  housingUS: 'Over 30% is what US agencies call cost-burdened.',
  housingUSRenters:
    'Over 30% is what US agencies call cost-burdened; about half of US renters are ({year}).',
  // England's figures, by how a household lives.
  housingEngland: select({
    rentPrivate: 'Private renters in England spend {share} of gross income on average ({year}).',
    rentSocial: 'Social renters in England spend {share} of gross income on average ({year}).',
    mortgage: 'Mortgagors in England spend {share} of gross income on average ({year}).',
  }),
  housingAverage: 'Households {inRegion} spend {average} on average ({year}).',
  housingRentersHR:
    'Most households in Croatia own their home outright, which keeps that average low; among people renting at market rates, {share} pay over 40%.',
  housingRentersDE: 'Renters in Germany spend {share} of net income on rent ({year}).',
  compareRentBuy: 'Compare renting and buying',
  housingUnderUS: 'Under the 30% line US agencies call cost-burdened.',
  housingUnderEngland: select({
    rentPrivate: 'Below the {share} that private renters in England spend on average ({year}).',
    rentSocial: 'Below the {share} that social renters in England spend on average ({year}).',
    mortgage: 'Below the {share} that mortgagors in England spend on average ({year}).',
  }),
  housingUnder: 'Below the {whose} household average of {average} ({year}).',
  roomLeft: 'That gap is room the rest of your plan can use.',
  putToCushion: 'Put it toward your cushion',
} as const;

export type CardMessages = typeof EN;
export const CARDS = /* @__PURE__ */ defineCopy('i18n:cards', EN);
