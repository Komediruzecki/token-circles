/**
 * Gross to net and back, to the cent, for any country whose rules fit `PayRules`.
 *
 * Payroll rounds every line by itself, half a cent up, and works the next line from the rounded
 * one. The tax administration's own brochure does it so (43.125 is 43.13, 71.874 is 71.87), and
 * payTheOfficialPayslips in frontend/src/core/__tests__/payEngine.test.ts holds the engine to it.
 */
import type {
  BaseRelief,
  BasisPoints,
  Cents,
  Contribution,
  PayMonth,
  PayPart,
  PayPerson,
  PayRules,
  PayYear,
  PlaceRates,
} from './types';

export const DEFAULT_PERSON: PayPerson = {
  kind: 'salary',
  scheme: 'both',
  children: 0,
  childShare: 10000,
  dependants: 0,
  disability: 'none',
  otherGross: 0,
  allowanceElsewhere: false,
  firstJob: false,
  age: 'over30',
  returned: false,
};

/** A share of an amount, half a cent up. */
export function shareOf(amount: Cents, rate: BasisPoints): Cents {
  return Math.floor((amount * rate + 5000) / 10000);
}

/**
 * How much of the gross the first-pillar base leaves out. The total of all employers decides the
 * relief and each employer uses its part of it; it never passes the gross it is taken from.
 */
export function baseRelief(relief: BaseRelief, gross: Cents, otherGross: Cents = 0): Cents {
  const total = gross + otherGross;
  let whole = 0;
  if (total <= relief.fullTo) whole = relief.full;
  else if (total < relief.to) whole = Math.floor((relief.to - total + 1) / 2);
  const own = otherGross > 0 ? Math.floor((2 * whole * gross + total) / (2 * total)) : whole;
  return Math.min(own, gross);
}

function charge(contribution: Contribution, gross: Cents, otherGross: Cents): PayPart {
  const capped = Math.min(gross, contribution.cap ?? gross);
  const relief = contribution.relief ? baseRelief(contribution.relief, gross, otherGross) : 0;
  const base = capped - relief;
  return {
    id: contribution.id,
    amount: shareOf(base, contribution.rate),
    rate: contribution.rate,
    base,
    relief,
  };
}

/** The untaxed part of a month's income. Counted in tenths, so 0.5 and 0.7 make 1.2 exactly. */
export function monthlyAllowance(rules: PayRules, person: PayPerson): Cents {
  const { month, children, dependant, disability } = rules.allowance;
  const own = 10 + person.dependants * dependant + disability[person.disability];
  let forChildren = 0;
  for (let i = 0; i < person.children; i++) forChildren += children[i] ?? 0;
  return (month * own) / 10 + shareOf((month * forChildren) / 10, person.childShare);
}

function taxByBand(
  taxable: Cents,
  ends: Cents[],
  rates: BasisPoints[],
  count: number
): PayMonth['bands'] {
  const bands: PayMonth['bands'] = [];
  let from = 0;
  for (let i = 0; i < count; i++) {
    const end = i === count - 1 ? Infinity : ends[i];
    const base = Math.max(0, Math.min(taxable, end) - from);
    bands.push({ rate: rates[i], base, tax: shareOf(base, rates[i]) });
    from = end;
  }
  return bands;
}

const sum = (amounts: Cents[]): Cents => amounts.reduce((a, b) => a + b, 0);

/** One month's pay from its gross. */
export function payMonth(
  rules: PayRules,
  place: PlaceRates,
  person: PayPerson,
  gross: Cents
): PayMonth {
  const kind = rules.kinds[person.kind];
  const withheld = kind.withheld[person.scheme].map((c) => charge(c, gross, person.otherGross));
  const income = gross - sum(withheld.map((p) => p.amount));
  const allowance =
    kind.allowance && !person.allowanceElsewhere ? monthlyAllowance(rules, person) : 0;
  const taxable = Math.max(0, income - allowance);
  const bands = taxByBand(
    taxable,
    rules.bands.map((b) => b.month),
    place.rates,
    kind.bands
  );
  const taxBeforeCut = sum(bands.map((b) => b.tax));
  // The odd cent of a halved tax stays in the tax: no official example says who gets it.
  const cut = kind.placeCut ? Math.floor((taxBeforeCut * (place.taxCut ?? 0)) / 10000) : 0;
  const tax = taxBeforeCut - cut;
  const onTop = person.firstJob ? [] : kind.onTop.map((c) => charge(c, gross, person.otherGross));
  return {
    gross,
    withheld,
    income,
    allowance,
    taxable,
    bands,
    taxBeforeCut,
    tax,
    net: income - tax,
    onTop,
    cost: gross + sum(onTop.map((p) => p.amount)),
  };
}

/**
 * The yearly settlement over the months a person was paid: a whole year's allowance and a whole
 * year's bands, whatever the months used, then the young or the returning person's relief, then
 * the place's cut (Income Tax Act, article 46, in that order).
 */
export function settleYear(
  rules: PayRules,
  place: PlaceRates,
  person: PayPerson,
  months: PayMonth[]
): PayYear {
  const income = sum(months.map((m) => m.income));
  const allowance = monthlyAllowance(rules, person) * 12;
  const taxable = Math.max(0, income - allowance);
  const bands = taxByBand(
    taxable,
    rules.bands.map((b) => b.year),
    place.rates,
    rules.kinds.salary.bands
  );
  const taxBeforeRelief = sum(bands.map((b) => b.tax));
  let due = taxBeforeRelief;
  if (person.returned) due = 0;
  else {
    due -= Math.floor((bands[0].tax * rules.settlement[person.age]) / 10000);
    due -= Math.floor((due * (place.taxCut ?? 0)) / 10000);
  }
  const paid = sum(months.map((m) => m.tax));
  return { income, allowance, taxable, taxBeforeRelief, due, paid, back: paid - due };
}

/**
 * The gross that gives exactly this net, found by calculation. One more cent of gross moves the net
 * by at most one cent, so every net is hit; a few neighbouring grosses can give the same net, and
 * the roundest of them is the one a contract would state.
 */
export function grossForNet(
  rules: PayRules,
  place: PlaceRates,
  person: PayPerson,
  net: Cents
): Cents | null {
  if (net <= 0) return net === 0 ? 0 : null;
  const netOf = (gross: Cents) => payMonth(rules, place, person, gross).net;
  let low = net;
  let high = net * 2;
  while (netOf(high) < net) high *= 2;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (netOf(middle) < net) low = middle + 1;
    else high = middle;
  }
  const roundness = (gross: Cents) => (gross % 100 === 0 ? 2 : gross % 10 === 0 ? 1 : 0);
  let best: Cents | null = null;
  for (let gross = Math.max(net, low - 12); gross <= low + 12; gross++) {
    if (netOf(gross) !== net) continue;
    if (best === null || roundness(gross) > roundness(best)) best = gross;
  }
  return best;
}
