/**
 * Why a housing payment is refused, in both runtimes (housingSchema.ts): a form shows it under the field,
 * a summary joins several.
 */
import { defineCopy, ordinal } from './i18n/copy';

const EN = {
  name: 'Name the property or the payment.',
  // HOUSING_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  type: 'Choose Rent, Mortgage, HOA Fees, Property Tax, Insurance or Other.',
  amount: 'Enter the monthly amount.',
  amountNumber: 'Enter the amount as a number, like 1200.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountCents: 'Use at most two decimal places, like 1200.50.',
  amountMax: 'Enter an amount below one trillion.',
  dueMonth: 'Choose the month it is due.',
  dueDay: 'Enter a day of the month from 1 to 31.',
  autopay: 'Turn autopay on or off.',
  notes: 'Write the notes as text.',
  notFound: 'Housing expense not found',

  // A day the month does not have, 31 April: {month} is its name, {last} its last day.
  dayMissing: ordinal({
    one: '{month} has no {n}st. Enter a day from 1 to {last}.',
    two: '{month} has no {n}nd. Enter a day from 1 to {last}.',
    few: '{month} has no {n}rd. Enter a day from 1 to {last}.',
    other: '{month} has no {n}th. Enter a day from 1 to {last}.',
  }),
} as const;

export type HousingSchemaMessages = typeof EN;
export const HOUSING_MESSAGES = /* @__PURE__ */ defineCopy('i18n:housing-schema', EN);
