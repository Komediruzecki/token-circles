import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import {
  acceptAnchor,
  addAnchors,
  addOpening,
  deleteAnchor,
  editAnchor,
  listAnchors,
  listBalanceChecks,
  type Answer,
} from '../anchors';

// Balance anchors (L3): an account's real booked balance at the end of a day, the drift since the
// one before it, and accepting that drift. The work is in anchors.ts, which the MCP tools share.
export const anchorsRoutes = new Hono<AppEnv>();

const answer = (c: Context<AppEnv>, { status, body }: Answer) =>
  c.json(body as object, status as 200 | 201 | 400 | 404 | 409);

/** `dryRun` as a query flag or a body field. */
function wantsDryRun(c: Context<AppEnv>, body: unknown): boolean {
  const query = c.req.query('dryRun');
  if (query === '1' || query === 'true') return true;
  const flag =
    body !== null && typeof body === 'object' ? (body as Record<string, unknown>).dryRun : false;
  return flag === true || flag === 'true' || flag === 1;
}

anchorsRoutes.get('/api/accounts/:id/anchors', requireAuth, async (c) =>
  answer(c, await listAnchors(c.env.DB, await getProfileId(c), c.req.param('id')))
);

anchorsRoutes.post('/api/accounts/:id/anchors', requireAuth, async (c) => {
  const body: unknown = await c.req.json().catch(() => ({}));
  return answer(
    c,
    await addAnchors(c.env.DB, await getProfileId(c), c.req.param('id'), body, {
      dryRun: wantsDryRun(c, body),
    })
  );
});

anchorsRoutes.put('/api/accounts/:id/anchors/:anchorId', requireAuth, async (c) => {
  const body: unknown = await c.req.json().catch(() => ({}));
  return answer(
    c,
    await editAnchor(
      c.env.DB,
      await getProfileId(c),
      c.req.param('id'),
      c.req.param('anchorId'),
      body
    )
  );
});

anchorsRoutes.delete('/api/accounts/:id/anchors/:anchorId', requireAuth, async (c) =>
  answer(
    c,
    await deleteAnchor(c.env.DB, await getProfileId(c), c.req.param('id'), c.req.param('anchorId'))
  )
);

anchorsRoutes.post('/api/accounts/:id/anchors/:anchorId/accept', requireAuth, async (c) =>
  answer(
    c,
    await acceptAnchor(c.env.DB, await getProfileId(c), c.req.param('id'), c.req.param('anchorId'))
  )
);

// The day an account that works back from its first check opened, with a balance it had then or
// later (shared/balanceAnchors.ts planOpening): from then on the account adds up.
anchorsRoutes.post('/api/accounts/:id/opening', requireAuth, async (c) => {
  const body: unknown = await c.req.json().catch(() => ({}));
  return answer(c, await addOpening(c.env.DB, await getProfileId(c), c.req.param('id'), body));
});

anchorsRoutes.get('/api/balance-checks', requireAuth, async (c) =>
  answer(c, await listBalanceChecks(c.env.DB, await getProfileId(c)))
);
