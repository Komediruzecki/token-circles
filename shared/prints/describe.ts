/**
 * The words for a seal: its text alternative, worked out from the same shares the drawing uses, so
 * it can never say more than the picture shows. No amounts, no categories, no names: how the
 * months compare, and which kept money.
 *
 * Shared because the print mail (phase 5) needs the same description as the app's alt text.
 */
import { addCalendarMonths } from '../calendarMonths';
import { formatDate, monthName } from '../dateFormat';
import { formatList } from '../i18n/format';
import { SEAL } from './describe.messages';
import type { SealSlot } from './seal';

const monthAt = (from: string, i: number): string => addCalendarMonths(`${from}-01`, i).slice(0, 7);

/** 'YYYY-MM' as "March 2026". */
const named = (month: string): string => formatDate(month, 'monthLong');

/**
 * Months as one list, the year said once when they share it: "October and November 2025",
 * "December 2025 and January 2026".
 */
function monthsList(months: readonly string[]): string {
  const year = (months[0] ?? '').slice(0, 4);
  if (months.length <= 1 || !months.every((month) => month.startsWith(`${year}-`))) {
    return formatList(months.map(named));
  }
  return SEAL.ofYear({ months: formatList(months.map((month) => monthName(month, 'long'))), year });
}

/** The text alternative: what the seal shows, in two or three sentences. */
export function sealSummary(slots: readonly SealSlot[], from: string): string {
  const on = slots.flatMap((slot, i) =>
    slot === null ? [] : [{ ...slot, month: monthAt(from, i) }]
  );
  const n = on.length;
  if (n === 0) return SEAL.empty;
  const months = (which: (slot: (typeof on)[number]) => boolean): string[] =>
    on.filter(which).map((slot) => slot.month);
  const [most, least] = [Math.max(...on.map((s) => s.spent)), Math.min(...on.map((s) => s.spent))];
  const period = { from: named(from), to: named(n === 12 ? monthAt(from, 11) : on[n - 1].month) };
  const said = [n === 12 ? SEAL.whole(period) : SEAL.soFar({ n, ...period })];
  if (n > 1) {
    said.push(
      most !== least
        ? SEAL.spent({
            most: monthsList(months((s) => s.spent === most)),
            least: monthsList(months((s) => s.spent === least)),
          })
        : most > 0
          ? SEAL.spentAlike
          : SEAL.spentNothing
    );
  }
  const red = months((s) => s.kept < 0).map(named);
  said.push(
    red.length === 0
      ? SEAL.keptAll
      : red.length === 1
        ? SEAL.copperOne({ month: red[0] })
        : SEAL.copperMany({ months: formatList(red) })
  );
  return said.join(' ');
}
