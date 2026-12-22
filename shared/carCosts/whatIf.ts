/**
 * What if: the person's car beside selling it, a cheaper one, an electric one and driving less. And
 * what another car would take of their pay.
 *
 * Both sides of a comparison are counted as the car itself is (./model.ts): what is paid, the value
 * lost, and what the money in the car would have earned, over the same years and in today's money.
 * So the gap between keeping and selling is the gap between two people's money after those years,
 * and a test counts it that way, to the cent.
 *
 * Another car is the person's own with something changed. Fuel, service, tyres and tolls stay theirs,
 * moved with the distance, and so does the parking, as it is; the registration is worked out again
 * from its age, and the value falls as is typical for that age. It is bought used from a person, with
 * the fee that takes.
 */
import { convertWithStaticRates } from '../transactionPageRequest';
import { carYear, carOver, RUNNING_PARTS, worthAfter } from './model';
import { carFromPlan, registeredCar } from './plan';
import { typical, usedCarFee, USUAL_MIX, USUAL_OTHERS } from './typical';
import type { FoundCosts } from './entries';
import type { Car, PartSource, RunningPart } from './model';
import type { CarPlan } from './plan';
import type { City, TypicalId } from './typical';
import type { OtherCarKey } from './whatIfPlan';

/** What can be done with the car. */
export const CHOICES = ['sell', 'cheaper', 'electric', 'less'] as const;
export type Choice = (typeof CHOICES)[number];

/** The years a comparison runs over. */
export const YEARS = [1, 3, 5, 10] as const;

/** The person's car, with what it was made from. */
export interface Asked {
  plan: CarPlan;
  car: Car;
  /** The person's date. */
  today: string;
  currency: string;
  found?: FoundCosts;
}

/** The share of a price paid at once, and the loan's years, in 20/4/10. Afford starts from both. */
const DOWN = 0.2;
const RULE_YEARS = 4;

/** The parts that go by the distance. The others cost the same however little the car is driven. */
const MOVING: readonly RunningPart[] = ['energy', 'service', 'tyres', 'tolls'];

const cents = (amount: number): number => Math.round(Number((amount * 100).toPrecision(15)));

/** Whether the typical figures, which are euros, can be said in `currency`. */
const hasTypical = (currency: string): boolean => fromEuro(1, currency) !== null;

/** Two digits of an amount: a starting figure is a round one in every currency. */
const rounded = (amount: number): number => Number(amount.toPrecision(2));

/** An amount in euros in `currency`, by the app's approximate rates; null when it has none. */
const fromEuro = (euros: number, currency: string): number | null =>
  convertWithStaticRates(euros, 'EUR', currency);

// ── Another car ──────────────────────────────────────────────────────────────

export interface Bought {
  car: Car;
  /** In cents, as the fee and the down payment are. */
  price: number;
  fee: number;
  /** What is paid at once, of the price. */
  down: number;
}

/** The figures another car starts from, each as it would be typed. */
export interface OtherStart {
  price: number;
  registeredYear: number;
  loanYears: number;
  loanRate: number;
}

export function otherStart(key: OtherCarKey, asked: Asked): OtherStart {
  const { car, today, currency } = asked;
  const year = Number(today.slice(0, 4));
  const usual = USUAL_OTHERS[key];
  const least = rounded(fromEuro(USUAL_OTHERS.leastPrice, currency) ?? 0);
  return {
    price:
      'price' in usual
        ? rounded(fromEuro(usual.price, currency) ?? 0)
        : Math.max(least, rounded((car.worth / 100) * usual.priceShare)),
    registeredYear: year - ('years' in usual ? usual.years : car.age + usual.older),
    loanYears: USUAL_OTHERS.loanYears,
    loanRate: typical('loanRate').value,
  };
}

/** The person's own car with `change`, and with their figures for `keep` alone. */
function carWith(asked: Asked, change: Partial<CarPlan>, keep: readonly RunningPart[]): Car {
  const { plan, found, today, currency } = asked;
  const only = <Value>(from: Partial<Record<RunningPart, Value>> | undefined) =>
    Object.fromEntries(
      keep.flatMap((part) => (from?.[part] === undefined ? [] : [[part, from[part]]]))
    ) as Partial<Record<RunningPart, Value>>;
  const costs = { ...only(plan.costs), ...change.costs };
  const running = only(found?.running);
  const car = carFromPlan({ ...plan, ...change, costs }, today, currency, {
    running,
    loan: 'owed' in change ? null : (found?.loan ?? null),
  });
  // An amount typed or found is a year of the distance the person drives now.
  const along = car.kmPerYear / asked.car.kmPerYear;
  const moved = MOVING.filter((part) => costs[part] !== undefined || running[part] !== undefined);
  return {
    ...car,
    running: {
      ...car.running,
      ...(Object.fromEntries(
        moved.map((part) => {
          const { cents: year, source } = car.running[part];
          return [part, { cents: Math.round(year * along), source }];
        })
      ) as Partial<Record<RunningPart, { cents: number; source: PartSource }>>),
    },
  };
}

/** The car the person thinks about, bought today. */
export function otherCar(key: OtherCarKey, asked: Asked): Bought {
  const { plan, today, currency } = asked;
  const typed = plan.whatIf[key];
  const start = otherStart(key, asked);
  const price = typed.price ?? start.price;
  const registeredYear = typed.registeredYear ?? start.registeredYear;
  const financed = key === 'another';
  const down = financed ? Math.min(price, typed.down ?? rounded(price * DOWN)) : price;
  const loan = cents(price) - cents(down);
  const electric = key === 'electric';
  const change: Partial<CarPlan> = {
    worth: price,
    registeredYear,
    kmPerYear: typed.kmPerYear ?? plan.kmPerYear,
    later: null,
    owed:
      loan > 0
        ? {
            amount: loan / 100,
            rate: typed.loanRate ?? start.loanRate,
            months: (typed.loanYears ?? start.loanYears) * 12,
            on: today,
          }
        : null,
    costs: typed.insurance === null ? {} : { insurance: { amount: typed.insurance, per: 'year' } },
    ...(electric && {
      power: 'electric' as const,
      powerKw: null,
      use: typed.use,
      energyPrice: typed.energyPrice,
    }),
  };
  const anew: readonly RunningPart[] = electric
    ? ['energy', 'registration']
    : // A cheap car is seldom worth more than the insurance the law asks for.
      key === 'cheaper'
      ? ['insurance', 'registration']
      : ['registration'];
  // Without typical figures only a charge is worked out anew, from its typed price; the person's own
  // insurance and registration are nearer than none.
  const replaced = hasTypical(currency) ? anew : anew.filter((part) => part === 'energy');
  const car = carWith(
    asked,
    change,
    RUNNING_PARTS.filter((part) => !replaced.includes(part))
  );
  const { powerKw } = registeredCar({ ...plan, ...change }, today);
  const age = Number(today.slice(0, 4)) - registeredYear;
  return {
    car,
    price: cents(price),
    fee: cents(fromEuro(usedCarFee(powerKw, age), currency) ?? 0),
    down: cents(down),
  };
}

/** What Drive less starts from: two thirds of the distance, in steps of 500 km. */
export const lessKmOf = (asked: Asked): number =>
  asked.plan.whatIf.lessKm ?? Math.max(500, Math.round((asked.car.kmPerYear * 2) / 3 / 500) * 500);

/** The person's own car over fewer kilometres, or more. */
export const drivenLess = (asked: Asked): Car =>
  carWith(asked, { kmPerYear: lessKmOf(asked) }, RUNNING_PARTS);

// ── Without a car ────────────────────────────────────────────────────────────

const PASSES: Record<City, TypicalId> = {
  zagreb: 'zagrebPass',
  split: 'splitPass',
  rijeka: 'rijekaPass',
};

export const passFigure = (city: City) => typical(PASSES[city]);

export interface Mix {
  passes: number;
  /** One pass, in cents; the other prices are too. Null where nothing says it. */
  pass: number | null;
  taxiKm: number;
  taxiPrice: number | null;
  taxiStart: number | null;
  /** Rides those kilometres make. */
  rides: number;
  rentDays: number;
  rentPrice: number | null;
  /** The kilometres of rented days, and their fuel. */
  rentKm: number;
  rentFuel: number;
  /** A month of each, and of all three. */
  passesMonth: number;
  taxiMonth: number;
  rentMonth: number;
  month: number;
}

/** Getting around without a car for a month: passes, taxis and a rented car. */
export function mixOf(asked: Asked): Mix {
  const { currency } = asked;
  const typed = asked.plan.whatIf;
  const price = (own: number | null, id: TypicalId): number | null => {
    const amount = own ?? fromEuro(typical(id).value, currency);
    return amount === null ? null : cents(amount);
  };
  const passes = typed.passes ?? USUAL_MIX.passes;
  const pass = price(typed.passPrice, PASSES[typed.passCity ?? USUAL_MIX.city]);
  const taxiKm = typed.taxiKm ?? USUAL_MIX.taxiKm;
  const taxiPrice = price(typed.taxiPrice, 'taxiKm');
  const taxiStart = price(typed.taxiStart, 'taxiStart');
  const rides = Math.round(taxiKm / USUAL_MIX.kmPerRide);
  const rentDays = typed.rentDays ?? USUAL_MIX.rentDays;
  const rentPrice = price(typed.rentPrice, 'rentDay');
  const rentKm = rentDays * USUAL_MIX.kmPerRentDay;
  const litre = fromEuro(typical('petrolPrice').value, currency) ?? 0;
  const rentFuel = cents(((rentKm * typical('petrolUse').value) / 100) * litre);

  const passesMonth = passes * (pass ?? 0);
  const taxiMonth = taxiKm * (taxiPrice ?? 0) + rides * (taxiStart ?? 0);
  const rentMonth = rentDays * (rentPrice ?? 0) + rentFuel;
  return {
    passes,
    pass,
    taxiKm,
    taxiPrice,
    taxiStart,
    rides,
    rentDays,
    rentPrice,
    rentKm,
    rentFuel,
    passesMonth,
    taxiMonth,
    rentMonth,
    month: passesMonth + taxiMonth + rentMonth,
  };
}

// ── Side by side ─────────────────────────────────────────────────────────────

/** One side of a comparison over some years, in cents. */
export interface Side {
  total: number;
  /** Of it, what is lost without a payment. */
  lost: number;
  /** What leaves the account this month: a loan's payment included. */
  leaves: number;
  /** What the car is worth at the end; null without one. */
  worth: number | null;
}

/** `once` is paid on the day it is bought, on top of its price. */
export function carSide(car: Car, years: number, once = 0): Side {
  let lost = 0;
  for (let year = 0; year < years; year++) {
    for (const part of carYear(car, year)) if (!part.paid) lost += part.cents;
  }
  const running = RUNNING_PARTS.reduce((sum, part) => sum + car.running[part].cents, 0);
  const [next] = car.debt;
  return {
    total: carOver(car, years) + once,
    lost,
    leaves: Math.round(running / 12) + (next ? next.interest + next.principal : 0),
    worth: worthAfter(car, years),
  };
}

export const mixSide = (mix: Mix, years: number): Side => ({
  total: mix.month * years * 12,
  lost: 0,
  leaves: mix.month,
  worth: null,
});

export interface Compared {
  keep: Side;
  instead: Side;
  /**
   * What the change brings today, in cents, or takes when below zero: the car sold and its loan
   * paid off, less the other one with its fee. Null when nothing is sold.
   */
  today: number | null;
}

export function compare(choice: Choice, asked: Asked, years: number): Compared {
  const keep = carSide(asked.car, years);
  if (choice === 'less') return { keep, instead: carSide(drivenLess(asked), years), today: null };
  const sold = asked.car.worth - asked.car.owed;
  if (choice === 'sell') return { keep, instead: mixSide(mixOf(asked), years), today: sold };
  const other = otherCar(choice, asked);
  return {
    keep,
    instead: carSide(other.car, years, other.fee),
    today: sold - other.price - other.fee,
  };
}

// ── What is not known yet ────────────────────────────────────────────────────

/** Something a figure waits for. 'car' is the person's own: its worth and what it costs. */
export type Need = 'car' | 'price' | 'charge' | 'pass' | 'taxi' | 'rent';

/** What every car costs something for. Parking and tolls can be nothing. */
const EVERY_CAR: readonly RunningPart[] = [
  'energy',
  'insurance',
  'registration',
  'service',
  'tyres',
];

/**
 * What a comparison still waits for, in a currency the typical figures cannot be said in: with a
 * price missing, one side would win for costing nothing. 'keep' is the car on its own.
 */
export function needsOf(which: Choice | OtherCarKey | 'keep', asked: Asked): Need[] {
  const { plan, car, currency } = asked;
  if (hasTypical(currency)) return [];
  const needs: Need[] = [];
  const lacks = EVERY_CAR.some((part) => car.running[part].source === 'missing');
  if (lacks || plan.worth === null) needs.push('car');
  if (which === 'electric' || which === 'another') {
    if (plan.whatIf[which].price === null) needs.push('price');
  }
  if (which === 'electric' && plan.whatIf.electric.energyPrice === null) needs.push('charge');
  if (which === 'sell') {
    const mix = mixOf(asked);
    if (mix.passes > 0 && mix.pass === null) needs.push('pass');
    if (mix.taxiKm > 0 && mix.taxiPrice === null) needs.push('taxi');
    if (mix.rentDays > 0 && mix.rentPrice === null) needs.push('rent');
  }
  return needs;
}

// ── When owning costs less ───────────────────────────────────────────────────

/** The kilometres a month from which owning costs no more, or up to which; null for never. */
export type Owning = { from: number } | { upTo: number } | null;

/**
 * Where the car's month meets another way to get around that costs `standing` a month and `perKm`
 * for each kilometre, in cents, averaged over the years the comparison runs.
 */
export function owningFrom(car: Car, years: number, standing: number, perKm: number): Owning {
  let fixed = 0;
  let moving = 0;
  for (let year = 0; year < years; year++) {
    for (const { key, cents: amount } of carYear(car, year)) {
      if (MOVING.some((part) => part === key)) moving += amount;
      else fixed += amount;
    }
  }
  const months = years * 12;
  const gap = fixed / months - standing;
  const saved = perKm - moving / years / car.kmPerYear;
  if (saved > 0) return { from: Math.max(0, Math.ceil(gap / saved)) };
  if (gap > 0) return null;
  return saved === 0 ? { from: 0 } : { upTo: Math.floor(gap / saved) };
}

/** Against taxis alone, rides of the usual length. */
export const owningAgainstTaxi = (asked: Asked, mix: Mix, years: number): Owning =>
  owningFrom(
    asked.car,
    years,
    0,
    (mix.taxiPrice ?? 0) + (mix.taxiStart ?? 0) / USUAL_MIX.kmPerRide
  );

/** Against the mix, its taxis and rented days growing with the distance and its passes not. */
export const owningAgainstMix = (asked: Asked, mix: Mix, years: number): Owning =>
  owningFrom(
    asked.car,
    years,
    mix.passesMonth,
    (mix.taxiMonth + mix.rentMonth) / (asked.car.kmPerYear / 12)
  );

// ── Pay ──────────────────────────────────────────────────────────────────────

/** The rules of thumb on Afford: the share of net pay a car may take. */
export const PAY_RULES = [
  { key: '20/4/10', percent: 10 },
  { key: '15', percent: 15 },
  { key: '20', percent: 20 },
] as const;

export interface Pay {
  /** A month, in cents; null in a currency the median has no rate for. */
  cents: number | null;
  source: 'typed' | 'entries' | 'typical';
}

/** Net pay a month: what the person typed, else what their entries say, else the median. */
export function payOf(asked: Asked, fromEntries: number | null): Pay {
  const { pay } = asked.plan.whatIf;
  if (pay !== null) return { cents: cents(pay), source: 'typed' };
  if (fromEntries !== null) return { cents: fromEntries, source: 'entries' };
  const median = fromEuro(typical('medianNetPay').value, asked.currency);
  return {
    cents: median === null ? null : cents(Number(median.toPrecision(4))),
    source: 'typical',
  };
}

/**
 * The dearest car whose loan and running costs stay within `limit` cents a month, with a fifth paid
 * at once and the rest over four years. In whole units of the currency, two digits of it, rounded
 * down. Null when running it takes the whole limit already.
 */
export function priceWithin(limit: number, bought: Bought, rate: number): number | null {
  const running = RUNNING_PARTS.reduce((sum, part) => sum + bought.car.running[part].cents, 0) / 12;
  const left = limit - running;
  const month = rate / 1200;
  const months = RULE_YEARS * 12;
  const loan = month > 0 ? (left * (1 - Math.pow(1 + month, -months))) / month : left * months;
  const price = loan / (1 - DOWN) / 100;
  // Below zero too: running it takes more than the limit.
  if (price < 1) return null;
  const digits = Math.pow(10, Math.max(0, Math.floor(Math.log10(price)) - 1));
  // A price that is whole but for the last digit of a float is that price.
  return Math.floor(price / digits + 1e-6) * digits;
}
