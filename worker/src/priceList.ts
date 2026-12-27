/**
 * The price list as a file: every plan's price and its base price, as a .csv a program can fetch.
 * Two rulebooks of the Croatian Ministry of Economy (Narodne novine 132/2026, items 1583 and 1584)
 * say what it holds, how it is named, and that an earlier list stays public for at least 15 days
 * (kept here for 30).
 *
 * The prices live in the code (plans.ts), so the lists do too. PRICE_LISTS only grows: after a price
 * change, add the new list at its end, with the moment it takes effect (by 11:00 in Zagreb on that
 * day). priceList.test.ts fails until the newest list says what plans.ts says, and prints it.
 */
import { calendarDateIn, wallClockIn } from '../../shared/calendarDate';
import { addDays } from '../../shared/calendarMonths';
import { PLANS, type PlanDef } from './plans';

/**
 * Who sees the base price beside a price: visitors in Croatia, or everybody. The file is open to
 * all either way.
 */
const DATED_PRICE_FOR: 'croatia' | 'everybody' = 'croatia';

/**
 * Whether a visitor sees the base price, by the country Cloudflare names for the request
 * (request.cf.country). Where it names none (local development, "XX", Tor's "T1") the price is
 * shown.
 */
export function seesDatedPrice(
  country: unknown,
  shownTo: 'croatia' | 'everybody' = DATED_PRICE_FOR
): boolean {
  if (shownTo === 'everybody' || typeof country !== 'string') return true;
  return country === 'HR' || country === 'XX' || !/^[A-Z]{2}$/.test(country);
}

/** Days an earlier list stays linked after the next one replaced it (15 are asked for). */
export const PRICE_LIST_DAYS = 30;

/** File-naming format of a published list: 1 for the 26 December 2026 entry, 2 for the current form. */
export type PriceListFormat = 1 | 2;

export interface PriceList {
  /** ISO, in UTC. */
  publishedAt: string;
  /** Naming format of this entry's file; defaults to the current form (2). */
  format?: PriceListFormat;
  lines: readonly string[];
}

/** What identifies the trader in the file name, where the deployment names it. */
export interface PriceListSeller {
  /** Street and city, from mailSenderOf. */
  address?: string;
  /** Trader's OIB or registry number, from SELLER_REGISTRY_NUMBER. */
  registryNumber?: string;
}

const HEADER = 'NAZIV USLUGE;MALOPRODAJNA CIJENA (EUR);POSEBNI OBLIK PRODAJE;BAZNA CIJENA (EUR)';

/** Every list there has been, the oldest first. */
export const PRICE_LISTS: readonly PriceList[] = [
  {
    publishedAt: '2026-12-26T20:30:00.000Z',
    format: 1,
    lines: [
      'Naziv usluge,Maloprodajna cijena,Valuta,Poseban oblik prodaje,Dodatna cijena,Datum dodatne cijene',
      'Basic (monthly),3.00,EUR,,3.00,10.09.2026.',
      'Basic (annual),30.00,EUR,,30.00,10.09.2026.',
      'Advanced (monthly),6.00,EUR,,6.00,10.09.2026.',
      'Advanced (annual),60.00,EUR,,60.00,10.09.2026.',
      'Ultimate (monthly),10.00,EUR,,10.00,10.09.2026.',
      'Ultimate (annual),100.00,EUR,,100.00,10.09.2026.',
    ],
  },
  {
    publishedAt: '2026-12-27T15:00:00.000Z',
    lines: [
      HEADER,
      'Basic (monthly);3,00;NE;3,00',
      'Basic (annual);30,00;NE;30,00',
      'Advanced (monthly);6,00;NE;6,00',
      'Advanced (annual);60,00;NE;60,00',
      'Ultimate (monthly);10,00;NE;10,00',
      'Ultimate (annual);100,00;NE;100,00',
    ],
  },
];

/** "10.09.2026" from "2026-09-10". */
const dotted = (day: string): string => day.split('-').reverse().join('.');

/** "3,00" from 3. */
const decimalComma = (amount: number): string => amount.toFixed(2).replace('.', ',');

const csvField = (value: string): string =>
  /[";\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/**
 * The list that says what `plans` cost now (Narodne novine 132/2026, item 1584, art. 3(3)-(4) and
 * art. 6(7)). There are no sales, so the special-sale column is `NE` (`DA` when a price is a sale).
 * The base price is the price of 10 September 2026, or of the first day of sale if that was later
 * (item 1583, art. 3(1)).
 */
export function priceListLines(
  plans: readonly (PlanDef & { specialSale?: boolean })[] = Object.values(PLANS)
): string[] {
  const line = (service: string, price: number, base: number, sale = false): string =>
    [service, decimalComma(price), sale ? 'DA' : 'NE', decimalComma(base)].map(csvField).join(';');
  return [
    HEADER,
    ...plans.flatMap(({ name, monthlyPriceUsd, annualPriceUsd, reference, specialSale }) =>
      reference === null
        ? []
        : [
            line(`${name} (monthly)`, monthlyPriceUsd, reference.monthly, specialSale),
            line(`${name} (annual)`, annualPriceUsd, reference.annual, specialSale),
          ]
    ),
  ];
}

const ZONE = 'Europe/Zagreb';
const dayInZagreb = (at: string | Date): string => calendarDateIn(ZONE, new Date(at));
const two = (part: number): string => String(part).padStart(2, '0');

/**
 * Fixed parts of the current file name (Narodne novine 132/2026, item 1584, art. 6(3)):
 * the point-of-sale type (may still change), its mark, and that the list holds services.
 */
const POINT_OF_SALE = 'webshop';
const POINT_OF_SALE_MARK = 'WEB1';
const PRICE_LIST_KIND = 'USLUGE';

const CURRENT_OWN_MARK = `_${POINT_OF_SALE_MARK}_${PRICE_LIST_KIND}_`;
const EARLIER_OWN_MARK = '_P-01_';

/**
 * The file's name, in the form of its entry's time. For the current form (Narodne novine 132/2026,
 * item 1584, art. 6(3)): the trader's registry number (omitted when unset, so the name starts at
 * `POINT_OF_SALE`), the point-of-sale type, the address (from mailSenderOf, or the site's where a
 * deployment names none), the mark, the kind, the list's number, and Zagreb local time as
 * YYYYMMDD_HHMM.
 */
function priceListName(
  lists: readonly PriceList[],
  index: number,
  seller?: PriceListSeller
): string {
  const { publishedAt, format = 2 } = lists[index];
  const day = dayInZagreb(publishedAt);
  const clock = wallClockIn(ZONE, new Date(publishedAt));
  const hour = two(clock.getUTCHours());
  const minute = two(clock.getUTCMinutes());
  const place =
    (seller?.address ?? 'tokencircles.com').replace(/[\s_/\\"]+/g, ' ').trim() ||
    'tokencircles.com';
  if (format === 1) {
    // Frozen name form of the 26 December 2026 list; stays as published if the constants above change.
    return `webshop_${place}_P-01_${index + 1}_${dotted(day)}_${hour}:${minute}.csv`;
  }
  const registry = seller?.registryNumber?.replace(/[\s_/\\"]+/g, '').trim();
  const stamp = `${day.replaceAll('-', '')}_${hour}${minute}`;
  const parts = [
    ...(registry ? [registry] : []),
    POINT_OF_SALE,
    place,
    POINT_OF_SALE_MARK,
    PRICE_LIST_KIND,
    String(index + 1),
    stamp,
  ];
  return `${parts.join('_')}.csv`;
}

/**
 * The part of a name that stays when the trader's registry number, point-of-sale type or address
 * changes: from the point-of-sale mark through the number and timestamp to `.csv`.
 */
function ownPart(name: string): string | null {
  for (const mark of [CURRENT_OWN_MARK, EARLIER_OWN_MARK]) {
    const at = name.lastIndexOf(mark);
    if (at >= 0) return name.slice(at);
  }
  return null;
}

export interface PriceListLink {
  /** The path on this API: the newest list's never changes. */
  path: string;
  publishedAt: string;
}

/** The lists to link, the newest first: today's, and each replaced in the last 30 days, by Zagreb's calendar. */
export function priceListLinks(
  now: Date,
  seller?: PriceListSeller,
  lists: readonly PriceList[] = PRICE_LISTS
): PriceListLink[] {
  const since = addDays(dayInZagreb(now), -PRICE_LIST_DAYS);
  const newest = lists.length - 1;
  return lists
    .map(({ publishedAt }, i) => ({
      path:
        i === newest
          ? '/api/price-list.csv'
          : `/api/price-lists/${encodeURIComponent(priceListName(lists, i, seller))}`,
      publishedAt,
    }))
    .filter((_, i) => i === newest || dayInZagreb(lists[i + 1].publishedAt) >= since)
    .reverse();
}

/**
 * A list as a file: the newest without a name, any by its own, or null when there is none. A name
 * from before the seller moved still finds its list.
 */
export function priceListFile(
  name: string | undefined,
  seller?: PriceListSeller,
  lists: readonly PriceList[] = PRICE_LISTS
): Response | null {
  const asked = name === undefined ? null : ownPart(name);
  const index =
    name === undefined
      ? lists.length - 1
      : asked === null
        ? -1
        : lists.findIndex((_, i) => ownPart(priceListName(lists, i, seller)) === asked);
  if (index < 0) return null;
  const fileName = priceListName(lists, index, seller);
  // A plain name for a program that reads only that, and the real one.
  const plain = fileName.replace(/[^\w. -]/g, '-');
  return new Response(lists[index].lines.map((line) => `${line}\r\n`).join(''), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      // The newest list's address stays the same when the list changes, so it is asked for each time.
      'Cache-Control': name === undefined ? 'no-cache' : 'public, max-age=3600',
      // A public file: any site's page may read it, as any program can.
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
