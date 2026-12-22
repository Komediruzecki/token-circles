/**
 * Which entries paid each month, for a loan a person paid in parts: two or three entries a month
 * that are one installment together, chosen for all months at once (match.ts, the first of the C
 * passes for parts). Pure.
 *
 * Picking one month at a time, or the longest run of alike months and then the next, lets a month
 * borrow a part from the month beside it: the entry on the 28th is as near this month's due date as
 * the next one's. Here every month's possible groups are weighed together. A group's parts that
 * recur in the months around it (`steady`) count most, a group of one day's entries nearly as much,
 * and a month whose group is like the last month's (same texts, shares and days) costs nothing,
 * so the habit runs through the months and each month keeps its own entries.
 *
 * The best choice up to a due date affects the later ones only through its last group, so the
 * search keeps one best state per last group (dynamic programming) and drops a state too far behind
 * the best to catch up.
 */

/** A due date the parts can pay. */
export interface PartDue {
  /** Its place among all the loan's due dates: two dates two apart share no entry. */
  index: number;
  day: number;
  /** The next due date's day; null for the last one. */
  nextDay: number | null;
  /**
   * What one installment was then, the first being the measure of a part's share: the plan's
   * amount, and what was paid on the due dates either side.
   */
  references: readonly number[];
}

/** An entry that can be part of an installment. */
export interface Part {
  id: number;
  day: number;
  amount: number;
  /** The text its payee goes by: parts of one habit carry the same text month after month. */
  key: string;
}

/** The parts chosen for one due date. */
export interface MonthParts<D extends PartDue, P extends Part> {
  due: D;
  parts: P[];
}

/** How many days before its due date a part can be: the second part paid in the month before. */
export const PART_EARLY_DAYS = 20;
/** How many days past the next due date a part can be: one moved to the next working day. */
export const PART_LATE_DAYS = 3;
/** How many due dates on either side a part is looked for again to count as steady. */
const STEADY_REACH = 3;
/** In how many of those due dates an alike part makes it steady. */
const STEADY_SEEN = 2;
/** Parts of one habit: the same text, within 5% in amount or share, within 4 days of the due date. */
const ALIKE_SHARE = 0.05;
const ALIKE_DAYS = 4;
/** The most entries looked at near one due date, and the most groups kept for it. */
const MOST_NEAR = 40;
const MOST_GROUPS = 40;

/** What a month's group is worth on its own: its parts recur, they are one day's, or neither. */
const STEADY_WORTH = 1000;
const ONE_DAY_WORTH = 950;
const LOOSE_WORTH = 400;
/** Fewer parts are likelier: each one past the first costs this. */
const PART_COST = 5;
/** On a tie, the parts nearer the due date: a point per this many days. */
const DAYS_PER_POINT = 1000;
/** A month whose group is not like the last month's: the habit changed. */
const CHANGE_COST = 20;
/** A month like the last one, by how far each part's share moved and its day from the due date. */
const SHARE_DRIFT_COST = 60;
const DAY_DRIFT_COST = 0.2;
/** A state this far behind the best is dropped: two months' worth and a change. */
const BEHIND = 2 * STEADY_WORTH + 5 * CHANGE_COST;
/** A pair outside a run of RUN_LENGTH is still one month's when each part is this much of it. */
const LONE_PAIR_SHARE = 0.25;

interface Group<D extends PartDue, P extends Part> {
  due: D;
  /** In the order of their days. */
  parts: P[];
  /** Every part recurs in the months around (STEADY_SEEN of STEADY_REACH either side). */
  steady: boolean;
  /** How far the sum is from the nearest reference, as a share of it. */
  off: number;
}

interface State<D extends PartDue, P extends Part> {
  score: number;
  last: Group<D, P> | null;
  from: State<D, P> | null;
}

/** The entries of `sorted` (by day) from day `from` to day `to`. */
function between<P extends Part>(sorted: readonly P[], from: number, to: number): P[] {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.day < from) lo = mid + 1;
    else hi = mid;
  }
  const found: P[] = [];
  for (let i = lo; i < sorted.length && sorted[i]!.day <= to; i++) found.push(sorted[i]!);
  return found;
}

const cents = (amount: number) => Math.round(amount * 100);
const gap = (x: number, y: number) => Math.abs(x - y) / Math.max(x, y);
const measure = (due: PartDue) => due.references[0]!;

/** How far apart two parts are in amount, or in share of their month's installment if less. */
function amountGap(a: Part, dueA: PartDue, b: Part, dueB: PartDue): number {
  return Math.min(gap(a.amount, b.amount), gap(a.amount / measure(dueA), b.amount / measure(dueB)));
}

/** Whether two parts, each of its due date, are one habit's (ALIKE_SHARE, ALIKE_DAYS). */
function alikeParts(a: Part, dueA: PartDue, b: Part, dueB: PartDue): boolean {
  return (
    a.key === b.key &&
    amountGap(a, dueA, b, dueB) <= ALIKE_SHARE &&
    Math.abs(a.day - dueA.day - (b.day - dueB.day)) <= ALIKE_DAYS
  );
}

function alikeGroups<D extends PartDue, P extends Part>(a: Group<D, P>, b: Group<D, P>): boolean {
  return (
    a.parts.length === b.parts.length &&
    a.parts.every((c, at) => alikeParts(c, a.due, b.parts[at]!, b.due))
  );
}

const oneDay = (group: Group<PartDue, Part>) =>
  group.parts.length > 1 && group.parts.every((c) => c.day === group.parts[0]!.day);

/** The entries near each due date: from PART_EARLY_DAYS before it to just past the next one. */
function windowsOf<D extends PartDue, P extends Part>(
  dues: readonly D[],
  members: readonly P[]
): Map<D, P[]> {
  return new Map(
    dues.map((due) => {
      const last = (due.nextDay ?? due.day + 30) + PART_LATE_DAYS;
      return [due, between(members, due.day - PART_EARLY_DAYS, last).slice(0, MOST_NEAR)];
    })
  );
}

/** The entries near each due date that recur in the months around it. */
function steadyOf<D extends PartDue, P extends Part>(
  dues: readonly D[],
  windows: ReadonlyMap<D, readonly P[]>
): Map<D, Set<P>> {
  const result = new Map<D, Set<P>>();
  dues.forEach((due, at) => {
    const steady = new Set<P>();
    for (const c of windows.get(due)!) {
      let seen = 0;
      const to = Math.min(dues.length - 1, at + STEADY_REACH);
      for (let k = Math.max(0, at - STEADY_REACH); k <= to; k++) {
        if (k === at) continue;
        const other = dues[k]!;
        if (windows.get(other)!.some((o) => o !== c && alikeParts(c, due, o, other))) seen += 1;
      }
      if (seen >= STEADY_SEEN) steady.add(c);
    }
    result.set(due, steady);
  });
  return result;
}

/**
 * Every group of one to three entries near `due` whose sum comes within `tolerance` of one of its
 * references, likeliest first. A group of one is kept as a month's answer (a month paid in full)
 * so that its entry is no other month's part; it is never linked from here.
 */
function groupsNear<D extends PartDue, P extends Part>(
  due: D,
  near: readonly P[],
  steady: ReadonlySet<P>,
  tolerance: number
): Group<D, P>[] {
  const refCents = due.references.map(cents);
  const list: Group<D, P>[] = [];
  const consider = (parts: P[]) => {
    // In cents, whole numbers: a sum of cents needs no rounding.
    let sum = 0;
    for (const c of parts) sum += cents(c.amount);
    let off = Infinity;
    for (const ref of refCents) off = Math.min(off, Math.abs(sum - ref) / ref);
    if (off > tolerance) return;
    list.push({
      due,
      parts: [...parts].sort((a, b) => a.day - b.day || a.amount - b.amount),
      steady: parts.every((c) => steady.has(c)),
      off,
    });
  };
  // Smallest first, so a sum past the largest reference ends its loop.
  const bySize = [...near].sort((a, b) => a.amount - b.amount || a.id - b.id);
  const most = (Math.max(...refCents) / 100) * (1 + tolerance) + 0.005;
  for (let i = 0; i < bySize.length; i++) {
    consider([bySize[i]!]);
    for (let j = i + 1; j < bySize.length; j++) {
      const two = bySize[i]!.amount + bySize[j]!.amount;
      if (two > most) break;
      consider([bySize[i]!, bySize[j]!]);
      for (let k = j + 1; k < bySize.length; k++) {
        if (two + bySize[k]!.amount > most) break;
        consider([bySize[i]!, bySize[j]!, bySize[k]!]);
      }
    }
  }
  const rank = (g: Group<D, P>) => (g.steady ? 0 : oneDay(g) ? 1 : 2);
  const spread = (g: Group<D, P>) => g.parts.reduce((n, c) => n + Math.abs(c.day - due.day), 0);
  list.sort(
    (a, b) =>
      rank(a) - rank(b) || a.parts.length - b.parts.length || a.off - b.off || spread(a) - spread(b)
  );
  return list.slice(0, MOST_GROUPS);
}

/** What a group is worth on its own (STEADY_WORTH and the costs after it). */
function worthOf(group: Group<PartDue, Part>): number {
  let worth = group.steady ? STEADY_WORTH : oneDay(group) ? ONE_DAY_WORTH : LOOSE_WORTH;
  worth -= PART_COST * (group.parts.length - 1);
  for (const c of group.parts) worth -= Math.abs(c.day - group.due.day) / DAYS_PER_POINT;
  return worth;
}

/**
 * The score of `group` after `state`, or null when it cannot follow it: a part is one month's
 * only, and only due dates two apart or less share entries.
 */
function scoreAfter<D extends PartDue, P extends Part>(
  state: State<D, P>,
  group: Group<D, P>,
  worth: number
): number | null {
  const last = state.last;
  let score = state.score + worth;
  if (last === null) return score;
  if (last.due.index >= group.due.index - 2 && last.parts.some((c) => group.parts.includes(c)))
    return null;
  if (!alikeGroups(last, group)) return score - CHANGE_COST;
  group.parts.forEach((c, at) => {
    const was = last.parts[at]!;
    score -= SHARE_DRIFT_COST * amountGap(was, last.due, c, group.due);
    score -= DAY_DRIFT_COST * Math.abs(c.day - group.due.day - (was.day - last.due.day));
  });
  return score;
}

/** The best groups for all due dates together, in date order (module comment). */
function bestGroups<D extends PartDue, P extends Part>(
  dues: readonly D[],
  groupsOf: ReadonlyMap<D, readonly Group<D, P>[]>
): Group<D, P>[] {
  let states: State<D, P>[] = [{ score: 0, last: null, from: null }];
  for (const due of dues) {
    const added: State<D, P>[] = [];
    for (const group of groupsOf.get(due)!) {
      const worth = worthOf(group);
      let best: State<D, P> | null = null;
      for (const state of states) {
        // Costs only lower a score: one that cannot pass the best so far is not worked out.
        if (best !== null && state.score + worth <= best.score) continue;
        const score = scoreAfter(state, group, worth);
        if (score !== null && (best === null || score > best.score))
          best = { score, last: group, from: state };
      }
      if (best) added.push(best);
    }
    // A state not in `added` leaves this due date to the passes after this one.
    const all = [...states, ...added];
    const top = all.reduce((n, one) => Math.max(n, one.score), 0);
    states = all.filter((one) => one.score >= top - BEHIND);
  }
  let best: State<D, P> | null = null;
  for (const state of states) if (best === null || state.score > best.score) best = state;
  const chosen: Group<D, P>[] = [];
  for (let state = best; state; state = state.from) if (state.last) chosen.push(state.last);
  return chosen.reverse();
}

/**
 * The parts that pay each due date of `dues` (in date order, open ones), from `members` (sorted by
 * day, none taken yet), each sum within `tolerance` of the due date's references (0: to the cent).
 * A month is answered when its group is one of RUN_LENGTH or more alike months in a row, or a pair
 * whose parts are each LONE_PAIR_SHARE of the installment or more; the rest is left to the passes
 * after this one.
 */
export function partsByMonth<D extends PartDue, P extends Part>(
  dues: readonly D[],
  members: readonly P[],
  tolerance: number,
  runLength: number
): MonthParts<D, P>[] {
  const windows = windowsOf(dues, members);
  const steady = steadyOf(dues, windows);
  const groupsOf = new Map(
    dues.map((due) => [due, groupsNear(due, windows.get(due)!, steady.get(due)!, tolerance)])
  );
  const chosen = bestGroups(dues, groupsOf);
  const answers: MonthParts<D, P>[] = [];
  for (let i = 0; i < chosen.length;) {
    let j = i + 1;
    while (j < chosen.length && alikeGroups(chosen[j - 1]!, chosen[j]!)) j += 1;
    for (const group of chosen.slice(i, j)) {
      if (group.parts.length < 2) continue;
      const lonePair =
        group.parts.length === 2 &&
        group.parts.every((c) => c.amount >= measure(group.due) * LONE_PAIR_SHARE);
      if (j - i >= runLength || lonePair) answers.push({ due: group.due, parts: group.parts });
    }
    i = j;
  }
  return answers;
}
