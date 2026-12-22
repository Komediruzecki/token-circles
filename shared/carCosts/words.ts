/**
 * What a name says about a car: the category "Fuel", the bill "Car insurance", the payee "Example
 * Petrol". It only suggests: nothing it finds counts until the person says so on the page.
 *
 * English and Croatian, the languages people's categories and statements come in here. A word that
 * can mean something else needs a car beside it ("Insurance" does not, "Car insurance" does), and a
 * word that is one of two things is asked about: gas heats a home or drives a car, and a garage
 * parks one or repairs it.
 */
import { normalizeMerchantText } from '../payeeText';
import type { RunningPart } from './model';

/** Asked about, as the word alone does not say. */
export type Doubt = 'gas' | 'garage';

/** Getting around without the person's own car: it is offered to a comparison, not to the car. */
export type NotTheCar = 'transit';

/** An entry under a category about cars that may buy the car instead of running it (./entries.ts). */
export type Buying = 'installment' | 'price';

export type Seen = RunningPart | Doubt | NotTheCar | Buying;

/** A category about cars, or about getting around, that says no more than that. */
export type Broad = 'car' | 'transport';

const CAR =
  /\b(cars?|auto|auta|automobil\w*|vozil\w*|(motor )?vehicles?|autoservis\w*|autoosiguranj\w*)\b/;

// Rides first: "Uber" is a ride and "Uber Eats" is dinner, and "Transport pass" is no category word.
const TRANSIT =
  /\b(zet|hzpp|hz putnicki|(javni|putnicki) prijevoz|public transport\w*|transit|(transport|travel|bus|train|tram|city|monthly) pass|bus|buses|autobus\w*|tram|tramvaj\w*|metro|subway|trains?|railways?|vlak\w*|taxi|taksi|flix ?bus|flixtrain)\b/;
/** Somebody else's car, whatever else its name says. */
const RENTED =
  /\b(rent ?a ?car|(car|vehicle|auto) (rental|hire|sharing)|(rental|hire) cars?|najam (auta|automobila|vozila))\b/;
const RIDES = /\b(uber|bolt|lyft)\b(?! (eats|food|market))/;

const ENERGY =
  /\b(fuel|petrol|gasoline|diesel|benzin\w*|goriv\w*|autoplin|(car|ev|vehicle) charging|punionic\w*|(gas|petrol|filling|service) station)\b/;
/** Petrol stations by name, as a statement writes them. */
const STATIONS = /^ina\b|\b(ina bp|ina benz\w*|lukoil|crodux|tifon|shell|omv|esso|aral|circle k)\b/;
const PARKING = /\b(parking|zagrebparking|parkiral\w*|car park)\b/;
const TOLLS = /\b(tolls?|cestarin\w*|autocest\w*|enc|vinjet\w*|vignettes?|motorways?|bina istra)\b/;
const TYRES = /\b(tyres?|car tires?|vulkanizer\w*|autogum\w*|(ljetne|zimske|auto) gume)\b/;
const SERVICE =
  /\b(autoservis\w*|automehanic\w*|mehanicar\w*|(car|auto) (mechanic|repairs?|service|servis|wash|parts|dijelovi)|autodijelov\w*|autopraonic\w*)\b/;
const REPAIR = /\b(service|servis\w*|repairs?|maintenance|odrzavanj\w*|popravak|popravci)\b/;
const INSURANCE = /\b(insurance|osiguranj\w*|polic[ae]|policy)\b/;
const CAR_INSURANCE = /\b(kasko|autoodgovornost\w*|autoosiguranj\w*|motor insurance)\b/;
const REGISTRATION = /\b(registration|registracij\w*)\b/;
const INSPECTION = /\b(tehnicki pregled|vehicle inspection|vehicle registration|cvh)\b/;
const GAS = /\b(gas|plin)\b/;
const GARAGE = /\b(garages?|garaz\w*)\b/;
const TRANSPORT = /\b(transport\w*|prijevoz\w*|commut\w*)\b/;
const LOAN = /\b(loan|kredit\w*|leasing|lease|zajam)\b/;
/** What a policy or a set of tyres can be paid in as well, so it speaks last. */
const INSTALLMENT = /\b(rat[au]|otplat\w*|instal?lments?)\b/;

/**
 * What `name` pays for, when it says so. `aboutCars` is for a name whose category is about cars, so
 * that "Insurance" in the category Car is the car's.
 */
export function whatItPays(name: string, aboutCars = false): Seen | null {
  const text = normalizeMerchantText(name);
  const car = aboutCars || CAR.test(text);
  if (LOAN.test(text)) return null;
  if (RENTED.test(text)) return 'transit';
  if (CAR_INSURANCE.test(text) || (car && INSURANCE.test(text))) return 'insurance';
  if (INSPECTION.test(text) || (car && REGISTRATION.test(text))) return 'registration';
  if (TYRES.test(text)) return 'tyres';
  if (TOLLS.test(text)) return 'tolls';
  if (PARKING.test(text)) return 'parking';
  if (SERVICE.test(text) || (car && REPAIR.test(text))) return 'service';
  if (ENERGY.test(text) || STATIONS.test(text) || (car && GAS.test(text))) return 'energy';
  if (TRANSIT.test(text) || RIDES.test(text)) return 'transit';
  if (GARAGE.test(text)) return 'garage';
  // "Gas" by itself. "City Gas Supply" is a utility, and a payee who sells gas to homes.
  return GAS.test(text) && text.split(' ').length <= 2 ? 'gas' : null;
}

/** A category that is about cars or getting around and holds a bit of everything. */
export function broadCategory(name: string): Broad | null {
  const text = normalizeMerchantText(name);
  if (LOAN.test(text) || whatItPays(name) !== null) return null;
  if (CAR.test(text)) return 'car';
  return TRANSPORT.test(text) ? 'transport' : null;
}

/** Whether a payee or a description names a loan, a lease or an installment of something. */
export function namesAnInstallment(name: string): boolean {
  const text = normalizeMerchantText(name);
  return LOAN.test(text) || INSTALLMENT.test(text);
}

/** Whether a loan's name says it bought a car. */
export function namesACarLoan(name: string): boolean {
  const text = normalizeMerchantText(name);
  return CAR.test(text) || /\bleasing\b/.test(text);
}
