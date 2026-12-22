/** The towns of hrTownRows.ts as data: find one, read its rates for a year. */
import { HR_TOWN_ROWS } from './hrTownRows';
import type { BasisPoints, PlaceRates } from './types';

export interface PayTown {
  /** The tax administration's code: names repeat (there are two Otok), codes don't. */
  code: number;
  name: string;
  county: string;
  /** Residents pay half the monthly tax. */
  half: boolean;
  rates: Record<number, { rates: BasisPoints[]; decision: string }>;
}

function parse(text: string): { years: number[]; towns: PayTown[] } {
  const [head, ...lines] = text.trim().split('\n');
  const years = head.split('|').slice(4).map(Number);
  const towns = lines.map((line) => {
    const [code, name, county, cut, ...cells] = line.split('|');
    const rates: PayTown['rates'] = {};
    years.forEach((year, i) => {
      const [pair, ...decision] = cells[i].split(' ');
      rates[year] = {
        rates: pair.split('/').map((rate) => Math.round(Number(rate) * 100)),
        decision: decision.join(' '),
      };
    });
    return { code: Number(code), name, county, half: cut === 'half', rates };
  });
  return { years, towns };
}

const { years, towns } = parse(HR_TOWN_ROWS);

/** The years the town rates cover, oldest first. */
export const HR_TOWN_YEARS: readonly number[] = years;
/** Every town and municipality, in Croatian alphabetical order. */
export const HR_TOWNS: readonly PayTown[] = towns;

const byCode = new Map(towns.map((town) => [town.code, town]));

export const ZAGREB = 1333;

export function townByCode(code: number): PayTown | undefined {
  return byCode.get(code);
}

/**
 * A town's rates for a year. When the table has no such year the last one it has stands in, and
 * `year` says which it was: the page must name it instead of passing old rates off as this year's.
 */
export function townRates(town: PayTown, year: number): PlaceRates & { year: number } {
  const known = years.filter((y) => y <= year).at(-1) ?? years[0];
  return { year: known, rates: town.rates[known].rates, taxCut: town.half ? 5000 : 0 };
}

/** Lower case without accents, so "dakovo", "djakovo" and "Đakovo" are one word. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ|dj/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const keys = towns.map((town) => plain(town.name));

/** Towns with a word that starts with the text, those whose name starts with it first. */
export function findTowns(text: string): readonly PayTown[] {
  const wanted = plain(text);
  if (!wanted) return towns;
  const first: PayTown[] = [];
  const later: PayTown[] = [];
  keys.forEach((key, i) => {
    if (key.startsWith(wanted)) first.push(towns[i]);
    else if (key.includes(' ' + wanted) || key.includes('-' + wanted)) later.push(towns[i]);
  });
  return [...first, ...later];
}
