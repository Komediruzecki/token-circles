/**
 * Which of an import's rows need a category, and the one each gets: the person's choice on the
 * preview, the app's own answer (fileRows.ts), or none. The planner (shared/importPlan.ts) reads
 * it before it links moves and makes categories.
 */
import { FALLBACK_CATEGORY } from '../bankImport/categoryRules';
import { filedMarkOf } from '../filedBy';
import { sourceCounterparty } from '../transactionSources';
import { isCatchAllName, saysNoCategory } from './catchAll';
import { answerRows } from './fileRows';
import { categoryKeyOf } from './keywords';
import { NEW_LEDGER_ROWS, UNMATCHED_CATEGORY, USUAL_CATEGORIES } from './policy';
import { rowReader } from './history';
import { readRemembered } from './remembered';
import { planTeaching, readTeachRequest, teachFacts } from './teach';
import type { CategoryRuleSet } from '../bankImport/types';
import type { FiledBy } from '../filedBy';
import type { FilingReason } from './decide';
import type { FiledRow, RowAnswer } from './fileRows';
import type { CategoryKey, Direction, FilingRow } from './history';
import type { FilingCategory } from './keywords';
import type { StoredRemembered } from './remembered';
import type { CatchAllRow, PlannedTeaching, TaughtRow, TeachFacts } from './teach';

/** A category the profile has, or one the import would make under that name. */
export type OfferedCategory = { id: number; name: string } | { name: string };

export interface CategoryOffer {
  category: OfferedCategory;
  reason: FilingReason;
}

/** A row the import works out a category for, as the preview shows it. */
export interface RowFiling {
  /** Its index into the request's rows. */
  index: number;
  type: Direction;
  /** The row as the import reads it, for a review to show. */
  date: string;
  description: string;
  amount: number;
  currency: string;
  /** The account's name; '' when the row names none. */
  account: string;
  /** Rows with one key are one payee's. */
  payeeKey: string;
  payee: string;
  /** The sheet's own word for it, when that is a catch-all ("Other"). It stays unless one is picked. */
  given: string | null;
  /** What the app files it under; null: it is left open. */
  filed: CategoryOffer | null;
  /** The best first. A filed row's first offer is what it is filed under. */
  offers: CategoryOffer[];
  /**
   * The first offer is as good as the app has without being sure: two sources name it and none
   * another. The button that files several payees at once takes these.
   */
  ready: boolean;
}

/** What an import says about its rows' categories. */
export interface ImportFiling {
  rows: RowFiling[];
  /** The person's own rows it learned from. */
  learnedFrom: number;
  /**
   * The categories most of the person's payees are under: shortcuts beside a row with no offer.
   * No guess about that row, and never filed by.
   */
  usual: Record<Direction, OfferedCategory[]>;
  /** For a preview: the words its payees can be taught by, and their earlier rows (teach.ts). */
  teach?: TeachFacts;
}

/**
 * What the person picked for a row in the review, as a request gives it: a category by id, or by
 * name for one the import makes; `none` leaves a row the app would file without one. `accepted`:
 * with others, by one button.
 */
export type CategoryChoice = ({ id: number } | { name: string } | { none: true }) & {
  accepted?: boolean;
};

/** A request's choice for one row, or null when there is none the planner can follow. */
export function readCategoryChoice(value: unknown): CategoryChoice | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  const accepted = given.accepted === true ? { accepted: true } : {};
  if (given.none === true) return { none: true };
  if (typeof given.id === 'number' && Number.isSafeInteger(given.id) && given.id > 0) {
    return { id: given.id, ...accepted };
  }
  if (typeof given.name === 'string' && given.name.trim() !== '') {
    return { name: given.name.trim(), ...accepted };
  }
  return null;
}

/** `value` with the category by name: a row that waits at a balance check outlives a backup's ids. */
export function choiceByName(
  value: unknown,
  categories: readonly FilingCategory[]
): CategoryChoice | null {
  const choice = readCategoryChoice(value);
  if (!choice || !('id' in choice)) return choice;
  const { id, ...rest } = choice;
  const category = categories.find((one) => one.id === id);
  return category ? { name: category.name, ...rest } : null;
}

/** An incoming row as this reads it. */
export interface FilingCandidate {
  index: number;
  type: 'income' | 'expense' | 'transfer';
  date: string;
  description: string;
  beneficiary: string;
  payor: string;
  amount: number;
  currency: string;
  account: string;
  /** The category the row names, read from its cells. */
  categoryName: string;
}

/** A stored transaction, with who filed it (shared/filedBy.ts). */
export interface FilingHistoryRow {
  /** Its id, for the rows a taught word moves from the catch-all (teach.ts). */
  id?: unknown;
  type: unknown;
  date: unknown;
  description: unknown;
  beneficiary?: unknown;
  payor?: unknown;
  amount: unknown;
  category_id?: number | null;
  filed_by?: unknown;
  filed_category_id?: unknown;
  filed_at?: unknown;
}

/** Where a row of the import files, when its own cells do not settle it. */
export interface PlannedFiling {
  /** The name to file it under; '' for no category. */
  name: string;
  /** The category itself, when the profile has it. */
  id: number | null;
  /** Null for the person's choice, or no category. */
  by: FiledBy | null;
  /** The person picked it: its category is made even when it is not on the approved list. */
  chosen: boolean;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function planFiling(args: {
  rows: readonly FilingCandidate[];
  stored: Iterable<FilingHistoryRow>;
  categories: readonly (FilingCategory & { holds_loans?: unknown })[];
  rules: CategoryRuleSet;
  /** The keyword rules' guess per row, by index (processFiles). Null: no statement's rows. */
  guesses: ReadonlyArray<unknown> | null;
  /** The person's choices per row, by index. */
  choices: ReadonlyArray<unknown> | null;
  /** The category a row that names one files under, as the planner reads it. */
  givenCategory: (row: FilingCandidate, type: Direction) => CategoryKey;
  /** Whether a name is one the import never learns from or files by: a held sub-account row's. */
  isAppCategory: (name: string) => boolean;
  /** The profile's category_mappings rows: its remembered words and payees (remembered.ts). */
  remembered?: readonly StoredRemembered[];
  /** What the request teaches beside its picks (teach.ts `readTeachRequest`). */
  teach?: unknown;
  /** A dry run: the answer carries the review's facts (teach.ts), and nothing is taught. */
  preview?: boolean;
}): { byIndex: Map<number, PlannedFiling>; filing: ImportFiling; teaching: PlannedTeaching } {
  const { categories } = args;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const isLoan = (key: CategoryKey): boolean => {
    const flag = key.startsWith('#') && byId.get(Number(key.slice(1)))?.holds_loans;
    return flag === true || flag === 1 || flag === '1';
  };

  const open: { row: FilingCandidate; type: Direction; given: string | null; guess?: string }[] =
    [];
  const given: { row: FilingCandidate; type: Direction }[] = [];
  for (const row of args.rows) {
    if (row.type === 'transfer') continue;
    const type = row.type;
    const name = row.categoryName.trim();
    const guess = args.guesses?.[row.index];
    if (typeof guess === 'string') {
      // The rules' guess, or the fallback, still in the row's cell: nobody has chosen it.
      if (name.toLowerCase() === (guess.trim() || FALLBACK_CATEGORY).toLowerCase()) {
        open.push({ row, type, given: null, guess });
        continue;
      }
      // Emptied since: the person wants none.
      if (name === '') continue;
    }
    if (saysNoCategory(name)) {
      // A sheet that says "Uncategorized", in a profile that has a category of that name, keeps it.
      const held = name !== '' && args.givenCategory(row, type).startsWith('#');
      open.push({ row, type, given: held ? name : null });
    } else if (isCatchAllName(name)) {
      open.push({ row, type, given: name });
    } else given.push({ row, type });
  }

  const byIndex = new Map<number, PlannedFiling>();
  const filing: ImportFiling = {
    rows: [],
    learnedFrom: 0,
    usual: { expense: [], income: [] },
  };
  const choiceOf = (row: FilingCandidate, type: Direction): PlannedFiling | null => {
    const choice = readCategoryChoice(args.choices?.[row.index]);
    if (!choice) return null;
    const by = choice.accepted ? 'accepted' : null;
    if ('none' in choice) return { name: '', id: null, by: null, chosen: true };
    if ('id' in choice) {
      const category = byId.get(choice.id);
      return category ? { name: category.name, id: category.id, by, chosen: true } : null;
    }
    const key = categoryKeyOf(categories, choice.name, type);
    const id = key.startsWith('#') ? Number(key.slice(1)) : null;
    return { name: choice.name, id, by, chosen: true };
  };
  for (const { row, type } of given) {
    const chosen = choiceOf(row, type);
    if (chosen) byIndex.set(row.index, chosen);
  }
  const nothing: PlannedTeaching = { entries: [], moves: [] };
  if (open.length === 0) return { byIndex, filing, teaching: nothing };

  const request = args.preview ? null : readTeachRequest(args.teach);
  // Only a preview, or an import that teaches, reads more than the rows' own answers need.
  const teaching = args.preview === true || request !== null;
  const filed: FiledRow[] = [];
  // What a category's name says about its rows holds for the stored rows and the import's own.
  const teaches = (name: string) =>
    !isCatchAllName(name) && !saysNoCategory(name) && !args.isAppCategory(name);
  const teachingIds = new Set(
    categories.filter((category) => teaches(category.name)).map((category) => category.id)
  );
  const catchAllNames = new Map(
    categories
      .filter((category) => isCatchAllName(category.name) && !args.isAppCategory(category.name))
      .map((category) => [category.id, category.name])
  );
  const heldUnder: { id: number | null; row: FilingRow; categoryId: number; name: string }[] = [];
  for (const row of args.stored) {
    if (row.type !== 'expense' && row.type !== 'income') continue;
    if (teaching && typeof row.category_id === 'number' && catchAllNames.has(row.category_id)) {
      heldUnder.push({
        id: typeof row.id === 'number' ? row.id : null,
        row: {
          date: text(row.date).slice(0, 10),
          direction: row.type,
          description: text(row.description),
          counterparty: sourceCounterparty(row.type, row.beneficiary, row.payor),
          amount: Number(row.amount) || 0,
        },
        categoryId: row.category_id,
        name: catchAllNames.get(row.category_id)!,
      });
      continue;
    }
    if (typeof row.category_id !== 'number' || !teachingIds.has(row.category_id)) continue;
    const mark = filedMarkOf(row);
    // The app's own filing, untouched, is no evidence for the next one.
    if (mark && mark.by !== 'accepted') continue;
    filed.push({
      row: {
        date: text(row.date).slice(0, 10),
        direction: row.type,
        description: text(row.description),
        counterparty: sourceCounterparty(row.type, row.beneficiary, row.payor),
        amount: Number(row.amount) || 0,
      },
      category: `#${row.category_id}`,
      press: mark ? mark.at : null,
    });
  }
  const read = (row: FilingCandidate, type: Direction) => ({
    date: row.date,
    direction: type,
    description: row.description,
    counterparty: sourceCounterparty(type, row.beneficiary, row.payor),
    amount: row.amount,
  });
  // The rows of the same sheet that have a category say as much about its blank ones.
  for (const { row, type } of given) {
    if (!teaches(row.categoryName)) continue;
    filed.push({ row: read(row, type), category: args.givenCategory(row, type), press: null });
  }
  filing.learnedFrom = filed.length;

  const names = new Map<string, string>();
  for (const rule of args.rules) names.set(`=${rule.category.trim().toLowerCase()}`, rule.category);
  for (const { row } of given) {
    names.set(`=${row.categoryName.trim().toLowerCase()}`, row.categoryName.trim());
  }
  for (const { guess } of open)
    if (guess) names.set(`=${guess.trim().toLowerCase()}`, guess.trim());
  const offered = (key: CategoryKey): OfferedCategory => {
    if (!key.startsWith('#')) return { name: names.get(key) ?? key.slice(1) };
    const id = Number(key.slice(1));
    return { id, name: byId.get(id)!.name };
  };

  // Only those whose category the profile still has, and never one only the import files by.
  const rememberedNow = (args.remembered ?? []).flatMap((stored) => {
    const entry = readRemembered(stored);
    if (!entry) return [];
    if (entry.category === null) return [entry];
    const category = byId.get(Number(entry.category.slice(1)));
    return category && !args.isAppCategory(category.name) ? [entry] : [];
  });
  const readRow = rowReader();
  const { answers, usual } = answerRows(
    open.map(({ row, type, guess }) => ({
      index: row.index,
      row: read(row, type),
      ...(guess === undefined ? {} : { guess }),
    })),
    filed,
    args.rules,
    categories,
    rememberedNow,
    readRow
  );
  for (const type of ['expense', 'income'] as const) {
    filing.usual[type] = usual[type]
      .filter((key) => !isLoan(key))
      .slice(0, USUAL_CATEGORIES)
      .map(offered);
  }
  for (const { row, type, given: word } of open) {
    const answer = answers.get(row.index) as RowAnswer;
    const offers = answer.offers.map(({ category, reason }) => ({
      category: offered(category),
      reason,
    }));
    // A catch-all the sheet gives stays, and money lent or borrowed is never guessed: filing it
    // would open a loan with whoever the row names.
    const keeps = word !== null && !saysNoCategory(word);
    const lends = answer.file !== null && isLoan(answer.file.category);
    const file =
      answer.file && !keeps && !lends
        ? { category: offered(answer.file.category), reason: answer.file.reason }
        : null;
    filing.rows.push({
      index: row.index,
      type,
      date: row.date,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      account: row.account,
      payeeKey: answer.payeeKey,
      payee: answer.payee,
      given: word,
      filed: file,
      offers,
      // A new ledger has no rows to agree with a keyword yet.
      ready:
        answer.agreed >= 2 ||
        (answer.agreed === 1 &&
          filing.learnedFrom < NEW_LEDGER_ROWS &&
          offers[0]?.reason.by === 'keyword'),
    });
    const chosen = choiceOf(row, type);
    if (chosen) byIndex.set(row.index, chosen);
    else if (file) {
      byIndex.set(row.index, {
        name: file.category.name,
        id: 'id' in file.category ? file.category.id : null,
        by: filedBy(file.reason),
        chosen: false,
      });
    } else if (word === null) {
      byIndex.set(row.index, { name: UNMATCHED_CATEGORY ?? '', id: null, by: null, chosen: false });
    }
  }

  if (!teaching) return { byIndex, filing, teaching: nothing };
  const catchAll = (): CatchAllRow[] =>
    heldUnder.map(({ id, row, categoryId, name }) => ({
      id,
      row: readRow(row),
      categoryId,
      categoryName: name,
    }));
  if (args.preview) {
    filing.teach = teachFacts({
      open: open.map(({ row, type }) => ({
        payeeKey: answers.get(row.index)!.payeeKey,
        row: readRow(read(row, type)),
      })),
      evidence: filed.map(({ row, category }) => ({ row: readRow(row), category })),
      catchAll: catchAll(),
      remembered: rememberedNow,
      silent: categories.flatMap((category) =>
        teaches(category.name) ? [] : [`#${category.id}` as CategoryKey]
      ),
    });
    return { byIndex, filing, teaching: nothing };
  }
  const taught: TaughtRow[] = open.map(({ row, type, given: word }) => {
    // A catch-all the sheet gives, and kept, is what the row is written under.
    const planned = byIndex.get(row.index) ?? {
      name: word ?? '',
      id: null,
      by: null,
      chosen: false,
    };
    const name = planned.name.trim();
    return {
      index: row.index,
      row: read(row, type),
      payeeKey: answers.get(row.index)!.payeeKey,
      category:
        name === ''
          ? null
          : planned.id !== null
            ? `#${planned.id}`
            : categoryKeyOf(categories, name, type),
      teaches: name !== '' && teaches(name),
    };
  });
  return {
    byIndex,
    filing,
    teaching: planTeaching({
      request,
      rows: taught,
      read: readRow,
      remembered: rememberedNow,
      catchAll: request!.words.some(({ move }) => move) ? catchAll() : [],
    }),
  };
}

/** What a row filed for this reason is recorded as (shared/filedBy.ts). */
function filedBy(reason: FilingReason): FiledBy {
  if (reason.by === 'remembered') return reason.match;
  if (reason.by === 'keyword') return reason.own ? 'word' : 'keyword';
  return 'history';
}
