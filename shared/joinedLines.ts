/**
 * A payment the person added and the bank's line for it are one payment (6.1.0). The person types
 * "Kino s Anom, 12.00" on the 12th; the statement lists "CINESTAR ZAGREB 12.00" on the 14th. The
 * import finds the pair as a look-alike (shared/lookAlikes.ts), and the line joins the person's
 * row instead of becoming a second one:
 *
 *   - the line is kept as a source of that row (`transaction_sources`, its `transaction_id` the
 *     person's row, its `import_id` the import's), so the next import of the statement finds it
 *     and leaves it out;
 *   - a `transfer_reviews` record of kind `join` names the two: `first_transaction_id` and
 *     `second_transaction_id` the person's row, `second_source_id` the line, `pair_key`
 *     `join:<source id>`, status `joined`. Its `detail` keeps the category the import would have
 *     filed the line under, for Separate. No reader of linked transfers (status `linked`) reads
 *     it: the Transfers to check list, unlink and undoing an import's links never see one;
 *   - nothing of the person's row changes: date, words, category, notes, tags, person, bill
 *     payment and cleared marks stay, and no balance moves.
 *
 * Which pairs join is the import's request (`joins`): the pairs the person saw on the preview, by
 * row and transaction id, while each still holds; `sure`, as a Sync sends it, for every pair
 * nothing speaks against; none, as an API caller that sends nothing gets today's behaviour, every
 * row imported and the look-alikes named. What speaks against a pair (importPlan.ts step 4d):
 *
 *   - both are moves, and between other accounts;
 *   - the import reads the line as a move between accounts and the person's row is a payment;
 *   - the import would file the line, by the person's remembered words and payees, their history,
 *     their file or their own pick, under another category than their row has, or as a payment when
 *     their row is a move. The catch-all, no category and the app's keyword guess speak against
 *     nothing.
 *
 * A payee word the two share settles the last two, unless the person said both categories.
 *
 * Separate gives the line its own row again, read from its source as the import would read it and
 * filed under the category the import would have given it, and the record becomes `kept_apart`.
 * Undoing the line's import takes the line away; undoing the import that brought the person's row
 * gives the line its own row first, as undoing an import's links does.
 */
import { isCatchAllName, saysNoCategory } from './filing/catchAll';
import { readImportDate } from './importDate';
import { namesNobody } from './payeeText';
import { writeReviewDetail } from './transferReviews';
import type { ImportPlan, PlannedJoin } from './importPlan';
import type { FiledMark } from './filedBy';
import type { ReviewSource, SecondCategory, TransferReviewRow } from './transferReviews';

/** The review kind of a joined line. */
export const JOIN_KIND = 'join';
/** A line that joins a row. Separated: `kept_apart`, as an unlinked pair. */
export const JOINED_STATUS = 'joined';
export const SEPARATED_STATUS = 'kept_apart';

/** How many pairs one request may name. */
export const MAX_JOINS = 5000;

/** The pair key of a joined line: its source id, which no other kind's key can equal. */
export function joinPairKey(sourceId: number): string {
  return `join:${sourceId}`;
}

/** What a request says about the look-alikes: none joins, the sure ones, or the pairs named. */
export type JoinsRequest = null | 'sure' | Array<{ index: number; transactionId: number }>;

const wholeId = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** A request's `joins`, read: `sure`, a list of `{ row, transaction_id }`, or nothing. */
export function readJoinsRequest(value: unknown): JoinsRequest {
  if (typeof value === 'string') return value.trim().toLowerCase() === 'sure' ? 'sure' : null;
  if (!Array.isArray(value)) return null;
  const pairs: Array<{ index: number; transactionId: number }> = [];
  for (const entry of value.slice(0, MAX_JOINS)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const given = entry as Record<string, unknown>;
    const index = wholeId(given.row);
    const transactionId = wholeId(given.transaction_id);
    if (index === null || transactionId === null || transactionId === 0) continue;
    pairs.push({ index, transactionId });
  }
  return pairs;
}

/** A stored record, as the readers here need it. */
export interface JoinRecordLike {
  kind?: unknown;
  status?: unknown;
  first_transaction_id?: unknown;
  second_source_id?: unknown;
}

const idOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

/** Whether a record is a line that joins a row, now. */
export function isJoined(record: JoinRecordLike): boolean {
  return record.kind === JOIN_KIND && record.status === JOINED_STATUS;
}

/** The sources that are lines joined to a row: not the row's own, and never a linked leg. */
export function joinedSourceIds(records: Iterable<JoinRecordLike>): Set<number> {
  const ids = new Set<number>();
  for (const record of records) {
    const id = idOf(record.second_source_id);
    if (isJoined(record) && id !== null) ids.add(id);
  }
  return ids;
}

/** The rows that hold a joined line: they take no part in linking moves. */
export function joinedRowIds(records: Iterable<JoinRecordLike>): Set<number> {
  const ids = new Set<number>();
  for (const record of records) {
    const id = idOf(record.first_transaction_id);
    if (isJoined(record) && id !== null) ids.add(id);
  }
  return ids;
}

/** What a joined line is, by the side its source records: one account's statement, or a sheet. */
export function joinedLineLabel(side: unknown): 'Bank line' | 'Sheet row' {
  return side === 'both' ? 'Sheet row' : 'Bank line';
}

/** A joined line as a transaction's details show it. */
export interface JoinedLineView {
  source_id: number;
  date: string;
  description: string;
  amount: number;
  currency: string;
  label: 'Bank line' | 'Sheet row';
}

export function joinedLineView(
  source: Pick<
    ReviewSource,
    'id' | 'side' | 'posted_date' | 'raw_description' | 'raw_amount' | 'raw_currency'
  >
): JoinedLineView {
  return {
    source_id: source.id,
    date: readImportDate(source.posted_date) || String(source.posted_date ?? ''),
    description: String(source.raw_description ?? ''),
    amount: Math.abs(Number(source.raw_amount) || 0),
    currency: String(source.raw_currency ?? ''),
    label: joinedLineLabel(source.side),
  };
}

/** A category that says something about a row: not the catch-all, not "no category". */
export function categorySpeaks(name: string | null | undefined): boolean {
  const said = (name ?? '').trim();
  return said !== '' && !isCatchAllName(said) && !saysNoCategory(said);
}

/** Words the texts of two payees often share, besides those that name nobody in a bill's name. */
const OFTEN_SHARED: ReadonlySet<string> = new Set(
  (
    'bills weekly fee fees help online shop store with out own my new ' +
    'clanarina mjesecna mjesecno naknada pretplata'
  ).split(' ')
);

/** Whether two texts that share a word (shared/filing/words.ts reads them) name one payee by it. */
export function namesSomeone(word: string): boolean {
  return !namesNobody(word) && !OFTEN_SHARED.has(word);
}

/** What Separate answers. */
export const SEPARATE_MESSAGES = {
  notFound: (id: number) => `Transaction ${id} not found.`,
  notJoined: (id: number) => `Transaction ${id} holds no line to separate.`,
  unreadable: (id: number) =>
    `The line on transaction ${id} no longer reads as a row with the rules of today, so it cannot be separated.`,
} as const;

/** A request's `source_id`, or null when it names none. */
export function readSeparateSource(body: unknown): number | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  return idOf((body as Record<string, unknown>).source_id);
}

/** What Separate did, or would do on a dry run. */
export interface SeparateResult {
  dry_run: boolean;
  transaction_id: number;
  /** The line's own row: its id, or null on a dry run. */
  separated_transaction_id: number | null;
  source_id: number;
  row: {
    type: string;
    date: string;
    description: string;
    amount: number;
    currency: string;
    account_id: number | null;
    transfer_account_id: number | null;
    category_id: number | null;
  };
}

/** What an import answers about its look-alikes and the rows that joined, in both runtimes. */
export function joinOutcome(plan: Pick<ImportPlan, 'joins' | 'joinPairs' | 'joinLost'>) {
  return {
    joined: plan.joins.length,
    joined_indices: plan.joins.map((join) => join.index).sort((a, b) => a - b),
    join_pairs: plan.joinPairs.map((pair) => ({
      row: pair.index,
      transaction_id: pair.transactionId,
      sure: pair.sure,
      joined: pair.joined,
      line: pair.line,
      transaction: {
        date: pair.transaction.date,
        description: pair.transaction.description,
        category_id: pair.transaction.categoryId,
        category: pair.transaction.category,
        filled: pair.transaction.filled && {
          category_id: pair.transaction.filled.categoryId,
          category: pair.transaction.filled.category,
          filed_by: pair.transaction.filled.filedBy,
        },
      },
    })),
    join_lost: plan.joinLost.map(({ index, transactionId }) => ({
      row: index,
      transaction_id: transactionId,
    })),
  };
}

/** A join's record, as both runtimes store it, but its profile and its line's source id. */
export type JoinRecordFields = Omit<
  TransferReviewRow,
  'id' | 'profile_id' | 'second_source_id' | 'pair_key' | 'created_at' | 'decided_at'
>;

/**
 * The record a join writes: the row it joins on both sides, and the category the line would have
 * had (its id, the name of one the import would have made, and who filed it) for Separate.
 */
export function joinRecordFields(
  join: PlannedJoin,
  categoryId: number | null,
  filedAt: string
): JoinRecordFields {
  return {
    kind: JOIN_KIND,
    status: JOINED_STATUS,
    first_transaction_id: join.transactionId,
    first_source_id: null,
    second_transaction_id: join.transactionId,
    proposed_from_account_id: null,
    proposed_to_account_id: null,
    proposed_amount: join.line.amount,
    proposed_currency: join.line.currency,
    proposed_date: join.line.date,
    proposed_transfer_date: null,
    proposed_description: join.line.description,
    reason: '',
    detail: writeReviewDetail({
      reasons: [],
      gap: 0,
      shape: 'a',
      bothMoves: false,
      secondLeg: join.source.side === 'to' ? 'to' : 'from',
      secondStatement: join.source.side !== 'both',
      destinations: [],
      restore: null,
      second: {
        category_id: categoryId,
        category_name: join.second.categoryName,
        ...(join.second.filed
          ? { filed: { by: join.second.filed.by, at: join.second.filed.at ?? filedAt } }
          : {}),
      },
      ...(join.fill
        ? {
            fill: {
              before: {
                category_id: join.fill.before.categoryId,
                category_name: '',
                ...(join.fill.before.filed ? { filed: join.fill.before.filed } : {}),
              },
              given: {
                category_id: join.fill.categoryId,
                category_name: '',
                ...(filledMark(join, filedAt) ? { filed: filledMark(join, filedAt)! } : {}),
              },
            },
          }
        : {}),
    }),
  };
}

/** The mark the row's new category carries: who filed it, at the import's time. */
export function filledMark(join: PlannedJoin, filedAt: string): FiledMark | null {
  const filed = join.fill?.filed;
  return filed ? { by: filed.by, at: filed.at ?? filedAt } : null;
}

/**
 * The category a joined row gets back when its line goes (Separate, undoing the line's import):
 * the one it had, while it still has the one the line gave it; null otherwise, as a later change
 * by the person wins.
 */
export function categoryGivenBack(
  detail: { fill?: { before: SecondCategory; given: SecondCategory } },
  row: { category_id?: unknown }
): { categoryId: number | null; filed: FiledMark | null } | null {
  const fill = detail.fill;
  if (!fill || fill.given.category_id === null) return null;
  if (row.category_id !== fill.given.category_id) return null;
  return { categoryId: fill.before.category_id, filed: fill.before.filed ?? null };
}
