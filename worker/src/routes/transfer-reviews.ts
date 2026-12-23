import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import {
  decideTransferReview,
  decideTransferSection,
  listTransferReviews,
  scanTransferReviews,
  unlinkTransfer,
} from '../transfer-reviews';
import {
  readTransferDecision,
  readTransferScanRequest,
  readTransferSectionDecision,
} from '../../../shared/transferLinks';
import { readCheckedPeriodRequest } from '../../../shared/checkedPeriod';
import { refusalOf } from '../../../shared/refusal';
import { importCheckedPeriod, listCheckedPeriod, skipCheckedPeriod } from '../checked-period';
import { requestTimeZone } from '../local-date';
import { separateLine } from '../joined-lines';
import { readSeparateSource } from '../../../shared/joinedLines';

// Transfers to check (migration 0046, shared/transferReviews.ts): pairs of rows an import was not
// sure were one move, decided one at a time or a section at once "as suggested", and unlinking a
// transfer two rows were linked into. The MCP's transfer tools run the same functions.
export const transferReviewsRoutes = new Hono<AppEnv>();

const idOf = (raw: string): number | null => {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

// ── GET /api/transfer-reviews — the open items with their rows and reasons ──
transferReviewsRoutes.get('/api/transfer-reviews', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  return c.json(await listTransferReviews(c.env.DB, pid));
});

// ── GET /api/transfer-reviews/checked-period — rows waiting at a balance check (L4a) ──
transferReviewsRoutes.get('/api/transfer-reviews/checked-period', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const raw = c.req.query('account_id');
  const accountId = raw === undefined || raw === '' ? null : idOf(raw);
  if (raw !== undefined && raw !== '' && accountId === null) {
    return c.json({ error: 'Give the account as its id, a whole number.' }, 400);
  }
  return c.json(await listCheckedPeriod(c.env.DB, pid, accountId));
});

// ── POST /api/transfer-reviews/checked-period/import — Import anyway ──
transferReviewsRoutes.post(
  '/api/transfer-reviews/checked-period/import',
  requireAuth,
  async (c) => {
    const pid = await getProfileId(c);
    const request = readCheckedPeriodRequest(await c.req.json().catch(() => null));
    if (!request.ok) return c.json(refusalOf(request.fields), 400);
    const { status, body } = await importCheckedPeriod(
      c.env.DB,
      pid,
      request.value,
      requestTimeZone(c)
    );
    return c.json(body, status);
  }
);

// ── POST /api/transfer-reviews/checked-period/skip — Skip ──
transferReviewsRoutes.post('/api/transfer-reviews/checked-period/skip', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const request = readCheckedPeriodRequest(await c.req.json().catch(() => null));
  if (!request.ok) return c.json(refusalOf(request.fields), 400);
  const { status, body } = await skipCheckedPeriod(c.env.DB, pid, request.value);
  return c.json(body, status);
});

// ── POST /api/transfer-reviews/scan — stored-row cleanup pass ──
transferReviewsRoutes.post('/api/transfer-reviews/scan', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const request = readTransferScanRequest(await c.req.json().catch(() => null));
  const { status, body } = await scanTransferReviews(c.env.DB, pid, request);
  return c.json(body, status);
});

// ── POST /api/transfer-reviews/decide-all — one section, "as suggested" ──
transferReviewsRoutes.post('/api/transfer-reviews/decide-all', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const request = readTransferSectionDecision(await c.req.json().catch(() => null));
  if ('error' in request) return c.json({ error: request.error }, 400);
  const { status, body } = await decideTransferSection(c.env.DB, pid, request);
  return c.json(body, status);
});

// ── POST /api/transfer-reviews/:id/decide — link, keep apart or dismiss one item ──
transferReviewsRoutes.post('/api/transfer-reviews/:id/decide', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = idOf(c.req.param('id'));
  if (id === null) return c.json({ error: 'Send the id of a transfer to check.' }, 400);
  const decision = readTransferDecision(await c.req.json().catch(() => null));
  if ('error' in decision) return c.json({ error: decision.error }, 400);
  const { status, body } = await decideTransferReview(c.env.DB, pid, id, decision);
  return c.json(body, status);
});

// ── POST /api/transactions/:id/unlink — split a linked transfer back into two rows ──
transferReviewsRoutes.post('/api/transactions/:id/unlink', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = idOf(c.req.param('id'));
  if (id === null) return c.json({ error: 'Send the id of a transaction.' }, 400);
  const sent = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const dryRun = sent?.dryRun === true || sent?.dry_run === true;
  const { status, body } = await unlinkTransfer(c.env.DB, pid, id, dryRun);
  return c.json(body, status);
});

// ── POST /api/transactions/:id/separate — give a joined line its own row again ──
// The line a payment the person added holds (shared/joinedLines.ts), by `source_id`, else the
// newest one.
transferReviewsRoutes.post('/api/transactions/:id/separate', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const id = idOf(c.req.param('id'));
  if (id === null) return c.json({ error: 'Send the id of a transaction.' }, 400);
  const sent = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const dryRun = sent?.dryRun === true || sent?.dry_run === true || c.req.query('dry_run') === '1';
  const { status, body } = await separateLine(c.env.DB, pid, id, readSeparateSource(sent), dryRun);
  return c.json(body, status);
});
