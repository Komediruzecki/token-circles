/**
 * What a person typed on What if and Afford: how they would get around without the car, the cars
 * they compare theirs with, and their pay.
 *
 * It is saved with the car (./plan.ts) and by its rules: null for what nobody typed, a refusal at
 * its field for what does not fit. The arithmetic is ./whatIf.ts.
 */
import { asRecord } from '../fieldReaders';
import { CITIES } from './typical';
import type { City } from './typical';
import type { NumberRule } from './plan';

/** A car thought about. What is null is as the page starts it, or as the person's own car. */
export interface OtherCar {
  price: number | null;
  registeredYear: number | null;
  kmPerYear: number | null;
  /** A year of it. */
  insurance: number | null;
  /** Litres, or kWh for an electric car, for 100 km. */
  use: number | null;
  energyPrice: number | null;
  /** Paid at once; the rest of the price is a loan. */
  down: number | null;
  loanYears: number | null;
  loanRate: number | null;
}

export interface WhatIfPlan {
  /** Monthly passes. */
  passes: number | null;
  /** The city whose pass it is; a typed price stands in front of it. */
  passCity: City | null;
  passPrice: number | null;
  /** Kilometres by taxi a month. */
  taxiKm: number | null;
  /** A taxi's price a kilometre, and what each ride starts at. */
  taxiPrice: number | null;
  taxiStart: number | null;
  /** Days with a rented car a month, and what one costs. */
  rentDays: number | null;
  rentPrice: number | null;
  /** The distance a year under Drive less. */
  lessKm: number | null;
  /** Net pay a month. */
  pay: number | null;
  cheaper: OtherCar;
  electric: OtherCar;
  /** The one on Afford. */
  another: OtherCar;
}

export const OTHER_CARS = ['cheaper', 'electric', 'another'] as const;
export type OtherCarKey = (typeof OTHER_CARS)[number];

export type WhatIfNumber = Exclude<keyof WhatIfPlan, OtherCarKey | 'passCity'>;

/** The most of each a stepper goes to. */
export const MOST = { passes: 10, taxiKm: 2_000, rentDays: 31 } as const;

export interface WhatIfRules {
  numbers: Record<WhatIfNumber, NumberRule>;
  car: Record<keyof OtherCar, NumberRule>;
  city: string;
}

/** Reads what was typed. `number` marks a field that does not fit and answers null for it. */
export function readWhatIf(
  raw: unknown,
  rules: WhatIfRules,
  number: (field: string, value: unknown, rule: NumberRule) => number | null,
  mark: (field: string, message: string) => void
): WhatIfPlan {
  const body = asRecord(raw);
  const read = <Key extends string>(
    from: Record<string, unknown>,
    fields: Record<Key, NumberRule>,
    within: string
  ) =>
    Object.fromEntries(
      Object.entries<NumberRule>(fields).map(([field, rule]) => [
        field,
        number(`${within}${field}`, from[field], rule),
      ])
    ) as Record<Key, number | null>;
  const other = (key: OtherCarKey): OtherCar =>
    read(asRecord(body[key]), rules.car, `whatIf.${key}.`);

  const passCity = CITIES.find((city) => city === body.passCity) ?? null;
  if (body.passCity !== undefined && body.passCity !== null && passCity === null) {
    mark('whatIf.passCity', rules.city);
  }
  return {
    ...read(body, rules.numbers, 'whatIf.'),
    passCity,
    cheaper: other('cheaper'),
    electric: other('electric'),
    another: other('another'),
  };
}
