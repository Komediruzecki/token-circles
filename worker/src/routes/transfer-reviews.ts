import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import {
  decideTransferReview,
  decideTransferSection,
  listTransferReviews,
  unlinkTransfer,
} from '../transfer-reviews';
import { readTransferDecision, readTransferSectionDecision } from '../../../shared/transferLinks';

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
