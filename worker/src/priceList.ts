/**
 * The price list as a file: every plan's price and the price of a named day, as a .csv a program can
 * fetch. Two decisions of the Croatian government (Narodne novine 101/2026 and 110/2026) say what it
 * holds, how it is named, and that an earlier list stays public for 30 days.
 *
 * The prices live in the code (plans.ts), so the lists do too. PRICE_LISTS only grows: after a price
 * change, add the new list at its end, with the moment it takes effect (by 08:00 in Zagreb on that
 * day). priceList.test.ts fails until the newest list says what plans.ts says, and prints it.
 */
import { calendarDateIn, wallClockIn } from '../../shared/calendarDate';
import { addDays } from '../../shared/calendarMonths';
import { PLANS, type PlanDef } from './plans';

/**
 * Who sees the dated price beside a price: visitors in Croatia, or everybody. The file is open to
 * all either way.
 */
const DATED_PRICE_FOR: 'croatia' | 'everybody' = 'croatia';

/**
 * Whether a visitor sees the dated price, by the country Cloudflare names for the request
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

/** Days an earlier list stays linked after the next one replaced it. */
export const PRICE_LIST_DAYS = 30;

export interface PriceList {
  /** ISO, in UTC. */
  publishedAt: string;
  lines: readonly string[];
}

const HEADER =
  'Naziv usluge,Maloprodajna cijena,Valuta,Poseban oblik prodaje,Dodatna cijena,Datum dodatne cijene';

/** Every list there has been, the oldest first. */
export const PRICE_LISTS: readonly PriceList[] = [
  {
    publishedAt: '2026-12-26T11:00:00.000Z',
    lines: [
      HEADER,
      'Basic (monthly),3.00,EUR,,3.00,10.09.2026.',
      'Basic (annual),30.00,EUR,,30.00,10.09.2026.',
      'Advanced (monthly),6.00,EUR,,6.00,10.09.2026.',
      'Advanced (annual),60.00,EUR,,60.00,10.09.2026.',
      'Ultimate (monthly),10.00,EUR,,10.00,10.09.2026.',
      'Ultimate (annual),100.00,EUR,,100.00,10.09.2026.',
    ],
  },
];

/** "10.09.2026" from "2026-09-10". */
const dotted = (day: string): string => day.split('-').reverse().join('.');

/** The list that says what `plans` cost now. There are no sales, so that column is empty. */
export function priceListLines(plans: readonly PlanDef[] = Object.values(PLANS)): string[] {
  const line = (service: string, price: number, before: number, day: string): string =>
    [service, price.toFixed(2), 'EUR', '', before.toFixed(2), `${dotted(day)}.`].join(',');
  return [
    HEADER,
    ...plans.flatMap(({ name, monthlyPriceUsd, annualPriceUsd, reference }) =>
      reference === null
        ? []
        : [
            line(`${name} (monthly)`, monthlyPriceUsd, reference.monthly, reference.date),
            line(`${name} (annual)`, annualPriceUsd, reference.annual, reference.date),
          ]
    ),
  ];
}

const ZONE = 'Europe/Zagreb';
const dayInZagreb = (at: string | Date): string => calendarDateIn(ZONE, new Date(at));
const two = (part: number): string => String(part).padStart(2, '0');

/**
 * The file's name: the kind of shop, its address and its mark, the list's number, then the day and
 * the time in Zagreb. The address is the seller's (mailSenderOf), or the site's where a deployment
 * names none.
 */
function priceListName(lists: readonly PriceList[], index: number, address?: string): string {
  const { publishedAt } = lists[index];
  const day = dotted(dayInZagreb(publishedAt));
  const clock = wallClockIn(ZONE, new Date(publishedAt));
  const place = (address ?? 'tokencircles.com').replace(/[\s_/\\"]+/g, ' ').trim();
  return `webshop_${place}_P-01_${index + 1}_${day}_${two(clock.getUTCHours())}:${two(clock.getUTCMinutes())}.csv`;
}

/** The part of a name that stays when the seller's address changes: the mark, the number, the time. */
const ownPart = (name: string): string => name.slice(name.lastIndexOf('_P-01_'));

export interface PriceListLink {
  /** The path on this API: the newest list's never changes. */
  path: string;
  publishedAt: string;
}

/** The lists to link, the newest first: today's, and each replaced in the last 30 days, by Zagreb's calendar. */
export function priceListLinks(
  now: Date,
  address?: string,
  lists: readonly PriceList[] = PRICE_LISTS
): PriceListLink[] {
  const since = addDays(dayInZagreb(now), -PRICE_LIST_DAYS);
  const newest = lists.length - 1;
  return lists
    .map(({ publishedAt }, i) => ({
      path:
        i === newest
          ? '/api/price-list.csv'
          : `/api/price-lists/${encodeURIComponent(priceListName(lists, i, address))}`,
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
  address?: string,
  lists: readonly PriceList[] = PRICE_LISTS
): Response | null {
  const index =
    name === undefined
      ? lists.length - 1
      : lists.findIndex((_, i) => ownPart(priceListName(lists, i, address)) === ownPart(name));
  if (index < 0) return null;
  const fileName = priceListName(lists, index, address);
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
