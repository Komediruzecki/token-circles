/** Where each typical figure comes from, by the names typical.json gives its sources and notes. */
import { defineCopy, select } from '../i18n/copy';

const EN = {
  source: select({
    nafta: 'From nafta.hr, the regulated prices.',
    eurostat: 'From euenergyprices.eu, quoting Eurostat for the first half of 2026.',
    workedExample: 'From tonivitali.com, a worked example.',
    fromWorkedExample: 'Worked out from tonivitali.com, a worked example.',
    adac: "Worked out from ADAC's consumption tests.",
    insuranceBureau: 'From top7.hr, quoting the Croatian Insurance Bureau for 2024.',
    tyreShops: 'Worked out from shop prices on jeftinije.hr.',
    centralBank: "From informator.hr, the central bank's averages for October 2026.",
    zagrebTickets: 'From zet.hr, the ticket prices.',
    splitTickets: 'From promet-split.hr, the price list.',
    rijekaTickets: 'From autotrolej.hr, the ticket prices.',
    numbeo: 'From total-croatia-news.com, quoting prices people sent to Numbeo.',
    statistics: 'From the Croatian Bureau of Statistics, for June 2026.',
    usedCarFee: 'From Tax Administration, the fee on a used car bought in Croatia.',
    labourStatistics: 'Worked out from US Bureau of Labor Statistics, cars sold from 1996 to 2022.',
    stationFees: 'From Official Gazette 105/2024 and 155/2022, fees at inspection stations.',
    roadFee: 'From Official Gazette 155/2025, the yearly fee for public roads.',
    environmentCharge:
      "From Official Gazette 114/2014, 147/2014 and 2/2021, the environment fund's charge.",
    vehicleTax: 'From Tax Administration, the yearly tax on road vehicles.',
  }),
  // Where typical.json names none.
  noSource: 'A round figure: no published one was found.',
  note: select({
    chargingAtHome:
      'Charging at home, taxes included. Public chargers cost two to four times as much.',
    petrolUse:
      'No average for Croatia was found. Cars in Germany average 7.4 litres, petrol and diesel together.',
    electricUse:
      '16.5 to 17.4 for compact cars and 19.2 across 30 newer models, charging losses included.',
    compulsoryOnly: 'Compulsory insurance only.',
    serviceYear: '€600 a year at 15,000 km.',
    twoSets: 'Two sets of about €300 over 60,000 km.',
    newDeposits: 'New household term deposits of up to a year.',
    anyLoan: 'Household loans without a set purpose, not car loans.',
    zagrebYear: '461.88 when paid for a year.',
    splitCity: 'Inside the city. 45 to 100 beyond it.',
    rijekaZone: 'Zone 1. The page has no date.',
    zagreb: 'Zagreb.',
    median:
      'The median net pay: half of the people employed get less, half more. The average is 1,555.',
    usedCarFee:
      'Euros a kW, by this year less the year it was made. None is due on a car a dealer sells with VAT in its price. The page says nothing of electric cars, and has no date.',
    valueLost:
      'Within 1.4 points of the published curve in each of the first ten years. No curve for Croatia was found.',
    stationFees:
      'Before VAT, which is added. Collecting is charged once for each charge collected, but not for the vehicle tax.',
    roadFee: 'Follows inflation from 1 March 2027.',
    environmentCharge:
      'In kuna, at the fixed 7.5345 for a euro. Without a CO2 figure the engine, the fuel and the emission class decide, as the regulation says; the class is taken from the year of first registration.',
    vehicleTax: 'By engine power and age. Nothing from ten years on.',
  }),
  checked: 'Checked {date}.',
  asOf: 'As of {from}, checked {date}.',
} as const;

export type TypicalMessages = typeof EN;
export const TYPICAL = /* @__PURE__ */ defineCopy('i18n:typicalCosts', EN);

/** The names typical.json gives them. */
export type SourceName = Parameters<typeof TYPICAL.source>[0];
export type NoteName = Parameters<typeof TYPICAL.note>[0];
