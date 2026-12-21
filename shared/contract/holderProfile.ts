/**
 * A profile whose sheet writes the account holder's own name in the beneficiary and payor columns
 * of most rows, in two spellings (shared/payeeWords.ts): 24 of its 30 rows carry "ANA PRIMJER" or "Primjer Ana". The payee is in the description. Invented names and
 * amounts only ("primjer" is Croatian for "example").
 *
 * Test-only, shared by the contract scenarios (scenarios/payeeWords.ts) and the unit tests.
 */
import { addCalendarMonths, addDays } from '../calendarMonths';

export const HOLDER = 'ANA PRIMJER';
export const HOLDER_TOO = 'Primjer Ana';

/** A row of the profile, as the Transactions form sends one. */
export interface HolderRow {
  type: 'expense' | 'income';
  description: string;
  beneficiary: string;
  payor: string;
  amount: number;
  date: string;
}

const spent = (description: string, amount: number, date: string): HolderRow => ({
  type: 'expense',
  description,
  beneficiary: HOLDER,
  payor: HOLDER_TOO,
  amount,
  date,
});

/**
 * The profile's rows up to `today`: a salary each month, YouTube Premium, Audible and Apple each
 * month, two market runs, all carrying the holder's name; and six cafe visits that carry none.
 */
export function holderRows(today: string): HolderRow[] {
  const month = (back: number) => addCalendarMonths(today, -back);
  const rows: HolderRow[] = [];
  for (let back = 1; back <= 4; back++) {
    rows.push({
      type: 'income',
      description: 'Placa',
      beneficiary: HOLDER,
      payor: 'EXAMPLE EMPLOYER',
      amount: 2000,
      date: month(back),
    });
  }
  for (let back = 0; back < 6; back++) {
    rows.push(spent('YouTube Premium', 13.99, month(back)));
    rows.push(spent('Audible', 9.95, addDays(month(back), -3)));
    rows.push(spent('APPLE.COM/BILL', 2.99, addDays(month(back), -6)));
  }
  rows.push(spent('EXAMPLE MARKET 12', 41.2, addDays(today, -9)));
  rows.push(spent('EXAMPLE MARKET 12', 37.85, addDays(today, -23)));
  for (let i = 0; i < 6; i++) {
    rows.push({
      type: 'expense',
      description: 'EXAMPLE CAFE',
      beneficiary: '',
      payor: '',
      amount: 4.5,
      date: addDays(today, -4 - i * 11),
    });
  }
  return rows;
}
