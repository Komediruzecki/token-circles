/**
 * What a car costs its owner: the arithmetic, in whole cents of one currency.
 *
 * A car's year has ten parts. Eight are paid: energy, insurance, registration, service, tyres,
 * parking, tolls and a loan's interest. Two are lost without a payment: what the car's value falls
 * by, and what the money in it would have earned in a term deposit.
 *
 * Two readings of the same twelve months share the paid parts, and a page has to keep them apart:
 *
 *   leaves the account = paid + the loan's principal
 *   costs              = paid + lost
 *
 * The principal is not a cost, because it pays for a car the person owns; the value the car loses
 * is one, though no payment shows it.
 *
 * Amounts are today's money: a year's running costs stay the same in every year ahead, apart from
 * the vehicle tax, which goes by the car's age. What the car is worth follows the typical share lost
 * at each age, or the worth the person typed for some year ahead (`worthAfter`).
 *
 * What a page shows has to add up on the page. `shares` splits a rounded total over its rows so that
 * they make it exactly, and `carFigures` does it for a month, a year and a kilometre.
 */
import { valueLostPercent } from './typical';

/** The parts a person can type or the app can find in their entries. */
export const RUNNING_PARTS = [
  'energy',
  'insurance',
  'registration',
  'service',
  'tyres',
  'parking',
  'tolls',
] as const;
export type RunningPart = (typeof RUNNING_PARTS)[number];

export type CarPartKey = RunningPart | 'interest' | 'value' | 'tied';

/**
 * Where a part's figure comes from: the person typed it, their entries or bills hold it, or it is
 * the typical one. 'missing' is a part with nothing behind it: nobody typed it and
 * there is no typical figure for it, so it counts as nothing and the page says so.
 */
export type PartSource = 'typed' | 'entries' | 'bill' | 'typical' | 'missing';

export interface CarPart {
  key: CarPartKey;
  /** A year's amount, in cents. */
  cents: number;
  /** Whether it leaves the account. The others are lost without a payment. */
  paid: boolean;
  source: PartSource;
}

/** One month of what is still to be repaid. */
export interface DebtMonth {
  interest: number;
  principal: number;
  /** Still owed after it. */
  left: number;
}

/** A car with every figure in place: ./plan.ts makes it from what the person typed. */
export interface Car {
  /** What it would sell for today. */
  worth: number;
  /** Whole years since it was first registered. */
  age: number;
  kmPerYear: number;
  /** A year of each running part. */
  running: Record<RunningPart, { cents: number; source: PartSource }>;
  /**
   * Registration year by year, from the year ahead on, where it follows the car's age. The last one
   * holds for every year after it. Empty when `running.registration` holds for all of them.
   */
  registrationAhead: readonly number[];
  /** What it will be worth in `years` years, when the person typed it. */
  later: { worth: number; years: number } | null;
  /** What a term deposit pays, in percent a year. */
  depositPercent: number;
  depositTyped: boolean;
  /** What is owed today, and the months that repay it. */
  owed: number;
  debt: readonly DebtMonth[];
}

/**
 * What the car is worth `years` whole years from now.
 *
 * Without a typed worth it loses the typical share for its age each year. With one ("€10,000 in five
 * years") it gets there at one steady rate a year, so it loses more in the first of those years than
 * in the last, as cars do, and from then on it follows the typical shares again. No steady rate ends
 * at nothing, so a car typed as worth nothing falls by the same amount each year instead.
 */
export function worthAfter(car: Car, years: number): number {
  const { later } = car;
  if (years <= 0) return car.worth;
  if (later && years <= later.years) {
    const along = years / later.years;
    return later.worth === 0
      ? Math.round(car.worth * (1 - along))
      : Math.round(car.worth * Math.pow(later.worth / car.worth, along));
  }
  let worth = later ? later.worth : car.worth;
  for (let year = later ? later.years : 0; year < years; year++) {
    worth = Math.round(worth * (1 - valueLostPercent(car.age + year) / 100));
  }
  return worth;
}

/** What is still owed `months` payments from now. */
function owedAfter(car: Car, months: number): number {
  if (months <= 0 || car.debt.length === 0) return months <= 0 ? car.owed : 0;
  return car.debt[Math.min(months, car.debt.length) - 1].left;
}

/** The parts of one year: `year` 0 is the twelve months ahead. Parts that come to nothing stay in. */
export function carYear(car: Car, year = 0): CarPart[] {
  const months = car.debt.slice(year * 12, year * 12 + 12);
  const start = worthAfter(car, year);
  // Only the person's own money in the car could sit in a deposit instead: not what a bank lent.
  const own = Math.max(0, start - owedAfter(car, year * 12));
  const running = RUNNING_PARTS.map((key): CarPart => {
    const { cents, source } = car.running[key];
    const ahead = key === 'registration' ? car.registrationAhead : [];
    return {
      key,
      cents: ahead.length > 0 ? ahead[Math.min(year, ahead.length - 1)] : cents,
      paid: true,
      source,
    };
  });
  return [
    ...running,
    {
      key: 'interest',
      cents: months.reduce((sum, month) => sum + month.interest, 0),
      paid: true,
      source: 'typed',
    },
    {
      key: 'value',
      cents: start - worthAfter(car, year + 1),
      paid: false,
      source: car.later ? 'typed' : 'typical',
    },
    {
      key: 'tied',
      cents: Math.round((own * car.depositPercent) / 100),
      paid: false,
      source: car.depositTyped ? 'typed' : 'typical',
    },
  ];
}

const sumOf = (parts: readonly CarPart[]): number =>
  parts.reduce((sum, part) => sum + part.cents, 0);

/** What the car costs over the next `years` years, in cents. */
export function carOver(car: Car, years: number): number {
  let total = 0;
  for (let year = 0; year < years; year++) total += sumOf(carYear(car, year));
  return total;
}

/** The two readings of the twelve months ahead, in cents. */
export interface CarReadings {
  /** The principal repaid: it leaves the account and stays the person's. */
  kept: number;
  paid: number;
  lost: number;
  /** paid + kept */
  leaves: number;
  /** paid + lost */
  costs: number;
}

export function carReadings(car: Car): CarReadings {
  const parts = carYear(car);
  const kept = car.debt.slice(0, 12).reduce((sum, month) => sum + month.principal, 0);
  const paid = sumOf(parts.filter((part) => part.paid));
  const lost = sumOf(parts.filter((part) => !part.paid));
  return { kept, paid, lost, leaves: paid + kept, costs: paid + lost };
}

/**
 * `total` split over `parts` in whole numbers that add up to it: each part rounded down, then one
 * more to those that lost the most by it (the largest remainder). The earlier part wins a tie.
 * `total` is what the parts' own sum rounds to, up or down.
 */
export function shares(parts: readonly number[], total: number): number[] {
  const whole = parts.map((part) => Math.floor(part));
  const order = parts
    .map((part, index) => ({ index, rest: part - Math.floor(part) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  let left = total - whole.reduce((sum, part) => sum + part, 0);
  for (const { index } of order) {
    if (left <= 0) break;
    whole[index] += 1;
    left -= 1;
  }
  return whole;
}

/** A column of the page: a total, its two groups and its rows, in whole numbers that add up. */
export interface ShownFigures {
  total: number;
  paid: number;
  lost: number;
  parts: Partial<Record<CarPartKey, number>>;
}

function shown(parts: readonly CarPart[], unitCents: number): ShownFigures {
  const groups = [true, false].map((paid) => parts.filter((part) => part.paid === paid));
  const sums = groups.map((group) => sumOf(group) / unitCents);
  const total = Math.round(sums[0] + sums[1]);
  const [paid, lost] = shares(sums, total);
  const rows: ShownFigures['parts'] = {};
  groups.forEach((group, g) => {
    const split = shares(
      group.map((part) => part.cents / unitCents),
      g === 0 ? paid : lost
    );
    group.forEach((part, index) => (rows[part.key] = split[index]));
  });
  return { total, paid, lost, parts: rows };
}

/**
 * The step a kilometre's cost is shown in, in cents: whole cents, and three digits of anything from
 * 1,000 cents on, so that a won or a yen a kilometre reads as well as a cent.
 */
export function kmStep(centsPerKm: number): number {
  if (!(centsPerKm >= 1000)) return 1;
  return Math.pow(10, Math.floor(Math.log10(centsPerKm)) - 2);
}

export interface CarFigures {
  /** The year ahead part by part, without the parts that come to nothing, dearest first. */
  parts: CarPart[];
  /** Whole units of the currency a month, and a year. */
  month: ShownFigures;
  year: ShownFigures;
  /** In steps of `step` cents. */
  km: ShownFigures & { step: number };
}

/** What a page shows of the year ahead: every column's rows make its own heading. */
export function carFigures(car: Car): CarFigures {
  const parts = carYear(car)
    .filter((part) => part.cents > 0)
    .sort((a, b) => b.cents - a.cents);
  const step = kmStep(sumOf(parts) / car.kmPerYear);
  return {
    parts,
    month: shown(parts, 1200),
    year: shown(parts, 100),
    km: { ...shown(parts, car.kmPerYear * step), step },
  };
}
