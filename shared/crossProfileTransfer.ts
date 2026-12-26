/**
 * crossProfileTransfer — shared validation, combined-view netting, and "Who owes whom" balance math.
 *
 * Cross-profile transfers move money from an account in Profile A to an account in Profile B
 * using two balanced transaction legs sharing a single `transfer_group_id`:
 *   - Outflow leg (Profile A): type = 'expense', decrements fromAccount balance.
 *   - Inflow leg (Profile B):  type = 'income',  increments toAccount balance.
 *
 * Roles:
 *   - 'borrowed':      Profile A lends to Profile B -> Profile B owes Profile A (+amount).
 *   - 'reimbursement': Profile A pays back Profile B -> reduces what Profile A owes Profile B (-amount).
 *   - 'standard':      Neutral inter-profile funding (e.g. Personal -> Joint), no IOU debt tracked.
 *
 * Combined household view netting:
 *   When a query spans multiple profiles (X-Profile-Ids), any `transfer_group_id` whose legs
 *   appear in 2+ selected profiles is internal to the household selection and nets to 0 spending
 *   and 0 income across Dashboard & Analytics aggregations while leaving account balances intact.
 */

import { CROSS_PROFILE_TRANSFER } from './crossProfileTransfer.messages';

export const TRANSFER_ROLES = ['standard', 'borrowed', 'reimbursement'] as const;

export type CrossProfileTransferRole = (typeof TRANSFER_ROLES)[number];

export interface CrossProfileTransferInput {
  fromProfileId: number;
  fromAccountId: number;
  toProfileId: number;
  toAccountId: number;
  amount: number;
  date: string;
  description: string;
  role: CrossProfileTransferRole;
  currency?: string;
  notes?: string;
}

export interface CrossProfileLeg {
  id: number;
  profile_id: number;
  account_id: number | null;
  type: string;
  amount: number;
  amount_local?: number | null;
  currency?: string;
  date: string;
  description: string;
  transfer_group_id: string | null;
  transfer_role: string | null;
}

export interface InterProfileDebt {
  /** Profile that owes money. */
  debtorProfileId: number;
  debtorProfileName: string;
  /** Profile that is owed money. */
  creditorProfileId: number;
  creditorProfileName: string;
  /** Positive net amount owed (in base currency). */
  amount: number;
}

export interface CrossProfileTransferGroupSummary {
  transferGroupId: string;
  role: CrossProfileTransferRole;
  date: string;
  description: string;
  amount: number;
  currency: string;
  fromProfileId: number;
  fromProfileName: string;
  toProfileId: number;
  toProfileName: string;
  fromTransactionId: number;
  toTransactionId: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCrossProfileTransferRole(value: unknown): value is CrossProfileTransferRole {
  return typeof value === 'string' && (TRANSFER_ROLES as readonly string[]).includes(value);
}

/** Category name automatically paired with each non-standard cross-profile role. */
export function categoryNameForTransferRole(role: CrossProfileTransferRole): string | null {
  if (role === 'borrowed') return 'Borrowed';
  if (role === 'reimbursement') return 'Reimbursements';
  return null;
}

function positiveInt(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function validateCrossProfileTransferInput(
  raw: unknown,
  defaultDate: string
): { ok: true; value: CrossProfileTransferInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.payload };
  }
  const b = raw as Record<string, unknown>;
  const fromProfileId = positiveInt(b.from_profile_id ?? b.fromProfileId);
  const fromAccountId = positiveInt(b.from_account_id ?? b.fromAccountId);
  const toProfileId = positiveInt(b.to_profile_id ?? b.toProfileId);
  const toAccountId = positiveInt(b.to_account_id ?? b.toAccountId);

  if (!fromProfileId || !fromAccountId) {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.from };
  }
  if (!toProfileId || !toAccountId) {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.to };
  }
  if (fromProfileId === toProfileId) {
    return {
      ok: false,
      error: CROSS_PROFILE_TRANSFER.same,
    };
  }

  const amount = typeof b.amount === 'number' ? b.amount : Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.amount };
  }
  const roundedAmount = Math.round(amount * 100) / 100;

  const rawDate = typeof b.date === 'string' && b.date.trim() ? b.date.trim() : defaultDate;
  if (!ISO_DATE_RE.test(rawDate)) {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.date };
  }

  const rawRole = b.role ?? b.transfer_role ?? 'borrowed';
  if (!isCrossProfileTransferRole(rawRole)) {
    return { ok: false, error: CROSS_PROFILE_TRANSFER.role };
  }

  const rawDesc = typeof b.description === 'string' ? b.description.trim() : '';
  const defaultDesc =
    rawRole === 'borrowed'
      ? 'Cross-profile loan'
      : rawRole === 'reimbursement'
        ? 'Cross-profile reimbursement'
        : 'Cross-profile transfer';
  const description = (rawDesc || defaultDesc).slice(0, 200);

  const currency =
    typeof b.currency === 'string' && b.currency.trim()
      ? b.currency.trim().toUpperCase().slice(0, 8)
      : undefined;
  const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 500) : '';

  return {
    ok: true,
    value: {
      fromProfileId,
      fromAccountId,
      toProfileId,
      toAccountId,
      amount: roundedAmount,
      date: rawDate,
      description,
      role: rawRole,
      currency,
      notes,
    },
  };
}

/**
 * Identify all `transfer_group_id`s that have legs in 2 or more distinct profiles
 * within `selectedProfileIds`. Those internal household legs net to 0 spending and
 * 0 income in combined household views.
 */
export function internalTransferGroupIds(
  rows: ReadonlyArray<{ profile_id: number; transfer_group_id?: string | null }>,
  selectedProfileIds: readonly number[]
): Set<string> {
  if (selectedProfileIds.length <= 1) return new Set();
  const selected = new Set(selectedProfileIds);
  const profilesByGroup = new Map<string, Set<number>>();
  for (const row of rows) {
    const gid = row.transfer_group_id;
    if (!gid || !selected.has(row.profile_id)) continue;
    let set = profilesByGroup.get(gid);
    if (!set) {
      set = new Set();
      profilesByGroup.set(gid, set);
    }
    set.add(row.profile_id);
  }
  const internal = new Set<string>();
  for (const [gid, pids] of profilesByGroup) {
    if (pids.size > 1) internal.add(gid);
  }
  return internal;
}

/** Filter out transactions belonging to internal cross-profile transfer pairs. */
export function excludeInternalTransferPairs<
  T extends { profile_id: number; transfer_group_id?: string | null },
>(rows: readonly T[], selectedProfileIds: readonly number[]): T[] {
  const internal = internalTransferGroupIds(rows, selectedProfileIds);
  if (internal.size === 0) return [...rows];
  return rows.filter((r) => !r.transfer_group_id || !internal.has(r.transfer_group_id));
}

function legAmount(leg: CrossProfileLeg): number {
  const raw = typeof leg.amount_local === 'number' ? leg.amount_local : leg.amount;
  return Math.abs(Number(raw) || 0);
}

/**
 * Compute per-profile-pair "Who owes whom" net balances and recent group summaries
 * from all balanced cross-profile transfer legs visible to the user.
 */
export function computeInterProfileBalances(
  legs: readonly CrossProfileLeg[],
  profileNames: ReadonlyMap<number, string>
): { balances: InterProfileDebt[]; groups: CrossProfileTransferGroupSummary[] } {
  const byGroup = new Map<string, CrossProfileLeg[]>();
  for (const leg of legs) {
    if (!leg.transfer_group_id) continue;
    const list = byGroup.get(leg.transfer_group_id) ?? [];
    list.push(leg);
    byGroup.set(leg.transfer_group_id, list);
  }

  // Canonical key `${lo}:${hi}` where value > 0 means `hi` owes `lo` (`lo` is creditor).
  const pairNet = new Map<string, number>();
  const groups: CrossProfileTransferGroupSummary[] = [];

  for (const [gid, pair] of byGroup) {
    const outLeg = pair.find((l) => l.type === 'expense');
    const inLeg = pair.find((l) => l.type === 'income');
    if (!outLeg || !inLeg || outLeg.profile_id === inLeg.profile_id) continue;

    const amount = Math.round(legAmount(outLeg) * 100) / 100;
    const role: CrossProfileTransferRole = isCrossProfileTransferRole(outLeg.transfer_role)
      ? outLeg.transfer_role
      : 'standard';

    const fromId = outLeg.profile_id;
    const toId = inLeg.profile_id;
    groups.push({
      transferGroupId: gid,
      role,
      date: outLeg.date,
      description: outLeg.description,
      amount,
      currency: outLeg.currency || 'EUR',
      fromProfileId: fromId,
      fromProfileName:
        profileNames.get(fromId) ?? CROSS_PROFILE_TRANSFER.profileNumber({ id: fromId }),
      toProfileId: toId,
      toProfileName: profileNames.get(toId) ?? CROSS_PROFILE_TRANSFER.profileNumber({ id: toId }),
      fromTransactionId: outLeg.id,
      toTransactionId: inLeg.id,
    });

    if (role === 'standard') continue;

    const lo = Math.min(fromId, toId);
    const hi = Math.max(fromId, toId);
    const key = `${lo}:${hi}`;
    const prev = pairNet.get(key) ?? 0;

    // 'borrowed': money moves fromId -> toId, so toId owes fromId (+amount to creditor fromId).
    // 'reimbursement': money moves fromId -> toId to pay back toId, so fromId owes toId LESS
    // (equivalently shifting net balance toward fromId as creditor by +amount!).
    // Notice both borrowed (A->B) and reimbursement (B->A) shift debt in opposite directions:
    //   - borrowed A->B: B owes A +amount
    //   - reimbursement B->A: B owes A -amount
    // In both cases, whoever sent money (`fromId`) improves their creditor position by `+amount`!
    const delta = fromId === lo ? amount : -amount;
    pairNet.set(key, Math.round((prev + delta) * 100) / 100);
  }

  const balances: InterProfileDebt[] = [];
  for (const [key, net] of pairNet) {
    if (Math.abs(net) < 0.005) continue;
    const [loStr, hiStr] = key.split(':');
    const lo = Number(loStr);
    const hi = Number(hiStr);
    const creditorId = net > 0 ? lo : hi;
    const debtorId = net > 0 ? hi : lo;
    balances.push({
      debtorProfileId: debtorId,
      debtorProfileName:
        profileNames.get(debtorId) ?? CROSS_PROFILE_TRANSFER.profileNumber({ id: debtorId }),
      creditorProfileId: creditorId,
      creditorProfileName:
        profileNames.get(creditorId) ?? CROSS_PROFILE_TRANSFER.profileNumber({ id: creditorId }),
      amount: Math.round(Math.abs(net) * 100) / 100,
    });
  }

  balances.sort((a, b) => b.amount - a.amount);
  groups.sort((a, b) => b.date.localeCompare(a.date) || b.fromTransactionId - a.fromTransactionId);
  return { balances, groups };
}
