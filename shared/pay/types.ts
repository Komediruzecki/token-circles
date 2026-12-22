/**
 * What the pay engine (engine.ts) reads and answers. Nothing here names a country: a country is
 * a set of dated `PayRules` and a list of places with their rates (hr.ts, hrTowns.ts).
 *
 * Money is whole cents and rates are whole basis points (15% is 1500), so no sum here ever adds a
 * fraction it cannot hold.
 */

export type Cents = number;
export type BasisPoints = number;

/** Relief on a contribution's base: `full` up to `fullTo`, then half a cent less for each cent, gone at `to`. */
export interface BaseRelief {
  full: Cents;
  fullTo: Cents;
  to: Cents;
}

export interface Contribution {
  /** Names the part on screen: `pillar1`, `pillar2`, `health`. */
  id: string;
  rate: BasisPoints;
  /** The highest monthly base it is charged on; none when it is charged on everything. */
  cap?: Cents;
  relief?: BaseRelief;
}

/** One way of being paid: a salary, or a contract for work. */
export interface PayKindRules {
  /** What comes off the gross, by the scheme the person is in. */
  withheld: Record<PensionScheme, Contribution[]>;
  /** What the employer pays on top of the gross. */
  onTop: Contribution[];
  /** Whether the personal allowance counts here. */
  allowance: boolean;
  /** How many of the tax bands apply, from the lowest. */
  bands: number;
  /** Whether a place's cut comes off this kind's monthly tax. */
  placeCut: boolean;
}

export interface PayRules {
  country: string;
  currency: string;
  year: number;
  kinds: Record<PayKind, PayKindRules>;
  /** Where each tax band ends, by month and by year; the last band has no end. */
  bands: { month: Cents; year: Cents }[];
  allowance: {
    month: Cents;
    /** Tenths of the allowance for the first child, the second and so on. */
    children: number[];
    dependant: number;
    disability: Record<Disability, number>;
  };
  /** What the yearly settlement gives back, as a share of the tax in the lowest band. */
  settlement: Record<AgeGroup, BasisPoints>;
  /** The lowest full-time gross a month. */
  minimumWage: Cents;
  /** True when the highest pension base follows from the published average pay, its order not being out yet. */
  capIsDerived: boolean;
}

export type PayKind = 'salary' | 'contract';
export type PensionScheme = 'both' | 'first';
export type Disability = 'none' | 'partial' | 'full';
export type AgeGroup = 'to25' | 'to30' | 'over30';

/** The rates of the place a person lives in, one for each tax band. */
export interface PlaceRates {
  rates: BasisPoints[];
  /** The share of the monthly tax its residents are let off: 5000 is half. */
  taxCut?: BasisPoints;
}

export interface PayPerson {
  kind: PayKind;
  scheme: PensionScheme;
  children: number;
  /** The person's share of the children's allowance; parents split it as they agree. */
  childShare: BasisPoints;
  dependants: number;
  disability: Disability;
  /** Gross from another employer in the same month: the low-pay relief is judged on the total. */
  otherGross: Cents;
  /** The allowance is used at another employer. */
  allowanceElsewhere: boolean;
  /** The first permanent job: the employer pays nothing on top for a year. */
  firstJob: boolean;
  age: AgeGroup;
  /** Moved back after two years or more abroad. */
  returned: boolean;
}

export interface PayPart {
  id: string;
  amount: Cents;
  rate: BasisPoints;
  /** What it was charged on, after the cap and the relief. */
  base: Cents;
  relief: Cents;
}

export interface PayMonth {
  gross: Cents;
  withheld: PayPart[];
  /** Gross without the contributions. */
  income: Cents;
  allowance: Cents;
  taxable: Cents;
  /** The tax by band, before a place's cut. */
  bands: { rate: BasisPoints; base: Cents; tax: Cents }[];
  taxBeforeCut: Cents;
  tax: Cents;
  net: Cents;
  onTop: PayPart[];
  /** Everything the employer spends. */
  cost: Cents;
}

export interface PayYear {
  income: Cents;
  allowance: Cents;
  taxable: Cents;
  /** The year's tax by the bands alone. */
  taxBeforeRelief: Cents;
  /** What is left of it after the young, returning and place reliefs. */
  due: Cents;
  paid: Cents;
  /** Paid less due: money back when positive, owed when negative. */
  back: Cents;
}
