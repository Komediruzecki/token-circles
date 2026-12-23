/** The towns of hrTownRows.ts as data: find one, read its rates for a year. */
import { HR_TOWN_ROWS } from './hrTownRows';
import type { BasisPoints, PlaceRates } from './types';

export interface PayTown {
  /** The tax administration's code: names repeat (there are two Otok), codes don't. */
  code: number;
  name: string;
  /** As the tables write it: "Zagrebačka". `countyName` has it in English. */
  county: string;
  /** The county's seat: a search puts it before the smaller places that start the same. */
  seat: boolean;
  /** Residents pay half the monthly tax. */
  half: boolean;
  rates: Record<number, { rates: BasisPoints[]; decision: string }>;
}

/** Where each county has its seat (NN 86/06, article 3). Zagreb is also the seat of the one around it. */
const COUNTY_SEATS = new Set([
  'Bjelovar',
  'Čakovec',
  'Dubrovnik',
  'Gospić',
  'Karlovac',
  'Koprivnica',
  'Krapina',
  'Osijek',
  'Pazin',
  'Požega',
  'Rijeka',
  'Sisak',
  'Slavonski Brod',
  'Split',
  'Šibenik',
  'Varaždin',
  'Virovitica',
  'Vukovar',
  'Zadar',
  'Zagreb',
]);

/** The counties as English names them, by the word the tables have. */
const COUNTY_NAMES: Record<string, string> = {
  'Bjelovarsko-bilogorska': 'Bjelovar-Bilogora County',
  'Brodsko-posavska': 'Brod-Posavina County',
  'Dubrovačko-neretvanska': 'Dubrovnik-Neretva County',
  'Grad Zagreb': 'City of Zagreb',
  Istarska: 'Istria County',
  Karlovačka: 'Karlovac County',
  'Koprivničko-križevačka': 'Koprivnica-Križevci County',
  'Krapinsko-zagorska': 'Krapina-Zagorje County',
  'Ličko-senjska': 'Lika-Senj County',
  Međimurska: 'Međimurje County',
  'Osječko-baranjska': 'Osijek-Baranja County',
  'Požeško-slavonska': 'Požega-Slavonia County',
  'Primorsko-goranska': 'Primorje-Gorski Kotar County',
  'Šibensko-kninska': 'Šibenik-Knin County',
  'Sisačko-moslavačka': 'Sisak-Moslavina County',
  'Splitsko-dalmatinska': 'Split-Dalmatia County',
  Varaždinska: 'Varaždin County',
  'Virovitičko-podravska': 'Virovitica-Podravina County',
  'Vukovarsko-srijemska': 'Vukovar-Srijem County',
  Zadarska: 'Zadar County',
  Zagrebačka: 'Zagreb County',
};

/** The county a town is in, in English. Zagreb is one of its own. */
export function countyName(town: PayTown): string {
  return COUNTY_NAMES[town.county] ?? town.county;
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
    const seat = COUNTY_SEATS.has(name);
    return { code: Number(code), name, county, seat, half: cut === 'half', rates };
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

/**
 * Towns with a word that starts with the text, the likeliest first, since Enter takes it: the name
 * typed whole (Vir before Virovitica), the county seats (Zagreb before Zagorska Sela), the other
 * names that start with it, then those that hold it later. Each group is alphabetical.
 */
export function findTowns(text: string): readonly PayTown[] {
  const wanted = plain(text);
  if (!wanted) return towns;
  const groups: PayTown[][] = [[], [], [], []];
  keys.forEach((key, i) => {
    if (key === wanted) groups[0].push(towns[i]);
    else if (key.startsWith(wanted)) groups[towns[i].seat ? 1 : 2].push(towns[i]);
    else if (key.includes(' ' + wanted) || key.includes('-' + wanted)) groups[3].push(towns[i]);
  });
  return groups.flat();
}
