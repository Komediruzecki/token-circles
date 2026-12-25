/**
 * Numbers, money, lists and the order of names, in the language of the moment. Dates have the same in
 * ../dateFormat.ts. Nothing else in the app asks `Intl` for a format or names a language to it: a page
 * that did would stay English in Croatian, or follow the device (formatsInOnePlace.test.ts).
 */
import { intlTag, language, testWriterNow, type Language } from './languages.ts';

/** How each language writes a number. English is as American English has it: "€1,234.50". */
const NUMBERS: Readonly<Record<Language, string>> = { en: 'en-US', hr: 'hr' };

/** How each writes a list. English is as British English has it, with no comma before "and". */
const LISTS: Readonly<Record<Language, string>> = { en: 'en-GB', hr: 'hr' };

/** Making a format takes far longer than using one, and a long table writes thousands. */
const formats = new Map<string, Intl.NumberFormat>();

function numberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const tag = NUMBERS[intlTag(language())];
  const key = `${tag}${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(tag, options);
    formats.set(key, format);
  }
  return format;
}

function written(format: Intl.NumberFormat, value: number): string {
  if (intlTag(language()) === 'en') return format.format(value);
  // Croatian's own minus is "−". The pages put a "-" before an amount themselves, and one page has
  // one minus.
  return format
    .formatToParts(value)
    .map((part) => (part.type === 'minusSign' ? '-' : part.value))
    .join('');
}

/** "1,234.5" in English, "1.234,5" in Croatian. */
export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}): string {
  const format = numberFormat(options);
  return testWriterNow()?.number(format.formatToParts(value)) ?? written(format, value);
}

/** The same in a field people type into, which could not read the test language's marks back. */
export const formatInField = (value: number, options: Intl.NumberFormatOptions = {}): string =>
  written(numberFormat(options), value);

/** What stands before the decimals: "." in English, "," in Croatian. */
export const decimalMark = (): string =>
  numberFormat({})
    .formatToParts(0.5)
    .find((part) => part.type === 'decimal')?.value ?? '.';

/**
 * `value.toFixed(decimals)` in the language: "1.50" in English, "1,50" in Croatian. It rounds as
 * toFixed does, which `Intl` does not (1.005 is "1.00" there and "1.01" here), so a text moved from
 * one to the other keeps its English.
 */
export const formatFixed = (value: number, decimals: number): string =>
  formatNumber(Number(value.toFixed(decimals)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: false,
  });

/** "€1,234.50" in English, "1.234,50 €" in Croatian. */
export const formatMoney = (
  amount: number,
  currency: string,
  options: Intl.NumberFormatOptions = {}
): string => formatNumber(amount, { style: 'currency', currency, ...options });

/** An amount to the cent, its currency left out: "1,234.50". */
export const formatAmount = (amount: number): string =>
  formatNumber(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * "12%" in English, "12 %" in Croatian: `percent` is the number before the sign, not a share of one.
 * To the whole percent, unless `maximumFractionDigits` asks for more.
 */
export const formatPercent = (percent: number, options: Intl.NumberFormatOptions = {}): string =>
  formatNumber(percent, { style: 'unit', unit: 'percent', maximumFractionDigits: 0, ...options });

/** How many decimals a currency has: 2 for the euro, none for the yen. */
export const currencyDigits = (currency: string): number =>
  numberFormat({ style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** The sign money in `currency` is written with, "€", or its code where it has none, "CHF". */
export function currencySymbol(currency: string): string {
  try {
    const parts = numberFormat({ style: 'currency', currency }).formatToParts(0);
    return parts.find((part) => part.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

/** The same where it stands right before a number, in one piece: "FCFA" for the franc's "F CFA". */
export const shortSymbol = (currency: string): string =>
  currencySymbol(currency).replace(/[\s.]/g, '');

const currencyNames = new Map<Language, Intl.DisplayNames>();

/** A currency by its name: "US Dollar" in English, "američki dolar" in Croatian. */
export function currencyName(currency: string): string {
  const now = intlTag(language());
  let names = currencyNames.get(now);
  if (names === undefined) {
    names = new Intl.DisplayNames(now, { type: 'currency' });
    currencyNames.set(now, names);
  }
  const name = names.of(currency) ?? currency;
  return testWriterNow()?.mark(name) ?? name;
}

/** "a, b and c" in English, "a, b i c" in Croatian. */
export function formatList(items: readonly string[]): string {
  const format = new Intl.ListFormat(LISTS[intlTag(language())], {
    style: 'long',
    type: 'conjunction',
  });
  const test = testWriterNow();
  if (!test) return format.format(items);
  return format
    .formatToParts(items)
    .map((part) => (part.type === 'literal' ? test.mark(part.value) : part.value))
    .join('');
}

const collators = new Map<Language, Intl.Collator>();

/**
 * Sorts names as the language does: in Croatian, Č after every C. In English they keep the order the
 * device gives them, so a Croatian reading the app in English finds Čakovec where it always was.
 * For names only: a date or a code is compared as text.
 */
export function compareText(a: string, b: string): number {
  const now = intlTag(language());
  if (now === 'en') return a.localeCompare(b);
  let collator = collators.get(now);
  if (collator === undefined) {
    collator = new Intl.Collator(now);
    collators.set(now, collator);
  }
  return collator.compare(a, b);
}
