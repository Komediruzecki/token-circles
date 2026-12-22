/**
 * What a person typed about their car: its saved shape, the checks a save goes through, and the car
 * the model works with (./model.ts).
 *
 * A field nobody typed is null and stays null when it is saved, so the page can tell a typed figure
 * from a typical one, and a newer typical figure reaches everyone who never typed over it.
 *
 * The plan is a setting of one profile, `car_costs` (./../profileSettings.ts), in the person's base
 * currency. It holds a list, so that a second car needs no other shape, though the page shows one.
 *
 * What moves with time carries the day it was typed. A debt is read as it stands today, with the
 * payments since that day behind it, and one that is repaid is nothing owed. What the car is worth
 * keeps its number, with its day beside it, for the person to type again.
 *
 * Saving checks every value and refuses what does not fit at its field, in words. Reading a stored
 * plan uses the same rules and leaves a field that does not fit unset, so that a row another version
 * wrote still opens. Both run in the Worker and in the browser.
 */
import { addCalendarMonths } from '../calendarMonths';
import { asNumber, asRecord, isBlank, MONEY_MAX, readDate } from '../fieldReaders';
import { amortizeLoan, roundToCent } from '../loanSchedule';
import { convertWithStaticRates } from '../transactionPageRequest';
import { PICK_KINDS } from './entries';
import { RUNNING_PARTS } from './model';
import { CAR_POWERS, energyOf, registrationCents, typical, USUAL_CAR } from './typical';
import { MOST, readWhatIf } from './whatIfPlan';
import type { Checked, FieldErrors } from '../refusal';
import type { CarPick, FoundCosts, PickPart } from './entries';
import type { Car, DebtMonth, PartSource, RunningPart } from './model';
import type { CarPower, RegisteredCar } from './typical';
import type { WhatIfPlan, WhatIfRules } from './whatIfPlan';

/** An amount a person pays each month or each year. */
export interface TypedAmount {
  amount: number;
  per: 'month' | 'year';
}

/** Money still owed on the car, repaid in equal installments. */
export interface TypedDebt {
  amount: number;
  /** Percent a year. */
  rate: number;
  /** Payments left. */
  months: number;
  /** The day the three stood like this: the next payment is a month after it. */
  on: string;
}

export interface CarPlan {
  /** Empty for a car without a name. */
  name: string;
  worth: number | null;
  /** The day `worth` was typed; null when it was not. */
  worthOn: string | null;
  registeredYear: number | null;
  kmPerYear: number | null;
  power: CarPower | null;
  /** null when nothing is owed. */
  owed: TypedDebt | null;
  /** Litres, or kWh for an electric car, for 100 km. */
  use: number | null;
  /** A litre's price, or a kWh's. */
  energyPrice: number | null;
  engineCc: number | null;
  powerKw: number | null;
  co2: number | null;
  /** What it will be worth in some years. */
  later: { worth: number; years: number } | null;
  /** What a term deposit pays, in percent a year. 0 leaves the money tied up out. */
  depositRate: number | null;
  /** The parts whose cost was typed. */
  costs: Partial<Record<RunningPart, TypedAmount>>;
  /** What the person decided about their own entries, bills and loans (./entries.ts). */
  picks: CarPick[];
  /** What they typed on What if and Afford (./whatIfPlan.ts). */
  whatIf: WhatIfPlan;
}

export interface CarCosts {
  cars: CarPlan[];
}

/** The most cars one profile keeps. */
export const MAX_CARS = 10;
export const MAX_NAME = 40;
/** The most entries, bills and loans one car keeps a decision about. */
export const MAX_PICKS = 300;
/** The longest payee key a pick names. */
const MAX_KEY = 200;

/** The words for each refusal. A form shows them under the field; a summary joins them. */
export const CAR_COSTS_MESSAGES = {
  cars: `Send a list of up to ${MAX_CARS} cars.`,
  name: `Use a name of up to ${MAX_NAME} letters.`,
  worth: 'Enter what the car would sell for today, like 9500, or 0.',
  registeredYear: 'Enter the year it was first registered, like 2018.',
  kmPerYear: 'Enter the kilometres a year, from 100 to 500000, like 12000.',
  power: 'Choose petrol, diesel, hybrid or electric.',
  owedAmount: 'Enter what is still owed, more than zero, like 4000.',
  owedRate: 'Enter the yearly rate from 0 to 50 percent, like 5.4.',
  owedMonths: 'Enter how many payments are left, from 1 to 600.',
  use: 'Enter what it uses for 100 km, from 0.1 to 100, like 6.5.',
  energyPrice: 'Enter the price of a litre or a kWh, more than zero, like 1.56.',
  engineCc: 'Enter the engine size in cubic centimetres, like 1500.',
  powerKw: 'Enter the engine power in kilowatts, like 77.',
  co2: 'Enter the CO2 in grams a kilometre, from 0 to 1000, like 125.',
  laterWorth: 'Enter what it will be worth then: 0 or more, and not above what it is worth today.',
  laterYears: 'Enter in how many years, from 1 to 20.',
  depositRate: 'Enter the yearly interest from 0 to 50 percent, like 1.55.',
  cost: 'Enter the amount as a number of zero or more, like 40.',
  per: 'Choose a month or a year.',
  picks: `Send a list of up to ${MAX_PICKS} choices, each with what it is and what it pays for.`,
  price: 'Enter what it costs to buy, more than zero, like 12000.',
  down: 'Enter what you would pay at once, like 2400, or 0.',
  loanYears: 'Choose a loan of 1 to 10 years.',
  times: 'Enter a whole number, like 2.',
  passCity: 'Choose Zagreb, Split or Rijeka, or enter a price.',
  pay: 'Enter your net pay a month, more than zero, like 1345.',
  cents: 'Use at most two decimal places, like 2.75.',
  day: 'Enter the day as year, month and day, like 2026-12-22.',
} as const;

const M = CAR_COSTS_MESSAGES;

export interface NumberRule {
  min: number;
  max: number;
  /** Above `min`, not at it. */
  aboveMin?: boolean;
  /** Decimal places; 2 when absent. */
  decimals?: number;
  message: string;
}

const MOST_MONEY = MONEY_MAX - 0.01;

const WORTH: NumberRule = { min: 0, max: MOST_MONEY, message: M.worth };
const KM: NumberRule = { min: 100, max: 500_000, decimals: 0, message: M.kmPerYear };
const USE: NumberRule = { min: 0.1, max: 100, message: M.use };
// A pump prices a litre to a tenth of a cent, and a kWh costs a few of them.
const PRICE: NumberRule = {
  min: 0,
  max: 1_000_000,
  aboveMin: true,
  decimals: 4,
  message: M.energyPrice,
};
const ENGINE: NumberRule = { min: 50, max: 10_000, decimals: 0, message: M.engineCc };
const POWER_KW: NumberRule = { min: 1, max: 2_000, decimals: 0, message: M.powerKw };
const CO2: NumberRule = { min: 0, max: 1_000, decimals: 0, message: M.co2 };
const DEPOSIT: NumberRule = { min: 0, max: 50, message: M.depositRate };
const OWED: NumberRule = { min: 0, max: MOST_MONEY, aboveMin: true, message: M.owedAmount };
const OWED_RATE: NumberRule = { min: 0, max: 50, message: M.owedRate };
const OWED_MONTHS: NumberRule = { min: 1, max: 600, decimals: 0, message: M.owedMonths };
const LATER_YEARS: NumberRule = { min: 1, max: 20, decimals: 0, message: M.laterYears };
const COST: NumberRule = { min: 0, max: MOST_MONEY, message: M.cost };

const yearRule = (today: string): NumberRule => ({
  min: 1900,
  max: yearOf(today),
  decimals: 0,
  message: M.registeredYear,
});

const upTo = (max: number): NumberRule => ({ min: 0, max, decimals: 0, message: M.times });

const whatIfRules = (today: string): WhatIfRules => ({
  numbers: {
    passes: upTo(MOST.passes),
    passPrice: COST,
    taxiKm: upTo(MOST.taxiKm),
    taxiPrice: COST,
    taxiStart: COST,
    rentDays: upTo(MOST.rentDays),
    rentPrice: COST,
    lessKm: KM,
    pay: { min: 0, max: MOST_MONEY, aboveMin: true, message: M.pay },
  },
  car: {
    price: { min: 0, max: MOST_MONEY, aboveMin: true, message: M.price },
    registeredYear: yearRule(today),
    kmPerYear: KM,
    insurance: COST,
    use: USE,
    energyPrice: PRICE,
    down: { min: 0, max: MOST_MONEY, message: M.down },
    loanYears: { min: 1, max: 10, decimals: 0, message: M.loanYears },
    loanRate: OWED_RATE,
  },
  city: M.passCity,
});

const cents = (amount: number): number => Math.round(roundToCent(amount) * 100);

/**
 * The payments of a typed debt that are still ahead of `today`, and what is owed before them: an
 * annuity to the cent from the day it was typed, as a bank's plan has it.
 */
function debtAhead(
  debt: TypedDebt,
  today: string
): { owed: number; on: string; months: DebtMonth[] } {
  const { rows } = amortizeLoan({
    principal: debt.amount,
    interest_rate: debt.rate,
    start_date: addCalendarMonths(debt.on, 1),
    term_months: debt.months,
    bank_rounding: true,
  });
  const next = rows.findIndex((row) => row.date > today);
  const behind = next === -1 ? rows.length : next;
  const last = behind === 0 ? null : rows[behind - 1];
  return {
    owed: last ? cents(last.balance) : cents(debt.amount),
    on: last ? last.date : debt.on,
    months: rows.slice(behind).map((row) => ({
      interest: cents(row.interest),
      principal: cents(row.principal),
      left: cents(row.balance),
    })),
  };
}

/** A typed debt as it stands on `today`, or null once it is repaid. */
function debtOn(debt: TypedDebt, today: string): TypedDebt | null {
  const { owed, on, months } = debtAhead(debt, today);
  return months.length > 0 && owed > 0
    ? { amount: owed / 100, rate: debt.rate, months: months.length, on }
    : null;
}

const yearOf = (today: string): number => Number(today.slice(0, 4));

const SEEN = [
  ...RUNNING_PARTS,
  'gas',
  'garage',
  'station',
  'transit',
  'installment',
  'price',
] as const;

/** One decision about an entry, a bill or a loan; null for one that says nothing. */
function readPick(raw: unknown): CarPick | null {
  const { from, id, part } = asRecord(raw);
  const kind = PICK_KINDS.find((known) => known === from);
  const pays: PickPart | undefined =
    part === null || part === undefined
      ? null
      : part === 'loan'
        ? 'loan'
        : RUNNING_PARTS.find((known) => known === part);
  if (kind === undefined || pays === undefined) return null;
  // A loan is the car's loan or not the car's, and nothing else is a loan.
  if (pays !== null && (pays === 'loan') !== (kind === 'loan')) return null;
  if (kind === 'payee' || kind === 'seen') {
    const known = kind === 'payee' || SEEN.some((word) => word === id);
    return typeof id === 'string' && id !== '' && id.length <= MAX_KEY && known
      ? { from: kind, id, part: pays }
      : null;
  }
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? { from: kind, id, part: pays }
    : null;
}

/** Reads one plan, marking each field that does not fit. A marked field is left unset. */
function readPlan(
  raw: unknown,
  today: string,
  mark: (field: string, message: string) => void
): CarPlan {
  const body = asRecord(raw);

  const number = (field: string, value: unknown, rule: NumberRule): number | null => {
    if (isBlank(value)) return null;
    const read = asNumber(value);
    const refuse = (message: string): null => {
      mark(field, message);
      return null;
    };
    if (read === null || read < rule.min || read > rule.max) return refuse(rule.message);
    if (rule.aboveMin && read === rule.min) return refuse(rule.message);
    const decimals = rule.decimals ?? 2;
    if (Number(read.toFixed(decimals)) !== read) {
      return refuse(decimals === 2 ? M.cents : rule.message);
    }
    return read;
  };
  /** A number its group cannot do without: `owed` without a rate says nothing. */
  const needed = (field: string, value: unknown, rule: NumberRule): number | null => {
    if (!isBlank(value)) return number(field, value, rule);
    mark(field, rule.message);
    return null;
  };
  /** The day something was typed. One that has not come yet, or none, is today. */
  const day = (field: string, value: unknown): string => {
    const read = readDate(value, M.day);
    if ('error' in read) mark(field, read.error);
    return 'error' in read || read.value === null || read.value > today ? today : read.value;
  };

  const text = body.name;
  const name = typeof text === 'string' ? text.trim() : '';
  const nameFits = isBlank(text) || (typeof text === 'string' && name.length <= MAX_NAME);
  if (!nameFits) mark('name', M.name);

  const power = isBlank(body.power)
    ? null
    : (CAR_POWERS.find((known) => known === body.power) ?? null);
  if (!isBlank(body.power) && power === null) mark('power', M.power);

  const worth = number('worth', body.worth, WORTH);

  let owed: TypedDebt | null = null;
  if (!isBlank(body.owed)) {
    const debt = asRecord(body.owed);
    const amount = needed('owed.amount', debt.amount, OWED);
    const rate = needed('owed.rate', debt.rate, OWED_RATE);
    const months = needed('owed.months', debt.months, OWED_MONTHS);
    const on = day('owed.on', debt.on);
    if (amount !== null && rate !== null && months !== null) {
      owed = debtOn({ amount, rate, months, on }, today);
    }
  }

  let later: CarPlan['later'] = null;
  if (!isBlank(body.later)) {
    const then = asRecord(body.later);
    // It is compared with what the car is worth today, so that has to be typed too.
    if (worth === null) mark('worth', M.worth);
    const laterWorth = needed('later.worth', then.worth, {
      min: 0,
      max: worth ?? MOST_MONEY,
      message: M.laterWorth,
    });
    const years = needed('later.years', then.years, LATER_YEARS);
    if (worth !== null && laterWorth !== null && years !== null)
      later = { worth: laterWorth, years };
  }

  const costs: CarPlan['costs'] = {};
  const typed = asRecord(body.costs);
  for (const part of RUNNING_PARTS) {
    if (isBlank(typed[part])) continue;
    const cost = asRecord(typed[part]);
    const amount = needed(`costs.${part}.amount`, cost.amount, COST);
    const per = cost.per === 'month' || cost.per === 'year' ? cost.per : null;
    if (per === null) mark(`costs.${part}.per`, M.per);
    if (amount !== null && per !== null) costs[part] = { amount, per };
  }

  const picks: CarPick[] = [];
  if (!isBlank(body.picks)) {
    const list = Array.isArray(body.picks) ? (body.picks as unknown[]) : null;
    if (list === null || list.length > MAX_PICKS) mark('picks', M.picks);
    for (const one of (list ?? []).slice(0, MAX_PICKS)) {
      const pick = readPick(one);
      if (pick === null) mark('picks', M.picks);
      else if (!picks.some((had) => had.from === pick.from && had.id === pick.id)) picks.push(pick);
    }
  }

  return {
    name: nameFits ? name : '',
    worth,
    worthOn: worth === null ? null : day('worthOn', body.worthOn),
    registeredYear: number('registeredYear', body.registeredYear, yearRule(today)),
    kmPerYear: number('kmPerYear', body.kmPerYear, KM),
    power,
    owed,
    use: number('use', body.use, USE),
    energyPrice: number('energyPrice', body.energyPrice, PRICE),
    engineCc: number('engineCc', body.engineCc, ENGINE),
    powerKw: number('powerKw', body.powerKw, POWER_KW),
    co2: number('co2', body.co2, CO2),
    later,
    depositRate: number('depositRate', body.depositRate, DEPOSIT),
    costs,
    picks,
    whatIf: readWhatIf(body.whatIf, whatIfRules(today), number, mark),
  };
}

/** A car nobody has typed anything about. */
export const emptyCarPlan = (): CarPlan => readPlan({}, '9999-12-31', () => undefined);

/**
 * Cars to save, or why not, field by field: `cars.0.worth`. `today` is the person's date: a car is
 * not first registered next year.
 */
export function checkCarCosts(body: unknown, today: string): Checked<CarCosts> {
  const raw = asRecord(body).cars;
  if (!Array.isArray(raw) || raw.length > MAX_CARS) return { ok: false, fields: { cars: M.cars } };
  const fields: FieldErrors = {};
  const cars = raw.map((car, index) =>
    readPlan(car, today, (field, message) => {
      fields[`cars.${index}.${field}`] = message;
    })
  );
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { cars } };
}

/**
 * The saved cars, from a `car_costs` row: JSON text on the Worker, an object in the browser. What
 * cannot be read is left out, and a row that is not one of ours has no cars.
 */
export function savedCarCosts(value: unknown, today: string): CarCosts {
  let stored = value;
  if (typeof stored === 'string') {
    try {
      stored = JSON.parse(stored) as unknown;
    } catch {
      return { cars: [] };
    }
  }
  const raw = asRecord(stored).cars;
  if (!Array.isArray(raw)) return { cars: [] };
  return {
    cars: raw.slice(0, MAX_CARS).map((car) => readPlan(car, today, () => undefined)),
  };
}

/** A round figure for one nobody typed: two digits of it, "$8,700" and not "$8,696". */
const rounded = (amount: number): number => Number(amount.toPrecision(2));

/**
 * A stored `car_costs` value with its categories, bills and loans under the ids `moved` gives them
 * (old id to new), for a restore that gives them new ones, as the Worker's does. A decision about
 * one the backup does not carry is left out. A value that cannot be read comes back as it was.
 */
export function withPicksMoved(
  stored: unknown,
  moved: Record<'category' | 'bill' | 'loan', ReadonlyMap<number, number>>
): unknown {
  let value = stored;
  if (typeof stored === 'string') {
    try {
      value = JSON.parse(stored) as unknown;
    } catch {
      return stored;
    }
  }
  const { cars } = asRecord(value);
  if (!Array.isArray(cars)) return stored;
  const next = {
    ...asRecord(value),
    cars: cars.map((car: unknown) => {
      const plan = asRecord(car);
      if (!Array.isArray(plan.picks)) return car;
      const picks = plan.picks.flatMap((raw: unknown) => {
        const pick = readPick(raw);
        if (pick === null) return [];
        if (pick.from === 'payee' || pick.from === 'seen') return [pick];
        const map = moved[pick.from === 'rest' ? 'category' : pick.from];
        const id = map.get(Number(pick.id));
        return id === undefined ? [] : [{ ...pick, id }];
      });
      return { ...plan, picks };
    }),
  };
  return typeof stored === 'string' ? JSON.stringify(next) : next;
}

/**
 * What the car's registration depends on, with the usual car standing in for what was not typed.
 * `today` is the person's date.
 */
export function registeredCar(plan: CarPlan, today: string): RegisteredCar {
  const power = plan.power ?? 'petrol';
  const registeredYear = plan.registeredYear ?? yearOf(today) - USUAL_CAR.ageYears;
  return {
    power,
    engineCc: plan.engineCc ?? USUAL_CAR.engineCc,
    powerKw: plan.powerKw ?? (power === 'electric' ? USUAL_CAR.electricPowerKw : USUAL_CAR.powerKw),
    co2: plan.co2,
    registeredYear,
    age: Math.max(0, yearOf(today) - registeredYear),
    kmPerYear: plan.kmPerYear ?? USUAL_CAR.kmPerYear,
  };
}

/** Years of registration worked out ahead: past the last age the vehicle tax changes at. */
const YEARS_AHEAD = 11;

/**
 * The car the model works with: what was typed, then what the person's own entries, bills and loan
 * came to (`found`, ./entries.ts), and the typical figure for the rest. `today` is the person's date
 * and `currency` their base currency; the typical figures are euros, converted at the app's
 * approximate rates. For a currency those lack, a part with neither is missing.
 */
export function carFromPlan(
  plan: CarPlan,
  today: string,
  currency: string,
  found?: Pick<FoundCosts, 'running' | 'loan'>
): Car {
  const registered = registeredCar(plan, today);
  const { power, kmPerYear, age } = registered;
  const perEuro = convertWithStaticRates(1, 'EUR', currency);
  const fromEuro = (euroCents: number): number | null =>
    perEuro === null ? null : Math.round(euroCents * perEuro);

  const energy = energyOf(power);
  const price = plan.energyPrice ?? (perEuro === null ? null : energy.price.value * perEuro);
  const use = plan.use ?? energy.use.value;
  const registration = Array.from({ length: YEARS_AHEAD }, (_, year) => {
    const charges = registrationCents({ ...registered, age: age + year });
    return fromEuro(Object.values(charges).reduce((sum, charge) => sum + charge, 0));
  });

  /** A year of each part when it is not typed, in cents; null when there is no figure for it. */
  const usual: Record<RunningPart, number | null> = {
    energy: price === null ? null : Math.round(((kmPerYear * use) / 100) * price * 100),
    insurance: fromEuro(typical('compulsoryInsurance').value * 100),
    registration: registration[0],
    service: fromEuro(kmPerYear * typical('service').value * 100),
    tyres: fromEuro(kmPerYear * typical('tyres').value * 100),
    parking: null,
    tolls: null,
  };
  const running = Object.fromEntries(
    RUNNING_PARTS.map((part) => {
      const cost = plan.costs[part];
      if (cost) {
        const year = cents(cost.amount) * (cost.per === 'month' ? 12 : 1);
        return [part, { cents: year, source: 'typed' }];
      }
      const own = found?.running[part];
      if (own) return [part, own];
      const year = usual[part];
      if (year === null) return [part, { cents: 0, source: 'missing' }];
      // The car's own use at a typed price is the person's figure, not a typical one.
      const typed = part === 'energy' && plan.use !== null && plan.energyPrice !== null;
      return [part, { cents: year, source: typed ? 'typed' : 'typical' }];
    })
  ) as Record<RunningPart, { cents: number; source: PartSource }>;

  const worth = cents(plan.worth ?? rounded(USUAL_CAR.worth * (perEuro ?? 0)));
  const debt = plan.owed ? debtAhead(plan.owed, today) : null;
  return {
    worth,
    age,
    kmPerYear,
    running,
    registrationAhead:
      running.registration.source === 'typical' ? registration.map((year) => year ?? 0) : [],
    later:
      plan.later && worth > 0 ? { worth: cents(plan.later.worth), years: plan.later.years } : null,
    depositPercent: plan.depositRate ?? typical('depositRate').value,
    depositTyped: plan.depositRate !== null,
    // A typed debt wins over a loan ticked in the list.
    owed: debt ? debt.owed : (found?.loan?.owed ?? 0),
    debt: debt ? debt.months : (found?.loan?.debt ?? []),
  };
}
