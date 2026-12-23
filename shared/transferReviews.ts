/**
 * Transfers to check and linked transfers (L2): what both runtimes do with a review item or a
 * linked transfer, apart from reading and writing their own store. The Worker (routes/
 * transfer-reviews.ts, the MCP's transfer tools) and local-first (handlers/transferReviews.ts) load
 * the rows, call these, and write what they return, so the two answer alike.
 *
 * A review item (D1 `transfer_reviews`, migration 0046; the IndexedDB store of the same name,
 * version 15) names two rows that may be one move. Linking it makes the first row the transfer and
 * moves the second row's source onto it, as an import links a pair (shared/importPlan.ts step 5);
 * the second transaction is deleted. Every link, made by an import or a person, is recorded as a
 * `linked` item holding the kept row as it was, so unlinking can put it back: the kept row returns
 * to what it was wherever it still reads as linking left it, and the second row is read again from
 * its source with the rules of the day. Unlinking and "Keep both" store `kept_apart`, which no
 * import and no cleanup pass proposes again; "Dismiss" closes an item without a decision.
 */
import { SUB_ACCOUNT_CATEGORY } from './bankImport/subAccounts';
import { isTransfer, resolveCounterpart } from './bankImport/transferRules';
import { filedMarkOf, readFiledMark } from './filedBy';
import { categoryForImportRow } from './importCategories';
import { readImportDate } from './importDate';
import { personNameKey } from './peopleLedger';
import { sourceCurrencyOf } from './transactionSources';
import { joinedRowIds } from './joinedLines';
import {
  linkedDescription,
  linkedNoteLabel,
  linkedNoteLine,
  linkedNotes,
  linkDayNumber,
  matchTransfers,
  notesWithoutLine,
  proposalDigest,
  suggestedLinks,
  transferPairKey,
  transferReviewReason,
  TRANSFER_REVIEW_MESSAGES,
  waitingPairKey,
} from './transferLinks';
import type { TransferRuleSet } from './bankImport/types';
import type { FiledMark } from './filedBy';
import type {
  LinkCandidate,
  LinkMatch,
  LinkSettings,
  StoredPairDecision,
  SuggestableItem,
  TransferDecision,
  TransferReviewReason,
} from './transferLinks';
import type { ImportPlan, ImportRowFields, PlannedRow } from './importPlan';

// ---- Stored shapes ----------------------------------------------------------------------------

/** One review item or decision, as both runtimes store it. */
export interface TransferReviewRow {
  id: number;
  profile_id?: number;
  kind: string;
  status: string;
  first_transaction_id: number | null;
  first_source_id: number | null;
  second_transaction_id: number | null;
  second_source_id: number | null;
  pair_key: string;
  proposed_from_account_id: number | null;
  proposed_to_account_id: number | null;
  proposed_amount: number;
  proposed_currency: string;
  proposed_date: string;
  proposed_transfer_date: string | null;
  proposed_description: string;
  reason: string;
  detail: string | null;
  created_at?: string;
  decided_at?: string | null;
}

/** The category of a link's second row before the link, and who had filed it there. */
export interface SecondCategory {
  category_id: number | null;
  category_name: string;
  /** Absent when the category was the person's. */
  filed?: FiledMark;
}

/** The kept row's values before linking changed them. */
export interface StoredLinkRestore {
  type: string;
  account_id: number | null;
  transfer_account_id: number | null;
  category_id: number | null;
  /** An imported row's category by name, when it had no id yet: found again when unlinking. */
  category_name: string;
  date: string;
  transfer_date: string | null;
  description: string;
  notes: string;
  /** The labelled line linking added to the notes, if any. */
  note_line: string | null;
  /** What the app filed the row by under that category. Absent when the category was the person's. */
  filed?: FiledMark;
}

/** A review item's `detail`, as JSON. */
export interface TransferReviewDetail {
  reasons: TransferReviewReason[];
  gap: number;
  shape: 'a' | 'b' | 'c';
  bothMoves: boolean;
  secondLeg: 'from' | 'to';
  secondStatement: boolean;
  /** For a card top-up: the destination the first row names, then the second's. */
  destinations: Array<number | null>;
  /** For a linked pair: the kept row before linking. */
  restore: StoredLinkRestore | null;
  /**
   * For a linked pair: the category the second row had, by id, or by name when the import that
   * linked it brought the row in. Absent on a link recorded before 6.0.1: unlinking then reads the
   * category from the row's source.
   */
  second?: SecondCategory;
  /**
   * For a joined line (shared/joinedLines.ts) that gave the person's row its category, the row's
   * saying nothing: the category it had, and the one it was given. Separate and undoing the line's
   * import give the first back while the row still has the second.
   */
  fill?: { before: SecondCategory; given: SecondCategory };
}

const EMPTY_DETAIL: TransferReviewDetail = {
  reasons: [],
  gap: 0,
  shape: 'b',
  bothMoves: true,
  secondLeg: 'to',
  secondStatement: false,
  destinations: [],
  restore: null,
};

const idOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
const textOf = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

/** A stored `detail`, read leniently: a field it lacks takes its default. */
export function readReviewDetail(raw: unknown): TransferReviewDetail {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...EMPTY_DETAIL };
  const d = parsed as Record<string, unknown>;
  const restore =
    d.restore && typeof d.restore === 'object' && !Array.isArray(d.restore)
      ? (d.restore as Record<string, unknown>)
      : null;
  const filed = readFiledMark(restore?.filed);
  const second =
    d.second && typeof d.second === 'object' && !Array.isArray(d.second)
      ? (d.second as Record<string, unknown>)
      : null;
  const secondFiled = readFiledMark(second?.filed);
  const fill =
    d.fill && typeof d.fill === 'object' && !Array.isArray(d.fill)
      ? (d.fill as Record<string, unknown>)
      : null;
  const categoryOf = (value: unknown): SecondCategory => {
    const given =
      value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    const filed = readFiledMark(given.filed);
    return {
      category_id: idOrNull(given.category_id),
      category_name: textOf(given.category_name),
      ...(filed ? { filed } : {}),
    };
  };
  return {
    reasons: Array.isArray(d.reasons)
      ? (d.reasons.filter((r) => typeof r === 'string') as TransferReviewReason[])
      : [],
    gap: typeof d.gap === 'number' && Number.isFinite(d.gap) ? d.gap : 0,
    shape: d.shape === 'a' || d.shape === 'c' ? d.shape : 'b',
    bothMoves: d.bothMoves !== false,
    secondLeg: d.secondLeg === 'from' ? 'from' : 'to',
    secondStatement: d.secondStatement === true,
    destinations: Array.isArray(d.destinations) ? d.destinations.map(idOrNull) : [],
    restore: restore
      ? {
          type: textOf(restore.type),
          account_id: idOrNull(restore.account_id),
          transfer_account_id: idOrNull(restore.transfer_account_id),
          category_id: idOrNull(restore.category_id),
          category_name: textOf(restore.category_name),
          date: textOf(restore.date),
          transfer_date: textOf(restore.transfer_date) || null,
          description: textOf(restore.description),
          notes: textOf(restore.notes),
          note_line: textOf(restore.note_line) || null,
          ...(filed ? { filed } : {}),
        }
      : null,
    ...(second
      ? {
          second: {
            category_id: idOrNull(second.category_id),
            category_name: textOf(second.category_name),
            ...(secondFiled ? { filed: secondFiled } : {}),
          },
        }
      : {}),
    ...(fill ? { fill: { before: categoryOf(fill.before), given: categoryOf(fill.given) } } : {}),
  };
}

export function writeReviewDetail(detail: TransferReviewDetail): string {
  return JSON.stringify(detail);
}

/** The transaction fields a decision reads and writes. */
export interface ReviewTransaction {
  id: number;
  date: string;
  description: string | null;
  amount: number;
  currency: string | null;
  type: string;
  account_id: number | null;
  transfer_account_id: number | null;
  category_id: number | null;
  notes: string | null;
  transfer_date?: string | null;
  import_id?: string | null;
  reconciled?: number | null;
  reconciled_at?: string | null;
  transfer_reconciled?: number | null;
  transfer_reconciled_at?: string | null;
  /** What the app filed it by, when it did (shared/filedBy.ts). */
  filed_by?: string | null;
  filed_category_id?: number | null;
  filed_at?: string | null;
}

// ---- Each leg's cleared state -----------------------------------------------------------------

/** A leg's cleared state: `reconciled` for the leg leaving `date`'s account, `transfer_*` arriving. */
export interface ClearedState {
  reconciled: number;
  reconciled_at: string | null;
}

export interface TransferClearedStates {
  reconciled: number;
  reconciled_at: string | null;
  transfer_reconciled: number;
  transfer_reconciled_at: string | null;
}

const clearedOf = (reconciled: unknown, at: unknown): ClearedState => ({
  reconciled: Number(reconciled) === 1 ? 1 : 0,
  reconciled_at: typeof at === 'string' && at !== '' ? at : null,
});

/** A row's own cleared state, as one leg. */
export function ownClearedState(row: {
  reconciled?: unknown;
  reconciled_at?: unknown;
}): ClearedState {
  return clearedOf(row.reconciled, row.reconciled_at);
}

/**
 * The linked transfer's two cleared states: the leaving leg's on `reconciled`, the arriving leg's
 * on `transfer_reconciled`. Each row brings its own, so a cleared row stays cleared on its own leg
 * whichever row is kept.
 */
export function linkedClearedStates(
  keptLeg: 'from' | 'to',
  kept: ClearedState,
  other: ClearedState
): TransferClearedStates {
  const [leaving, arriving] = keptLeg === 'from' ? [kept, other] : [other, kept];
  return {
    reconciled: leaving.reconciled,
    reconciled_at: leaving.reconciled_at,
    transfer_reconciled: arriving.reconciled,
    transfer_reconciled_at: arriving.reconciled_at,
  };
}

/** Unlinking: each row takes back the cleared state of its own leg. */
export function unlinkedClearedStates(
  keptLeg: 'from' | 'to',
  row: {
    reconciled?: unknown;
    reconciled_at?: unknown;
    transfer_reconciled?: unknown;
    transfer_reconciled_at?: unknown;
  }
): { kept: ClearedState; second: ClearedState } {
  const leaving = clearedOf(row.reconciled, row.reconciled_at);
  const arriving = clearedOf(row.transfer_reconciled, row.transfer_reconciled_at);
  return keptLeg === 'from'
    ? { kept: leaving, second: arriving }
    : { kept: arriving, second: leaving };
}

/** The leg the kept row records, from the leg the second row records. */
export function keptLegOf(detail: Pick<TransferReviewDetail, 'secondLeg'>): 'from' | 'to' {
  return detail.secondLeg === 'from' ? 'to' : 'from';
}

/** The source fields unlinking reads. */
export interface ReviewSource {
  id: number;
  transaction_id: number | null;
  side?: string | null;
  status?: string | null;
  posted_date?: string | null;
  raw_amount?: number | null;
  raw_currency?: string | null;
  raw_description?: string | null;
  raw_account?: string | null;
  raw_counterparty?: string | null;
  raw_type?: string | null;
  raw_category?: string | null;
  import_id?: string | null;
}

// ---- The list ---------------------------------------------------------------------------------

/** One row of a review item, as the list shows it. */
export interface TransferReviewRowView {
  transaction_id: number;
  source_id: number | null;
  date: string;
  description: string;
  amount: number;
  currency: string;
  type: string;
  account_id: number | null;
  account: string | null;
  transfer_account_id: number | null;
  transfer_account: string | null;
}

/** One open item, as the list and the MCP show it. */
export interface TransferReviewItem {
  id: number;
  kind: string;
  reason: string;
  reasons: TransferReviewReason[];
  /** Days between the two rows. */
  gap: number;
  rows: TransferReviewRowView[];
  proposal: {
    from_account_id: number | null;
    from_account: string | null;
    to_account_id: number | null;
    to_account: string | null;
    amount: number;
    currency: string;
    date: string;
    transfer_date: string | null;
    description: string;
  };
  /** For a card top-up: the accounts the money may have reached. */
  destinations: Array<{ account_id: number; account: string | null }>;
  /** Linking the section "as suggested" links this item. */
  suggested: boolean;
  /** For a card top-up: how many other open items share its route. */
  same_route: number;
  created_at: string;
}

/** An item as the "as suggested" pass reads it. */
function suggestable(review: TransferReviewRow): SuggestableItem {
  const detail = readReviewDetail(review.detail);
  return {
    id: review.id,
    kind: review.kind,
    firstTransactionId: review.first_transaction_id,
    secondTransactionId: review.second_transaction_id,
    gap: detail.gap,
    bothMoves: detail.bothMoves,
    suggestedTo: review.proposed_to_account_id,
  };
}

/** The open items "as suggested" links in one section. */
export function suggestedReviews(open: readonly TransferReviewRow[]): TransferReviewRow[] {
  const byId = new Map(open.map((review) => [review.id, review]));
  return suggestedLinks(open.map(suggestable)).map((item) => byId.get(item.id)!);
}

const routeKey = (review: TransferReviewRow): string => {
  const destinations = readReviewDetail(review.detail)
    .destinations.map((id) => String(id ?? ''))
    .sort();
  return `${review.proposed_from_account_id ?? ''}>${destinations.join(',')}`;
};

/**
 * The other open card or wallet items on the same route as `review`: from the same account, to the
 * same two accounts. "The N others like this" in the review list.
 */
export function sameRouteReviews(
  open: readonly TransferReviewRow[],
  review: TransferReviewRow
): TransferReviewRow[] {
  if (review.kind !== 'card_wallet') return [];
  const key = routeKey(review);
  return open.filter(
    (other) =>
      other.id !== review.id &&
      other.kind === 'card_wallet' &&
      other.status === 'open' &&
      routeKey(other) === key
  );
}

/**
 * The profile's open items with the rows they name, the oldest first, and a count per section. A
 * waiting item names one row: a sub-account row whose funding move no import has brought yet.
 */
export function transferReviewList(
  open: readonly TransferReviewRow[],
  transactions: ReadonlyMap<number, ReviewTransaction>,
  accountName: (id: number | null) => string | null
): {
  items: TransferReviewItem[];
  counts: { pair: number; card_wallet: number; waiting: number };
} {
  const live = open.filter(
    (review) =>
      review.status === 'open' &&
      review.first_transaction_id !== null &&
      transactions.has(review.first_transaction_id) &&
      (review.kind === 'waiting'
        ? review.second_transaction_id === null
        : review.second_transaction_id !== null && transactions.has(review.second_transaction_id))
  );
  const suggested = new Set<number>([
    ...suggestedReviews(live.filter((review) => review.kind === 'pair')).map((r) => r.id),
    ...live
      .filter((review) => review.kind === 'card_wallet' && review.proposed_to_account_id !== null)
      .map((review) => review.id),
  ]);
  const rowView = (id: number, sourceId: number | null): TransferReviewRowView => {
    const t = transactions.get(id)!;
    return {
      transaction_id: t.id,
      source_id: sourceId,
      date: t.date,
      description: textOf(t.description),
      amount: Number(t.amount) || 0,
      currency: textOf(t.currency),
      type: t.type,
      account_id: t.account_id,
      account: accountName(t.account_id),
      transfer_account_id: t.transfer_account_id,
      transfer_account: accountName(t.transfer_account_id),
    };
  };
  const items = [...live]
    .sort((a, b) => a.proposed_date.localeCompare(b.proposed_date) || a.id - b.id)
    .map((review): TransferReviewItem => {
      const detail = readReviewDetail(review.detail);
      return {
        id: review.id,
        kind: review.kind,
        reason: review.reason,
        reasons: detail.reasons,
        gap: detail.gap,
        rows:
          review.second_transaction_id === null
            ? [rowView(review.first_transaction_id!, review.first_source_id)]
            : [
                rowView(review.first_transaction_id!, review.first_source_id),
                rowView(review.second_transaction_id, review.second_source_id),
              ],
        proposal: {
          from_account_id: review.proposed_from_account_id,
          from_account: accountName(review.proposed_from_account_id),
          to_account_id: review.proposed_to_account_id,
          to_account: accountName(review.proposed_to_account_id),
          amount: Number(review.proposed_amount) || 0,
          currency: review.proposed_currency,
          date: review.proposed_date,
          transfer_date: review.proposed_transfer_date,
          description: review.proposed_description,
        },
        destinations: detail.destinations
          .filter((id): id is number => id !== null)
          .map((id) => ({ account_id: id, account: accountName(id) })),
        suggested: suggested.has(review.id),
        same_route: sameRouteReviews(live, review).length,
        created_at: textOf(review.created_at),
      };
    });
  return {
    items,
    counts: {
      pair: items.filter((item) => item.kind === 'pair').length,
      card_wallet: items.filter((item) => item.kind === 'card_wallet').length,
      waiting: items.filter((item) => item.kind === 'waiting').length,
    },
  };
}

// ---- Linking a review item --------------------------------------------------------------------

/** What linking one review item writes. */
export interface ReviewLinkPlan {
  reviewId: number;
  /** The transaction that becomes the transfer. */
  keptId: number;
  /** The transaction whose sources move onto the kept one, and which is then deleted. */
  otherId: number;
  kept: {
    type: 'transfer';
    account_id: number;
    transfer_account_id: number;
    category_id: null;
    date: string;
    transfer_date: string | null;
    description: string;
    notes: string;
  } & TransferClearedStates;
  /** The item as it is stored once linked. */
  record: {
    status: 'linked';
    first_transaction_id: number;
    second_transaction_id: number;
    proposed_from_account_id: number;
    proposed_to_account_id: number;
    proposed_amount: number;
    proposed_currency: string;
    proposed_date: string;
    proposed_transfer_date: string | null;
    proposed_description: string;
    detail: string;
  };
  /** Accounts whose balance changes. */
  accounts: number[];
}

export interface PlanRefusal {
  status: 400 | 404 | 409 | 422;
  error: string;
}

/** Who filed the two rows of a link before it, for unlinking to put back; nothing for a person. */
function filedBefore(row: ReviewTransaction | StoredCandidateTransaction): { filed?: FiledMark } {
  const filed = filedMarkOf(row);
  return filed ? { filed } : {};
}
/** The category of a link's second row before it, for the same. */
function secondBefore(row: ReviewTransaction | StoredCandidateTransaction): SecondCategory {
  return { category_id: idOrNull(row.category_id), category_name: '', ...filedBefore(row) };
}

/**
 * Linking an open item: the first row becomes the transfer from the proposed account to the
 * proposed one (for a card top-up, to the account the person picked, one of the two the rows name),
 * dated by its legs, with the description a bank phrase loses to the other row's memo and the other
 * row's text added to the notes under its label. Refused when the item is decided, a row is gone,
 * or a card top-up has no account picked.
 */
export function planReviewLink(args: {
  review: TransferReviewRow;
  first: ReviewTransaction | undefined;
  second: ReviewTransaction | undefined;
  /** For a card top-up: the account the money reached. Absent: the suggested one. */
  to: number | null;
  accountName: (id: number | null) => string | null;
}): ReviewLinkPlan | PlanRefusal {
  const { review, first, second } = args;
  if (review.status !== 'open') {
    return { status: 409, error: TRANSFER_REVIEW_MESSAGES.notOpen(review.id) };
  }
  // One row, and nothing to link it with until an import brings the move that funded it.
  if (review.kind === 'waiting') {
    return { status: 409, error: TRANSFER_REVIEW_MESSAGES.waiting(review.id) };
  }
  if (!first || !second || first.id === second.id) {
    return { status: 409, error: TRANSFER_REVIEW_MESSAGES.rowsGone(review.id) };
  }
  const detail = readReviewDetail(review.detail);
  let to = review.proposed_to_account_id;
  if (review.kind === 'card_wallet') {
    const choices = detail.destinations.filter((id): id is number => id !== null);
    const picked = args.to ?? to;
    if (picked === null || !choices.includes(picked)) {
      return { status: 400, error: TRANSFER_REVIEW_MESSAGES.pickAccount(review.id) };
    }
    to = picked;
  }
  const from = review.proposed_from_account_id;
  if (from === null || to === null || from === to) {
    return { status: 409, error: TRANSFER_REVIEW_MESSAGES.rowsGone(review.id) };
  }
  // Dated by the legs: the day the money left, and the day it arrived when that differs.
  const leaving = detail.secondLeg === 'from' ? second : first;
  const arriving = leaving === first ? second : first;
  const date = leaving.date;
  const transferDate = arriving.date !== date ? arriving.date : null;
  const firstText = textOf(first.description);
  const secondText = textOf(second.description);
  const description = linkedDescription(firstText, secondText);
  const label = linkedNoteLabel(
    args.accountName(detail.secondLeg === 'from' ? from : to) ?? 'Other',
    detail.secondStatement
  );
  const firstNotes = textOf(first.notes);
  const notes = linkedNotes(firstNotes, description, label, secondText);
  const restore: StoredLinkRestore = {
    type: first.type,
    account_id: first.account_id,
    transfer_account_id: first.transfer_account_id,
    category_id: first.category_id,
    category_name: '',
    date: first.date,
    transfer_date: first.transfer_date ?? null,
    description: firstText,
    notes: firstNotes,
    note_line: notes === firstNotes ? null : linkedNoteLine(description, label, secondText),
    ...filedBefore(first),
  };
  const amount = Math.abs(Number(first.amount) || 0);
  return {
    reviewId: review.id,
    keptId: first.id,
    otherId: second.id,
    kept: {
      type: 'transfer',
      account_id: from,
      transfer_account_id: to,
      category_id: null,
      date,
      transfer_date: transferDate,
      description,
      notes,
      ...linkedClearedStates(keptLegOf(detail), ownClearedState(first), ownClearedState(second)),
    },
    record: {
      status: 'linked',
      first_transaction_id: first.id,
      second_transaction_id: first.id,
      proposed_from_account_id: from,
      proposed_to_account_id: to,
      proposed_amount: amount,
      proposed_currency: textOf(first.currency) || review.proposed_currency,
      proposed_date: date,
      proposed_transfer_date: transferDate,
      proposed_description: description,
      detail: writeReviewDetail({ ...detail, restore, second: secondBefore(second) }),
    },
    accounts: [
      ...new Set(
        [
          first.account_id,
          first.transfer_account_id,
          second.account_id,
          second.transfer_account_id,
          from,
          to,
        ].filter((id): id is number => id !== null)
      ),
    ],
  };
}

/** The items one decision covers, and the account each card top-up is linked to. */
export function decisionTargets(
  open: readonly TransferReviewRow[],
  review: TransferReviewRow,
  decision: Pick<TransferDecision, 'action' | 'to' | 'sameRoute'>
): Array<{ review: TransferReviewRow; to: number | null }> {
  const targets = [{ review, to: decision.to }];
  if (decision.sameRoute && review.kind === 'card_wallet') {
    const to = decision.to ?? review.proposed_to_account_id;
    for (const other of sameRouteReviews(open, review)) targets.push({ review: other, to });
  }
  return targets;
}

/** What a decision did, or would do on a dry run, as both runtimes answer it. */
export interface TransferDecisionResult {
  dry_run: boolean;
  /** One entry per item linked: the transfer it became and the transaction merged into it. */
  linked: Array<{ review_id: number; transaction_id: number; removed_transaction_id: number }>;
  kept_apart: number[];
  dismissed: number[];
  /** Items of the same route or section that could not be decided, and why. */
  skipped: Array<{ review_id: number; error: string }>;
}

export function emptyDecisionResult(dryRun: boolean): TransferDecisionResult {
  return { dry_run: dryRun, linked: [], kept_apart: [], dismissed: [], skipped: [] };
}

// ---- Unlinking --------------------------------------------------------------------------------

/** What unlinking a transfer writes, before the second row is read again. */
export interface UnlinkPlan {
  keptId: number;
  /** The kept row's fields as unlinking leaves them. */
  kept: {
    type: string;
    account_id: number | null;
    transfer_account_id: number | null;
    category_id: number | null;
    /** The category's name, for finding it when `category_id` is null or stands for none now. */
    category_name: string;
    date: string;
    transfer_date: string | null;
    description: string;
    notes: string;
  } & TransferClearedStates;
  /** What the app filed the kept row by, under the category unlinking leaves it (filedColumns). */
  keptFiled: FiledMark | null;
  /** The category the second row had; null when the link's record does not say. */
  second: SecondCategory | null;
  /** The second row's cleared state: the one its leg had in the transfer. */
  secondCleared: ClearedState;
  /** The source the second row is rebuilt from. */
  secondSource: ReviewSource;
  /** The kept row's own source. */
  firstSource: ReviewSource;
  /** The second row as an import row, to read with the rules of the day. */
  row: ImportRowFields;
  /** The linked record to turn into a kept-apart decision, or null to store a new one. */
  recordId: number | null;
  pairKey: string;
}

/**
 * Unlinking a transfer that holds two sources: the record of its link names the second one (else
 * the newer source is). Each field of the kept row that still reads as linking left it gets its
 * value from before; a field changed since keeps the change. The labelled line linking added to
 * the notes comes out.
 */
export function planUnlink(args: {
  transaction: ReviewTransaction;
  /** The transaction's active sources. */
  sources: readonly ReviewSource[];
  /** The record of its link, if one is stored. */
  record: TransferReviewRow | null;
}): UnlinkPlan | PlanRefusal {
  const { transaction: t, record } = args;
  const sources = [...args.sources].sort((a, b) => a.id - b.id);
  if (sources.length < 2) {
    return { status: 409, error: TRANSFER_REVIEW_MESSAGES.notLinked(t.id) };
  }
  const named =
    record && record.second_source_id !== null
      ? sources.find((source) => source.id === record.second_source_id)
      : undefined;
  const secondSource = named ?? sources[sources.length - 1]!;
  const firstSource =
    (record && sources.find((s) => s.id === record.first_source_id && s.id !== secondSource.id)) ||
    sources.find((source) => source.id !== secondSource.id)!;
  const detail = record ? readReviewDetail(record.detail) : null;
  const restore = detail ? detail.restore : null;
  // Without a record, the kept row is read as the leg leaving its account.
  const cleared = unlinkedClearedStates(detail ? keptLegOf(detail) : 'from', t);
  const kept: UnlinkPlan['kept'] = {
    reconciled: cleared.kept.reconciled,
    reconciled_at: cleared.kept.reconciled_at,
    transfer_reconciled: 0,
    transfer_reconciled_at: null,
    type: t.type,
    account_id: t.account_id,
    transfer_account_id: t.transfer_account_id,
    category_id: t.category_id,
    category_name: '',
    date: t.date,
    transfer_date: t.transfer_date ?? null,
    description: textOf(t.description),
    notes: textOf(t.notes),
  };
  let keptFiled = filedMarkOf(t);
  if (restore && record) {
    const stillLinked =
      t.type === 'transfer' &&
      t.account_id === record.proposed_from_account_id &&
      t.transfer_account_id === record.proposed_to_account_id;
    if (stillLinked) {
      kept.type = restore.type || t.type;
      kept.account_id = restore.account_id;
      kept.transfer_account_id = restore.transfer_account_id;
      kept.category_id = restore.category_id;
      kept.category_name = restore.category_name;
      keptFiled = restore.filed ?? null;
    }
    if (t.date === record.proposed_date) kept.date = restore.date || t.date;
    if ((t.transfer_date ?? null) === (record.proposed_transfer_date ?? null)) {
      kept.transfer_date = restore.transfer_date;
    }
    if (textOf(t.description) === record.proposed_description) {
      kept.description = restore.description;
    }
    kept.notes = notesWithoutLine(textOf(t.notes), restore.note_line);
  } else {
    // No record of the link: the row keeps what it reads, without a second leg's date.
    kept.transfer_date = null;
  }
  return {
    keptId: t.id,
    kept,
    keptFiled,
    second: detail?.second ?? null,
    secondCleared: cleared.second,
    secondSource,
    firstSource,
    row: sourceRowFields(secondSource),
    recordId: record ? record.id : null,
    pairKey: transferPairKey(firstSource.id, secondSource.id),
  };
}

/** A source's row as an import row: the cells it was read from, as its raw fields keep them. */
export function sourceRowFields(source: ReviewSource): ImportRowFields {
  const type = textOf(source.raw_type).trim();
  const counterparty = textOf(source.raw_counterparty);
  const income = type.toLowerCase() === 'income';
  return {
    date: textOf(source.posted_date),
    description: textOf(source.raw_description),
    amount: Number(source.raw_amount) || 0,
    currency: textOf(source.raw_currency),
    type: type || undefined,
    category: textOf(source.raw_category),
    means_of_payment: textOf(source.raw_account),
    beneficiary: income ? '' : counterparty,
    payor: income ? counterparty : '',
  };
}

/** Why the second row cannot be read again. */
export const UNLINK_MESSAGES = {
  unreadable: (id: number) =>
    `The second row of transaction ${id} no longer reads as a row with the rules of today, so it cannot be split off.`,
  accountGone: (id: number) =>
    `The second row of transaction ${id} names an account that is no longer in the app, so it cannot be split off.`,
} as const;

/**
 * The second row read again by the planner (planImport over `UnlinkPlan.row`, with no stored rows,
 * no sources, nothing linked and no category made): its one planned row, or why there is none.
 */
export function rebuiltRow(plan: ImportPlan, transactionId: number): PlannedRow | PlanRefusal {
  const row = plan.rows[0];
  if (plan.rows.length !== 1 || !row) {
    return { status: 422, error: UNLINK_MESSAGES.unreadable(transactionId) };
  }
  const planned = (ref: PlannedRow['account']) => ref !== null && 'planned' in ref;
  if (planned(row.account) || planned(row.transferAccount) || row.account === null) {
    return { status: 422, error: UNLINK_MESSAGES.accountGone(transactionId) };
  }
  return row;
}

/**
 * The category a row had before a link, while the profile has it: by id, else the one its name
 * stands for on a row of `type` (shared/importCategories.ts), else none.
 */
export function categoryBeforeLink(
  before: { category_id: number | null; category_name: string },
  type: string,
  categories: ReadonlyArray<{ id: number; name: string; type?: string | null }>
): number | null {
  const same = categories.find((category) => category.id === before.category_id);
  return (same ?? categoryForImportRow(categories, before.category_name, type))?.id ?? null;
}

/**
 * The second row's category once it is a row of its own again: the one it had before the link,
 * while the profile has it. Read from its source where the link's record does not say, and for a
 * row that reads as a transfer or a held sub-account row today.
 */
export function rebuiltRowCategory(
  plan: Pick<UnlinkPlan, 'second'>,
  row: PlannedRow,
  held: HeldRow | null,
  categories: ReadonlyArray<{ id: number; name: string; type?: string | null }>
): { category_id: number | null; filed: FiledMark | null } {
  const read = row.category !== null && 'id' in row.category ? row.category.id : null;
  const before = plan.second;
  if (!before || held || row.type === 'transfer') return { category_id: read, filed: null };
  return {
    category_id: categoryBeforeLink(before, row.type, categories),
    filed: before.filed ?? null,
  };
}

// ---- Held rows a link lets go of --------------------------------------------------------------

/** Whether `name` is the category held sub-account rows file under (SUB_ACCOUNT_CATEGORY). */
export function isHeldCategoryName(name: unknown): boolean {
  return textOf(name).trim().toLowerCase() === SUB_ACCOUNT_CATEGORY.toLowerCase();
}

/** A row a link let go of that files under SUB_ACCOUNT_CATEGORY: a held sub-account row again. */
export interface HeldRow {
  /** The row's own source: its waiting item's key. */
  sourceId: number;
  type: 'income' | 'expense';
  accountId: number | null;
  amount: number;
  currency: string;
  date: string;
  description: string;
}

/** The rows an unlink lets go of that wait again, and whether SUB_ACCOUNT_CATEGORY must be made. */
export interface UnlinkHeldRows {
  kept: HeldRow | null;
  rebuilt: HeldRow | null;
  /** The second row reads as held, and the profile has no such category of its type yet. */
  makeHeldCategory: boolean;
}

const heldType = (type: unknown): HeldRow['type'] | null =>
  type === 'income' || type === 'expense' ? type : null;

/**
 * Which rows come out of a link as held sub-account rows (shared/importPlan.ts): the kept row put
 * back under SUB_ACCOUNT_CATEGORY, and the second row read again into it. Each waits again for the
 * move that funded it. A held second row needs the category even where no category is made
 * otherwise: without it the row would count as income or spending.
 */
export function unlinkHeldRows(args: {
  plan: UnlinkPlan;
  transaction: ReviewTransaction;
  /** The kept row's category as unlinking leaves it. */
  keptCategoryId: number | null;
  /** The second row, read again. */
  row: PlannedRow;
  categories: ReadonlyArray<{ id: number; name: string }>;
}): UnlinkHeldRows {
  const { plan, transaction, row } = args;
  const nameOf = (id: number | null) =>
    id === null ? '' : (args.categories.find((category) => category.id === id)?.name ?? '');
  const keptType = heldType(plan.kept.type);
  const kept: HeldRow | null =
    keptType !== null && isHeldCategoryName(nameOf(args.keptCategoryId))
      ? {
          sourceId: plan.firstSource.id,
          type: keptType,
          accountId: plan.kept.account_id,
          amount: Math.abs(Number(transaction.amount) || 0),
          currency: textOf(transaction.currency),
          date: plan.kept.date,
          description: plan.kept.description,
        }
      : null;
  const rebuiltType = heldType(row.type);
  const category = row.category;
  const toMake = category !== null && 'make' in category && isHeldCategoryName(category.make);
  const filed = category !== null && 'id' in category && isHeldCategoryName(nameOf(category.id));
  const rebuilt: HeldRow | null =
    rebuiltType !== null && (toMake || filed)
      ? {
          sourceId: plan.secondSource.id,
          type: rebuiltType,
          accountId: row.account !== null && 'id' in row.account ? row.account.id : null,
          amount: Math.abs(row.amount),
          currency: row.currency,
          date: row.date,
          description: row.description,
        }
      : null;
  return { kept, rebuilt, makeHeldCategory: rebuilt !== null && toMake };
}

/** A waiting item's stored fields, but its row's transaction and the profile. */
export type HeldWaitingItem = Omit<
  TransferReviewRow,
  'id' | 'profile_id' | 'first_transaction_id' | 'created_at' | 'decided_at'
>;

/**
 * The waiting item a held sub-account row gets back when a link it was in comes apart, by unlinking
 * or by undoing an import: one row, waiting for the move that funded it, as the import that held it
 * wrote it (shared/importPlan.ts). Both runtimes add it unless the row has one already: an item
 * someone decided stays as they left it.
 */
export function heldRowWaitingItem(row: HeldRow, settings: LinkSettings): HeldWaitingItem {
  const leaving = row.type === 'expense';
  return {
    kind: 'waiting',
    status: 'open',
    first_source_id: row.sourceId,
    second_transaction_id: null,
    second_source_id: null,
    pair_key: waitingPairKey(row.sourceId),
    proposed_from_account_id: leaving ? row.accountId : null,
    proposed_to_account_id: leaving ? null : row.accountId,
    proposed_amount: row.amount,
    proposed_currency: row.currency,
    proposed_date: row.date,
    proposed_transfer_date: null,
    proposed_description: row.description,
    reason: transferReviewReason(['sub_account'], settings),
    detail: writeReviewDetail({
      reasons: ['sub_account'],
      gap: 0,
      shape: 'a',
      bothMoves: false,
      secondLeg: leaving ? 'to' : 'from',
      secondStatement: false,
      destinations: [],
      restore: null,
    }),
  };
}

/**
 * The held sub-account rows a pair someone kept apart or dismissed lets go of: each row the item
 * names that files under SUB_ACCOUNT_CATEGORY as income or spending waits again for the move that
 * funded it (heldRowWaitingItem), as when a link it was in comes apart. The import gave such a row
 * no waiting item of its own while the pair stood for it. Deciding a waiting item is the person's
 * answer about its row, so it gives nothing back.
 */
export function heldRowsOfDecidedPair(
  review: TransferReviewRow,
  transactions: ReadonlyMap<number, ReviewTransaction>,
  categoryName: (id: number | null) => string
): Array<HeldRow & { transactionId: number }> {
  if (review.kind === 'waiting') return [];
  const named: Array<[number | null, number | null]> = [
    [review.first_transaction_id, review.first_source_id],
    [review.second_transaction_id, review.second_source_id],
  ];
  const held: Array<HeldRow & { transactionId: number }> = [];
  for (const [transactionId, sourceId] of named) {
    if (transactionId === null || sourceId === null) continue;
    const row = transactions.get(transactionId);
    const type = row ? heldType(row.type) : null;
    if (!row || type === null || !isHeldCategoryName(categoryName(row.category_id))) continue;
    held.push({
      transactionId,
      sourceId,
      type,
      accountId: row.account_id,
      amount: Math.abs(Number(row.amount) || 0),
      currency: textOf(row.currency),
      date: row.date,
      description: textOf(row.description),
    });
  }
  return held;
}

/** What unlinking did, or would do on a dry run. */
export interface UnlinkResult {
  dry_run: boolean;
  transaction_id: number;
  /** The row split off: its new id, or null on a dry run. */
  rebuilt_transaction_id: number | null;
  /** The decision that keeps the pair apart from now on. */
  review_id: number | null;
  kept: UnlinkPlan['kept'];
  rebuilt: {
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

// ---- Stored-row candidate builder & cleanup scan ----------------------------------------------

/** A stored transaction as stored-row matching reads it (imports and the cleanup scan). */
export interface StoredCandidateTransaction {
  id?: number | null;
  date: unknown;
  description: unknown;
  amount: unknown;
  type: unknown;
  currency: unknown;
  account_id?: number | null;
  transfer_account_id?: number | null;
  category_id?: number | null;
  person_id?: number | null;
  notes?: unknown;
  transfer_date?: unknown;
  transfer_group_id?: unknown;
  filed_by?: unknown;
  filed_category_id?: unknown;
  filed_at?: unknown;
  reconciled?: unknown;
  reconciled_at?: unknown;
  transfer_reconciled?: unknown;
  transfer_reconciled_at?: unknown;
}

/** A stored source record as stored-row matching reads it. */
export interface StoredCandidateSource {
  id: number;
  transaction_id: number | null;
  side?: unknown;
  status?: unknown;
  raw_type?: unknown;
  raw_category?: unknown;
  raw_account?: unknown;
  raw_description?: unknown;
  raw_counterparty?: unknown;
  raw_fingerprint?: unknown;
  occurrence?: unknown;
}

/** A stored category as stored-row matching reads it. */
export interface StoredCandidateCategory {
  id: number;
  name: string;
  exclude_from_totals?: unknown;
  holds_loans?: unknown;
}

/** A stored person as stored-row matching reads it. */
export interface StoredCandidatePerson {
  id: number;
  name: string;
  name_key?: string;
}

/** A stored review or decision as stored-row matching reads it. */
export interface StoredCandidateReview {
  pair_key: unknown;
  status: unknown;
  proposed_from_account_id?: unknown;
  proposed_to_account_id?: unknown;
  proposed_amount?: unknown;
  proposed_currency?: unknown;
  proposed_date?: unknown;
  proposed_transfer_date?: unknown;
}

const keyText = (value: unknown): string => textOf(value).trim().toLowerCase();
const isExcludedFlag = (flag: unknown): boolean => flag === true || flag === 1 || flag === '1';

function storedSourceFingerprint(source: StoredCandidateSource): string | null {
  const fingerprint =
    typeof source.raw_fingerprint === 'string' && source.raw_fingerprint !== ''
      ? source.raw_fingerprint
      : null;
  const occurrence = Number(source.occurrence);
  return fingerprint !== null && Number.isSafeInteger(occurrence) && occurrence > 0
    ? fingerprint
    : null;
}

/**
 * Stored rows that can take part in transfer matching: transactions with exactly one active source
 * and no `transfer_group_id` (rows with two sources are linked already; rows typed in the app have
 * no source to key a pair on; cross-profile halves never link within one profile). Shared by
 * `shared/importPlan.ts` (step 5, windowed to the import's dates) and `planStoredTransferScan`
 * (over the whole profile).
 */
export function storedLinkCandidates<
  T extends StoredCandidateTransaction,
  S extends StoredCandidateSource,
>(args: {
  transactions: ReadonlyArray<T>;
  sources: ReadonlyArray<S>;
  categories: ReadonlyArray<StoredCandidateCategory>;
  people?: ReadonlyArray<StoredCandidatePerson>;
  transferRules: TransferRuleSet | null;
  defaultCurrency: string;
  /** Optional inclusive day-number window (`linkDayNumber`). Absent: every stored row. */
  dayRange?: { first: number; last: number };
}): {
  candidates: LinkCandidate[];
  byRef: Map<string, { transaction: T; source: S }>;
} {
  const categoryById = new Map(args.categories.map((category) => [category.id, category]));
  const personKeyById = new Map<number, string>();
  for (const person of args.people ?? []) {
    const key = person.name_key || personNameKey(person.name);
    if (key) personKeyById.set(person.id, key);
  }
  const excludedNames = new Set<string>();
  const loanNames = new Set<string>();
  for (const category of args.categories) {
    if (isExcludedFlag(category.exclude_from_totals)) excludedNames.add(keyText(category.name));
    if (isExcludedFlag(category.holds_loans)) loanNames.add(keyText(category.name));
  }
  const heldKey = keyText(SUB_ACCOUNT_CATEGORY);
  const rules = args.transferRules;
  const signalled = (...values: unknown[]): boolean =>
    rules !== null &&
    values.some((value) => {
      const said = textOf(value).trim();
      return said !== '' && (isTransfer(said, rules) || resolveCounterpart(said, rules) !== null);
    });

  const activeSources = new Map<number, S[]>();
  for (const source of args.sources) {
    if (
      source.status === 'deleted' ||
      source.status === 'held' ||
      typeof source.transaction_id !== 'number'
    ) {
      continue;
    }
    const list = activeSources.get(source.transaction_id);
    if (list) list.push(source);
    else activeSources.set(source.transaction_id, [source]);
  }

  const candidates: LinkCandidate[] = [];
  const byRef = new Map<string, { transaction: T; source: S }>();
  for (const stored of args.transactions) {
    if (typeof stored.id !== 'number') continue;
    if (typeof stored.transfer_group_id === 'string' && stored.transfer_group_id !== '') continue;
    const own = activeSources.get(stored.id);
    if (!own || own.length !== 1) continue;
    const source = own[0]!;
    const date = readImportDate(stored.date) || textOf(stored.date);
    const day = linkDayNumber(date);
    if (args.dayRange && !(day >= args.dayRange.first && day <= args.dayRange.last)) continue;
    const type = textOf(stored.type);
    const accountId = stored.account_id ?? null;
    const transferAccountId = stored.transfer_account_id ?? null;
    const kind =
      type === 'transfer' &&
      accountId !== null &&
      transferAccountId !== null &&
      accountId !== transferAccountId
        ? 'move'
        : accountId === null
          ? null
          : type === 'expense'
            ? 'out'
            : type === 'income'
              ? 'in'
              : null;
    if (kind === null) continue;
    const sourceSide = textOf(source.side);
    const rawType = keyText(source.raw_type);
    const side =
      sourceSide === 'from' || sourceSide === 'to'
        ? sourceSide
        : rawType === 'expense'
          ? 'from'
          : rawType === 'income'
            ? 'to'
            : null;
    const statement = sourceSide === 'from' || sourceSide === 'to';
    // A statement's row left without a category is matched by the word its cell came with, the
    // rules' guess or Other: two rows nobody has looked at are no sign of a move, as two that a
    // person left blank are.
    const categoryName =
      kind === 'move'
        ? ''
        : typeof stored.category_id === 'number'
          ? (categoryById.get(stored.category_id)?.name ?? '')
          : statement
            ? textOf(source.raw_category)
            : '';
    const category = keyText(categoryName) || null;
    const storedLoan = category !== null && loanNames.has(category);
    const storedPersonKey =
      storedLoan && typeof stored.person_id === 'number'
        ? (personKeyById.get(stored.person_id) ?? null)
        : null;
    const ref = `t${stored.id}`;
    candidates.push({
      ref,
      incoming: false,
      kind,
      from: kind === 'move' ? accountId : kind === 'out' ? accountId : null,
      to: kind === 'move' ? transferAccountId : kind === 'in' ? accountId : null,
      amount: Math.abs(Number(stored.amount)),
      currency: sourceCurrencyOf(stored.currency, args.defaultCurrency),
      date,
      side,
      statementAccount: statement
        ? kind === 'move'
          ? side === 'from'
            ? accountId
            : transferAccountId
          : accountId
        : null,
      fingerprint: storedSourceFingerprint(source),
      mop: keyText(source.raw_account),
      text: keyText(source.raw_description),
      category,
      categoryExcluded: category !== null && excludedNames.has(category),
      categoryLoan: storedLoan,
      personKey: storedPersonKey,
      transferSignal:
        category === heldKey || signalled(stored.description, source.raw_counterparty),
      rank: [0, kind === 'move' ? 0 : 1, rawType === 'transfer' ? 0 : 1, day, stored.id],
      sourceId: source.id,
    });
    byRef.set(ref, { transaction: stored, source });
  }
  return { candidates, byRef };
}

/** Stored pair decisions indexed by `pair_key`, as `matchTransfers` reads them. */
export function storedPairDecisions(
  reviews: ReadonlyArray<StoredCandidateReview>
): Map<string, StoredPairDecision> {
  const decisions = new Map<string, StoredPairDecision>();
  const toNumber = (value: unknown) =>
    value === null || value === undefined || value === '' ? null : Number(value);
  for (const review of reviews) {
    const key = textOf(review.pair_key);
    if (!key) continue;
    decisions.set(key, {
      status: textOf(review.status),
      proposal: proposalDigest({
        from: toNumber(review.proposed_from_account_id),
        to: toNumber(review.proposed_to_account_id),
        amount: Number(review.proposed_amount) || 0,
        currency: textOf(review.proposed_currency),
        date: textOf(review.proposed_date),
        transferDate: textOf(review.proposed_transfer_date) || null,
      }),
    });
  }
  return decisions;
}

/** One unique auto-linkable pair produced by the stored-row cleanup scan. */
export interface ScanLinkPlan {
  keptId: number;
  otherId: number;
  pairKey: string;
  kept: ReviewLinkPlan['kept'];
  record: {
    kind: 'pair';
    status: 'linked';
    first_transaction_id: number;
    first_source_id: number;
    second_transaction_id: number;
    second_source_id: number;
    pair_key: string;
    proposed_from_account_id: number;
    proposed_to_account_id: number;
    proposed_amount: number;
    proposed_currency: string;
    proposed_date: string;
    proposed_transfer_date: string | null;
    proposed_description: string;
    reason: '';
    detail: string;
  };
  accounts: number[];
}

/** One review item opened or resurfaced by the stored-row cleanup scan. */
export interface ScanReviewItem {
  kind: 'pair' | 'card_wallet';
  first_transaction_id: number;
  first_source_id: number;
  second_transaction_id: number;
  second_source_id: number;
  pair_key: string;
  proposed_from_account_id: number;
  proposed_to_account_id: number | null;
  proposed_amount: number;
  proposed_currency: string;
  proposed_date: string;
  proposed_transfer_date: string | null;
  proposed_description: string;
  reason: string;
  detail: string;
}

/** Sample item returned by `POST /api/transfer-reviews/scan` for dry-run previews and summaries. */
export interface TransferScanPreviewItem {
  action: 'link' | 'review';
  kind: 'pair' | 'card_wallet';
  from_account_id: number | null;
  from_account: string | null;
  to_account_id: number | null;
  to_account: string | null;
  amount: number;
  currency: string;
  date: string;
  transfer_date: string | null;
  description: string;
  reason: string;
  first_transaction_id: number;
  second_transaction_id: number;
}

/** Result of `POST /api/transfer-reviews/scan`, returned identically by both runtimes. */
export interface TransferScanResult {
  dry_run: boolean;
  linked: number;
  opened: number;
  skipped: number;
  items_preview: TransferScanPreviewItem[];
}

export interface StoredTransferScanPlan {
  links: ScanLinkPlan[];
  reviews: ScanReviewItem[];
  preview: TransferScanPreviewItem[];
}

const MAX_SCAN_PREVIEW_ITEMS = 20;
const MANUAL_LINK_REASON =
  'Both rows look like one move between your accounts. Review and link them into one transfer, or keep them apart.';

/**
 * Cleanup pass over already-stored rows: builds candidates for every stored transaction with one
 * active source and no `transfer_group_id`, runs `matchTransfers(..., { needsIncoming: false })`,
 * and plans the unique auto-links and review items. Both runtimes execute the returned plan under
 * their row guards.
 */
export function planStoredTransferScan<
  T extends StoredCandidateTransaction & { id: number },
  S extends StoredCandidateSource,
>(args: {
  transactions: ReadonlyArray<T>;
  sources: ReadonlyArray<S>;
  categories: ReadonlyArray<StoredCandidateCategory>;
  people?: ReadonlyArray<StoredCandidatePerson>;
  reviews: ReadonlyArray<StoredCandidateReview>;
  settings: LinkSettings;
  transferRules: TransferRuleSet | null;
  defaultCurrency: string;
  accountName: (id: number | null) => string | null;
  /** True (default): auto-link unique clear pairs; false: open them for review instead. */
  link?: boolean;
}): StoredTransferScanPlan {
  const autoLink = args.link !== false;
  // A row that holds a line joined to it (shared/joinedLines.ts) is a payment the person added,
  // and is never linked into a move: linking would change it.
  const joined = joinedRowIds(args.reviews);
  const { candidates, byRef } = storedLinkCandidates({
    transactions: args.transactions.filter((row) => !joined.has(row.id)),
    sources: args.sources,
    categories: args.categories,
    people: args.people,
    transferRules: args.transferRules,
    defaultCurrency: args.defaultCurrency,
  });
  const decisions = storedPairDecisions(args.reviews);
  const matches = matchTransfers(candidates, args.settings, { needsIncoming: false, decisions });

  const detailOf = (match: LinkMatch, restore: StoredLinkRestore | null): TransferReviewDetail => ({
    reasons: match.outcome === 'review' ? [...match.reasons] : [],
    gap: match.gap,
    shape: match.shape,
    bothMoves: match.kept.kind === 'move' && match.other.kind === 'move',
    secondLeg: match.other === match.fromLeg ? 'from' : 'to',
    secondStatement: match.other.statementAccount !== null,
    destinations: match.destinations ? [...match.destinations] : [],
    restore,
  });

  const links: ScanLinkPlan[] = [];
  const reviews: ScanReviewItem[] = [];
  const preview: TransferScanPreviewItem[] = [];

  const pushPreview = (item: TransferScanPreviewItem) => {
    if (preview.length < MAX_SCAN_PREVIEW_ITEMS) preview.push(item);
  };

  for (const match of matches) {
    const keptEntry = byRef.get(match.kept.ref);
    const otherEntry = byRef.get(match.other.ref);
    if (!keptEntry || !otherEntry) continue;
    const first = keptEntry.transaction;
    const firstSource = keptEntry.source;
    const second = otherEntry.transaction;
    const secondSource = otherEntry.source;
    if (first.id === second.id) continue;

    const firstText = textOf(first.description);
    const secondText = textOf(second.description);
    const description = linkedDescription(firstText, secondText);
    const pairKey = transferPairKey(firstSource.id, secondSource.id);
    const amount = Math.abs(Number(first.amount) || 0);
    const currency = sourceCurrencyOf(first.currency, args.defaultCurrency);

    if (match.outcome === 'link' && autoLink && match.to !== null) {
      const baseDetail = detailOf(match, null);
      const label = linkedNoteLabel(
        args.accountName(baseDetail.secondLeg === 'from' ? match.from : match.to) ?? 'Other',
        baseDetail.secondStatement
      );
      const firstNotes = textOf(first.notes);
      const notes = linkedNotes(firstNotes, description, label, secondText);
      const restore: StoredLinkRestore = {
        type: textOf(first.type),
        account_id: first.account_id ?? null,
        transfer_account_id: first.transfer_account_id ?? null,
        category_id: first.category_id ?? null,
        category_name: '',
        date: readImportDate(first.date) || textOf(first.date),
        transfer_date: textOf(first.transfer_date) || null,
        description: firstText,
        notes: firstNotes,
        note_line: notes === firstNotes ? null : linkedNoteLine(description, label, secondText),
        ...filedBefore(first),
      };
      const detail = { ...detailOf(match, restore), second: secondBefore(second) };
      links.push({
        keptId: first.id,
        otherId: second.id,
        pairKey,
        kept: {
          type: 'transfer',
          account_id: match.from,
          transfer_account_id: match.to,
          category_id: null,
          date: match.date,
          transfer_date: match.transferDate,
          description,
          notes,
          ...linkedClearedStates(
            keptLegOf(detail),
            ownClearedState(first),
            ownClearedState(second)
          ),
        },
        record: {
          kind: 'pair',
          status: 'linked',
          first_transaction_id: first.id,
          first_source_id: firstSource.id,
          second_transaction_id: first.id,
          second_source_id: secondSource.id,
          pair_key: pairKey,
          proposed_from_account_id: match.from,
          proposed_to_account_id: match.to,
          proposed_amount: amount,
          proposed_currency: currency,
          proposed_date: match.date,
          proposed_transfer_date: match.transferDate,
          proposed_description: description,
          reason: '',
          detail: writeReviewDetail(detail),
        },
        accounts: [
          ...new Set(
            [
              first.account_id ?? null,
              first.transfer_account_id ?? null,
              second.account_id ?? null,
              second.transfer_account_id ?? null,
              match.from,
              match.to,
            ].filter((id): id is number => id !== null)
          ),
        ],
      });
      pushPreview({
        action: 'link',
        kind: 'pair',
        from_account_id: match.from,
        from_account: args.accountName(match.from),
        to_account_id: match.to,
        to_account: args.accountName(match.to),
        amount,
        currency,
        date: match.date,
        transfer_date: match.transferDate,
        description,
        reason: '',
        first_transaction_id: first.id,
        second_transaction_id: second.id,
      });
    } else {
      const kind: 'pair' | 'card_wallet' = match.shape === 'c' ? 'card_wallet' : 'pair';
      const reason =
        match.outcome === 'review'
          ? transferReviewReason(match.reasons, args.settings)
          : MANUAL_LINK_REASON;
      reviews.push({
        kind,
        first_transaction_id: first.id,
        first_source_id: firstSource.id,
        second_transaction_id: second.id,
        second_source_id: secondSource.id,
        pair_key: pairKey,
        proposed_from_account_id: match.from,
        proposed_to_account_id: match.to,
        proposed_amount: amount,
        proposed_currency: currency,
        proposed_date: match.date,
        proposed_transfer_date: match.transferDate,
        proposed_description: description,
        reason,
        detail: writeReviewDetail(detailOf(match, null)),
      });
      pushPreview({
        action: 'review',
        kind,
        from_account_id: match.from,
        from_account: args.accountName(match.from),
        to_account_id: match.to,
        to_account: args.accountName(match.to),
        amount,
        currency,
        date: match.date,
        transfer_date: match.transferDate,
        description,
        reason,
        first_transaction_id: first.id,
        second_transaction_id: second.id,
      });
    }
  }

  return { links, reviews, preview };
}
