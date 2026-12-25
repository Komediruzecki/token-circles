/**
 * The typical figures of the Car Costs calculator, and what they add up to at registration.
 *
 * They stand in for what a person has not typed and the app cannot read from their entries. All of
 * them are in `typical.json`, each with its source, the day it is valid from and the day it was
 * checked, so the page can say where a figure comes from and a stale one can be found. They are
 * Croatian prices in euros; a caller with another base currency converts them (./plan.ts).
 *
 * What one registration costs is worked out rather than typical: the inspection station's fees, the
 * yearly fee for public roads, the environment fund's charge and the vehicle tax each have a
 * published rate. The station's fees are published before VAT, and it charges for each charge it
 * collects, which is easy to miss. index.hr printed a total for a 1.6 litre diesel at up to
 * 10,000 km a year when the fees changed in September 2024, and a test holds this sum to it.
 */
import data from './typical.json';
import type { NoteName, SourceName } from './typical.messages';

/** What a car runs on. A plug-in hybrid counts as a hybrid. */
export const CAR_POWERS = ['petrol', 'diesel', 'hybrid', 'electric'] as const;
export type CarPower = (typeof CAR_POWERS)[number];

/**
 * How a figure was come by: read on the page it names, quoted there from someone else, our own
 * arithmetic from the figures its note names, or picked because no source was found.
 */
export type Basis = 'published' | 'secondHand' | 'workedOut' | 'chosen';

/** Where a figure comes from. */
export interface Source {
  /** The day it holds from, YYYY-MM-DD, or null when it has none. */
  from: string | null;
  /** The day it was read there, YYYY-MM-DD. */
  checked: string;
  basis: Basis;
  /** Its words, by their name in typical.messages.ts; null where none was found. */
  source: SourceName | null;
  url: string | null;
  /** And what else there is to say about it. */
  note?: NoteName;
}

export interface TypicalFigure extends Source {
  value: number;
  unit: string;
}

export type TypicalId = keyof typeof data.figures;

/** One typical figure with its source. */
export function typical(id: TypicalId): TypicalFigure {
  return data.figures[id] as TypicalFigure;
}

/** What the five questions start from before anything is typed. */
export const USUAL_CAR = data.usualCar;

/** The cities whose monthly pass has a published price here. */
export const CITIES = ['zagreb', 'split', 'rijeka'] as const;
export type City = (typeof CITIES)[number];

/** How someone without a car gets around in a month, before they say so themselves. */
export const USUAL_MIX = { ...data.usualMix, city: data.usualMix.city as City };

/** What the cars a person compares theirs with start from. */
export const USUAL_OTHERS = data.usualOthers;

/** Where the fee on buying a used car comes from. */
export const USED_CAR_FEE: Source = data.usedCarFee as Source;

/** The fee on buying a used car from a person, in euros. `age` is this year less the car's own. */
export function usedCarFee(powerKw: number, age: number): number {
  const step = data.usedCarFee.steps.find((s) => age <= s.upTo);
  return powerKw * (step?.perKw ?? 0);
}

/** Where the share of its value a car loses each year comes from. */
export const VALUE_LOST: Source = data.valueLost as Source;

/** The share of its value a car loses in the year that starts at `age` whole years. */
export function valueLostPercent(age: number): number {
  const step = data.valueLost.steps.find((s) => s.belowAge === null || age < s.belowAge);
  return step?.percent ?? 0;
}

/** What the car uses for 100 km, and what a litre or a kWh costs, by what it runs on. */
export function energyOf(power: CarPower): { use: TypicalFigure; price: TypicalFigure } {
  if (power === 'electric') {
    return { use: typical('electricUse'), price: typical('electricityPrice') };
  }
  if (power === 'diesel') return { use: typical('dieselUse'), price: typical('dieselPrice') };
  return {
    use: typical(power === 'hybrid' ? 'hybridUse' : 'petrolUse'),
    price: typical('petrolPrice'),
  };
}

/** The charges of one registration, in the order the station asks for them. */
export const REGISTRATION_CHARGES = ['station', 'roadFee', 'environment', 'vehicleTax'] as const;
export type RegistrationCharge = (typeof REGISTRATION_CHARGES)[number];

/** Where a registration charge's rate comes from. */
export function chargeSource(charge: RegistrationCharge): Source {
  return data.registration[charge] as Source;
}

/** What the rates of a registration depend on. */
export interface RegisteredCar {
  power: CarPower;
  engineCc: number;
  powerKw: number;
  /** Grams a km from the registration certificate, when known. */
  co2: number | null;
  registeredYear: number;
  /** Whole years since the first registration. */
  age: number;
  kmPerYear: number;
}

interface Step {
  below?: number;
  upTo?: number | null;
  times: number;
}

/** The multiplier of the first step `value` falls in. */
function timesOf(steps: readonly Step[], value: number): number {
  const step = steps.find((s) =>
    s.below !== undefined ? value < s.below : s.upTo == null || value <= s.upTo
  );
  return step?.times ?? 1;
}

/** Euros to whole cents, reading 15 digits so that 0.145 × 100 is 14.5 and not 14.499…. */
const euroCents = (euros: number): number => Math.round(Number((euros * 100).toPrecision(15)));

/** Whether the environment charge of this car goes by its CO2, and not by its emission class. */
export const goesByCo2 = (car: Pick<RegisteredCar, 'power' | 'registeredYear'>): boolean =>
  (car.power === 'petrol' || car.power === 'diesel') &&
  car.registeredYear >= data.registration.environment.co2FromYear;

/** The environment fund's charge, in cents: base × distance × engine, by the regulation. */
function environmentCents(car: RegisteredCar): number {
  const e = data.registration.environment;
  const engine = (): number => {
    if (car.power === 'electric') return e.electricTimes;
    if (car.power === 'hybrid') return e.hybridTimes;
    if (car.co2 !== null && goesByCo2(car)) return timesOf(e.co2, car.co2);
    const byClass = e.emissionClass.find(
      (c) => c.fromYear === null || car.registeredYear >= c.fromYear
    );
    return (byClass?.times ?? 1) * timesOf(e.engine[car.power], car.engineCc) * e.fuel[car.power];
  };
  return euroCents((e.baseKuna * timesOf(e.distance, car.kmPerYear) * engine()) / e.kunaPerEuro);
}

/** What the station itself charges, VAT included, for collecting `collected` charges. */
function stationCents(power: CarPower, collected: number): number {
  const s = data.registration.station;
  const beforeVat =
    s.inspection +
    s.emissions[power] +
    s.documents +
    s.collectingEach * collected +
    s.certifying +
    s.forms;
  return euroCents(beforeVat * (1 + s.vatPercent / 100));
}

function roadFeeCents(car: RegisteredCar): number {
  const r = data.registration.roadFee;
  if (car.power === 'electric') return euroCents(r.electric);
  const step = r.steps.find((s) => s.upToCc === null || car.engineCc <= s.upToCc);
  return euroCents(step?.amount ?? 0);
}

function vehicleTaxCents(car: RegisteredCar): number {
  const t = data.registration.vehicleTax;
  const age = t.ages.findIndex((limit) => car.age < limit);
  if (age === -1) return 0;
  const step = t.steps.find((s) => s.upToKw === null || car.powerKw <= s.upToKw);
  return euroCents(step?.amounts[age] ?? 0);
}

/** One year's registration in euro cents, charge by charge. */
export function registrationCents(car: RegisteredCar): Record<RegistrationCharge, number> {
  const roadFee = roadFeeCents(car);
  const environment = environmentCents(car);
  const collected = [roadFee, environment].filter((cents) => cents > 0).length;
  return {
    station: stationCents(car.power, collected),
    roadFee,
    environment,
    vehicleTax: vehicleTaxCents(car),
  };
}
