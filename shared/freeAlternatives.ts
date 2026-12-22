/**
 * The index of free alternatives to subscriptions (freeAlternatives.json) and the rules that read
 * it: which entry a bill's name asks for, and what of that entry is recent enough to show.
 *
 * Everything happens on the device. The file is the same for everyone and is loaded whole, so no
 * request says which subscriptions a person pays for.
 *
 * **The name.** The app already reads a bill's name for its icon (matchBrand). An entry answers
 * only when that reading and this one agree: the name in the entry has the same brand as the bill,
 * or neither has one. On top of that the entry's name must stand in the bill's as whole words, so
 * "Canvas Art Class" is not Canva. Names that are ordinary words or first names (`exactNames`:
 * Calm, Zoom, Claude) count only when the bill says nothing else than a plan's words beside them,
 * so "Zoom Fitness Studio" is not Zoom. A name that is too ordinary for even that is left out of
 * the file: a gym called "Strong" gets no workout logs.
 *
 * **The date.** Each entry and each program carries the day a person last checked it. Twelve
 * months later it is no longer shown.
 *
 * Pure: the caller passes today (the person's own date), the device's time zone and matchBrand.
 */
import { addCalendarMonths } from './calendarMonths';

/** How far the free ways go: all of it, part of it, or not really. */
export type AlternativeVerdict = 'replaces' | 'part' | 'none';

/**
 * How hard the move is: under an hour, a few hours, or days (or upkeep that does not end).
 */
export type AlternativeMove = 'easy' | 'evening' | 'project';

/** A program or a free service, and what is true of it whatever it replaces. */
export interface AlternativeTool {
  name: string;
  /** What it is, in a sentence. */
  what: string;
  link: string;
  /** Where its source code is, when it can be read. */
  source?: string;
  licence?: string;
  /** Under an open source licence. A source that can be read is not enough. */
  openSource?: boolean;
  /** Whether it needs a server of the person's own. Left out when it does not. */
  server?: 'yes' | 'optional';
  runsOn: string[];
  /** Offered only on devices set to one of these time zones: a city's library is of no use elsewhere. */
  onlyIn?: string[];
  /** Not offered on devices set to one of these. */
  notIn?: string[];
  checkedOn: string;
}

/** The free plan the service itself has. */
export interface ServiceFreePlan {
  service: string;
  /** The names of the entry it belongs to. Left out when it is all of them. */
  names?: string[];
  what: string;
  link: string;
}

export interface FreeAlternativesEntry {
  id: string;
  names: string[];
  /** Names that are ordinary words, which count only beside a plan's words. */
  exactNames?: string[];
  verdict: AlternativeVerdict;
  why: string;
  freePlans: ServiceFreePlan[];
  programs: { tool: string; giveUp: string; move: AlternativeMove; how: string }[];
  checkedOn: string;
}

export interface FreeAlternatives {
  schemaVersion: number;
  tools: Record<string, AlternativeTool>;
  entries: FreeAlternativesEntry[];
}

export interface AlternativeProgram {
  id: string;
  tool: AlternativeTool;
  giveUp: string;
  move: AlternativeMove;
  how: string;
}

/** What a bill's sheet shows. */
export interface AlternativeAnswers {
  id: string;
  verdict: AlternativeVerdict;
  why: string;
  freePlan: ServiceFreePlan | null;
  programs: AlternativeProgram[];
  /** The free plan and the programs together. */
  count: number;
  /** The oldest date among what is shown. */
  checkedOn: string;
}

/** The brand the app reads in a name, '' for none (matchBrand's displayName). */
export type BrandOf = (name: string) => string;

/** Words a plan or a statement adds to a service's name without making it something else. */
const PLAN_WORDS: ReadonlySet<string> = new Set([
  ...['plus', 'premium', 'pro', 'max', 'basic', 'standard', 'starter', 'unlimited', 'ai'],
  ...['personal', 'individual', 'duo', 'family', 'student', 'business', 'team', 'teams'],
  ...['plan', 'subscription', 'membership', 'app', 'monthly', 'month', 'yearly', 'year', 'annual'],
  ...['the', 'com', 'www', 'io', 'inc'],
]);

/** How long an answer is shown after the day it was checked. */
export const ALTERNATIVES_MONTHS = 12;

/** The words of a name, without accents or punctuation. A plus sign is the word it is said as. */
function wordsOf(name: string): string[] {
  const plain = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\+/g, ' plus ')
    .toLowerCase();
  return plain.match(/[a-z0-9]+/g) ?? [];
}

/** Where `part` stands in `words` as a run of whole words, or -1. */
function runAt(words: readonly string[], part: readonly string[]): number {
  if (part.length === 0) return -1;
  for (let at = 0; at + part.length <= words.length; at++) {
    if (part.every((word, i) => words[at + i] === word)) return at;
  }
  return -1;
}

/**
 * The entry that answers for a bill called `name`, and which of its names was found; null when
 * none does. The longest name wins: "YouTube Music" is not YouTube.
 */
export function entryFor(
  index: FreeAlternatives,
  name: string,
  brandOf: BrandOf
): { entry: FreeAlternativesEntry; name: string } | null {
  const words = wordsOf(name);
  const brand = brandOf(name);
  let best: { entry: FreeAlternativesEntry; name: string; length: number } | null = null;
  const consider = (entry: FreeAlternativesEntry, known: string, exact: boolean): void => {
    const part = wordsOf(known);
    if (best && part.length <= best.length) return;
    const at = runAt(words, part);
    if (at === -1) return;
    const rest = [...words.slice(0, at), ...words.slice(at + part.length)];
    if (exact && !rest.every((word) => PLAN_WORDS.has(word))) return;
    if (brandOf(known) !== brand) return;
    best = { entry, name: known, length: part.length };
  };
  for (const entry of index.entries) {
    for (const known of entry.names) consider(entry, known, false);
    for (const known of entry.exactNames ?? []) consider(entry, known, true);
  }
  // Read back through the type: TypeScript does not see the assignment inside `consider`.
  const found = best as { entry: FreeAlternativesEntry; name: string } | null;
  return found && { entry: found.entry, name: found.name };
}

/** Whether something checked on `checkedOn` may still be shown on `today`. Both are YYYY-MM-DD. */
export function recentlyChecked(checkedOn: string, today: string): boolean {
  const until = addCalendarMonths(checkedOn, ALTERNATIVES_MONTHS);
  return until !== '' && today <= until;
}

function offeredIn(tool: AlternativeTool, timeZone: string | undefined): boolean {
  const here = timeZone ?? '';
  if (tool.onlyIn) return tool.onlyIn.includes(here);
  return !tool.notIn?.includes(here);
}

/** What the sheet of a bill called `name` shows on `today`, or null for no row at all. */
export function answersFor(
  index: FreeAlternatives,
  name: string,
  at: { brandOf: BrandOf; today: string; timeZone?: string | undefined }
): AlternativeAnswers | null {
  const found = entryFor(index, name, at.brandOf);
  if (!found || !recentlyChecked(found.entry.checkedOn, at.today)) return null;
  const { entry } = found;
  const freePlan =
    entry.freePlans.find((plan) => !plan.names || plan.names.includes(found.name)) ?? null;
  const programs = entry.programs.flatMap(({ tool: id, ...rest }) => {
    const tool = index.tools[id];
    if (!tool || !recentlyChecked(tool.checkedOn, at.today) || !offeredIn(tool, at.timeZone)) {
      return [];
    }
    return [{ id, tool, ...rest }];
  });
  const count = programs.length + (freePlan ? 1 : 0);
  if (count === 0) return null;
  const checkedOn = [entry.checkedOn, ...programs.map((p) => p.tool.checkedOn)].sort()[0]!;
  return {
    id: entry.id,
    verdict: entry.verdict,
    why: entry.why,
    freePlan,
    programs,
    count,
    checkedOn,
  };
}
