/**
 * The words for a seal: its text alternative, worked out from the same shares the drawing uses, so
 * it can never say more than the picture shows. No amounts, no categories, no names: how the
 * months compare, and which kept money.
 *
 * Shared because the print mail (phase 5) needs the same description as the app's alt text. The
 * caller says how a month is named (`monthName`, 'YYYY-MM' to "March 2026"), as the browser and
 * the Worker each have their own way of formatting dates.
 */
import { addCalendarMonths } from '../calendarMonths';
import type { SealSlot } from './seal';

export interface SealWords {
  /** 'YYYY-MM' to the month's name and year, like "March 2026". */
  monthName: (month: string) => string;
}

const monthAt = (from: string, i: number): string => addCalendarMonths(`${from}-01`, i).slice(0, 7);

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Months' names as one list, the year said once when they share it: "October and November 2025",
 * "December 2025 and January 2026". Names are "Month YYYY", as `SealWords.monthName` writes them.
 */
function monthsList(names: string[]): string {
  const year = /\s(\d{4})$/.exec(names[0] ?? '')?.[1];
  const shared = year !== undefined && names.every((name) => name.endsWith(` ${year}`));
  if (!shared || names.length <= 1) return list(names);
  return `${list(names.map((name) => name.slice(0, -(year.length + 1))))} ${year}`;
}

const filled = (slots: readonly SealSlot[]): number => slots.filter((s) => s !== null).length;

/** The text alternative: what the seal shows, in two or three sentences. */
export function sealSummary(slots: readonly SealSlot[], from: string, words: SealWords): string {
  const n = filled(slots);
  if (n === 0) return 'An empty seal with twelve places, one for each month you track.';
  const names = slots.map((s, i) => (s === null ? null : words.monthName(monthAt(from, i))));
  const spent = slots.filter((s) => s !== null).map((s) => s!.spent);
  const [most, least] = [Math.max(...spent), Math.min(...spent)];
  const thatSpent = (share: number) =>
    names.filter((_, i) => slots[i]?.spent === share) as string[];
  const lastFilled = slots.reduce((last, s, i) => (s === null ? last : i), 0);
  const period = `${words.monthName(from)} to ${words.monthName(monthAt(from, n === 12 ? 11 : lastFilled))}`;
  const head =
    n === 12
      ? `A seal of twelve petals in a woven band, ${period}.`
      : `A seal with ${n} of its 12 petals so far, ${period}.`;
  const spread =
    n === 1
      ? ''
      : most !== least
        ? ` ${monthsList(thatSpent(most))} spent the most, ${monthsList(thatSpent(least))} the least.`
        : most > 0
          ? ' Every month spent about the same.'
          : ' None of these months spent anything.';
  const red = names.filter((_, i) => slots[i] !== null && slots[i]!.kept < 0) as string[];
  const band =
    red.length === 0
      ? ' Every month kept money or came out about even.'
      : ` The band turns copper for ${list(red)}, ${red.length === 1 ? 'which' : 'which each'} spent more than came in.`;
  return head + spread + band;
}
