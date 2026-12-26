/** Rent vs buy: what goes in, which side ends ahead, and the chart in its three views. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Rent vs buy',
  modes: 'Rent vs buy assumptions complexity',
  basis: '{n}-year horizon · Auto-saved',

  verdict: 'Verdict',
  buying: 'Buying',
  renting: 'Renting',
  ahead: '{amount} ahead',
  breakEven: 'Break-even',
  notReached: 'Not reached',
  turnsCheaper: 'Buying turns cheaper',
  over: plural({ one: 'Over {n} year', other: 'Over {n} years' }),
  rentNetCost: 'Rent net cost',
  // {percent} is by how much the rent goes up each year.
  rentTerms: '{rent}/mo +{percent}/yr',
  buyNetCost: 'Buy net cost',
  mortgage: '{payment}/mo mortgage',

  rentScenario: 'Rent scenario',
  monthlyRent: 'Monthly rent',
  rentIncrease: 'Rent increase (%/yr)',
  investReturn: 'Invest return (%/yr)',
  buyScenario: 'Buy scenario',
  down: '{percent} down',
  homePrice: 'Home price',
  downPayment: 'Down payment',
  interestRate: 'Interest rate (%)',
  loanTerm: 'Loan term (yrs)',
  appreciation: 'Home value growth (%/yr)',
  ownership: 'Ownership costs (tax, insurance, maintenance, HOA)',
  propertyTax: 'Annual property tax',
  insurance: 'Annual insurance',
  maintenance: 'Maintenance (%/yr)',
  hoa: 'Monthly HOA',

  // The chart, in its three views: what each side cost, what it paid, and what it owns.
  netCostCard: 'Cumulative net cost',
  aboutNetCost: 'About Cumulative net cost',
  higherIsBetter: 'Higher is better',
  lowerIsBetter: 'Lower is better',
  views: 'Rent vs buy chart metric',
  view: select({ net: 'Net cost', paid: 'Total cash paid', wealth: 'Equity vs. invested' }),
  lead: select({
    net: 'Net cost is the cash paid minus what you own at the end, so it can drop below zero. Break-even marks the year buying moves ahead for good.',
    paid: 'Total cumulative cash outflow for ownership (mortgage, tax, insurance, maintenance, HOA) vs. rent.',
    wealth:
      "What each side owns: the home at its grown value minus the loan, against the down payment and each year's cost difference invested at your return rate. The higher line wins.",
  }),
  buyName: select({ net: 'Buy', paid: 'Buy paid', wealth: 'Equity' }),
  rentName: select({ net: 'Rent', paid: 'Rent paid', wealth: 'Invested' }),
  // At the end of each line.
  buyEnd: select({ net: 'Buy {amount}', paid: 'Buy {amount}', wealth: 'Equity {amount}' }),
  rentEnd: select({ net: 'Rent {amount}', paid: 'Rent {amount}', wealth: 'Invested {amount}' }),
  buyLegend: select({
    net: 'Buying net cost',
    paid: 'Buying cash paid',
    wealth: 'Home value minus loan owed',
  }),
  rentLegend: select({
    net: 'Renting net cost',
    paid: 'Renting cash paid',
    wealth: "Renter's investments",
  }),
  yearRead: select({
    net: 'Year {year}: Buy {buy}, Rent {rent}',
    paid: 'Year {year}: Buy paid {buy}, Rent paid {rent}',
    wealth: 'Year {year}: Equity {buy}, Invested {rent}',
  }),
  buyingAhead: 'Buying ahead',
  rentingAhead: 'Renting ahead',
  breakEvenYear: 'Break-even year',
  breakEvenTag: 'Break-even · Yr {year}',
  chart: 'Rent versus buy comparison chart',
  // The chart in two sentences: who ends ahead, and when buying takes over.
  says: '{verdict} {breakEven}',
  buyingLeaves: plural({
    one: 'Buying leaves you {amount} ahead after {n} year.',
    other: 'Buying leaves you {amount} ahead after {n} years.',
  }),
  rentingLeaves: plural({
    one: 'Renting leaves you {amount} ahead after {n} year.',
    other: 'Renting leaves you {amount} ahead after {n} years.',
  }),
  breakEvenAt: 'Break-even occurs at year {year}.',
  breakEvenNever: plural({
    one: 'Break-even is not reached within {n} year.',
    other: 'Break-even is not reached within {n} years.',
  }),

  buyingWins: 'From year {year}, buying becomes cheaper than renting.',
  buyingWinsBy: "Home equity of {equity} beats the renter's investments of {invested}.",
  rentingWins: 'Renting leaves you ahead at the end of this {n}-year horizon.',
  whyRenting: 'Why renting comes out ahead',
  whyRentingText:
    'Investing the down payment and the yearly cost difference grows to more than the home equity. A higher home value growth or a lower return changes that.',

  rentTotals: plural({ one: 'Rent scenario ({n} year)', other: 'Rent scenario ({n} years)' }),
  rentPaid: 'Total rent paid',
  investments: 'Investments at the end',
  buyTotals: plural({ one: 'Buy scenario ({n} year)', other: 'Buy scenario ({n} years)' }),
  buyPaid: 'Mortgage + holding costs',
  equity: 'Home equity at the end',
  netCost: 'Net cost',
} as const

export type RentBuyMessages = typeof EN
export const RENT_BUY = /* @__PURE__ */ defineCopy('i18n:rentBuy', EN)
