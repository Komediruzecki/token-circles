/**
 * The Worker's half of creates that count once (shared/once.ts): the session check hands a create
 * with a key here instead of straight to its route.
 *
 * - A key seen for the first time is written down, then the route runs, and its answer is kept
 *   beside the key when it is a 2xx. Any other answer lets go of the key: nothing was saved, so the
 *   next press is a first one.
 * - The key again, with an answer kept: that answer, marked as a repeat. The route does not run.
 * - The key again while the first send is still being handled: wait a moment for it to end, and
 *   answer 409 (STILL_SAVING) when it does not.
 * - The key again when the first send ended without a word (its Worker was stopped, or its answer
 *   could not be kept): nobody can say whether it saved. That is what the 409 (END_UNKNOWN) says,
 *   once, and the key is let go of: the person looks, and the press after that is a first one.
 * - The key again with another body: 422. The app never does that.
 *
 * When the key can't be written down (the database is busy), the create fails before it runs: the
 * app says that pressing again counts once, and without the key it would not.
 *
 * Once written down, the create and the keeping of its answer run to their end even with the client
 * gone (waitUntil, 30 s): "tasks associated with that request may be canceled" when it disconnects
 * (developers.cloudflare.com/workers/platform/limits), and a dropped connection is what this is for.
 * Stopped between the two, the row would be saved and nobody could say so.
 */
import type { Context, Next } from 'hono';
import {
  countsOnce,
  END_UNKNOWN_CODE,
  isOnceKey,
  ONCE_HEADER,
  REPLAYED_HEADER,
  STILL_SAVING_CODE,
} from '../../shared/once';
import { bodyFingerprint } from '../../shared/bodyFingerprint';
import * as db from './db';
import type { AppEnv, Env } from './index';

/** How long a kept answer can be given again. */
const KEPT_MS = 24 * 60 * 60 * 1000;
/** A send this old with no answer beside its key has ended: a create takes a second, not a minute. */
const ENDED_MS = 60 * 1000;
/** How long a repeat waits for the first send to end, and how often it looks. */
const WAITS_MS = [150, 350, 500, 1000, 1000];
/** The longest answer kept: a create answers with one row. Of a longer one only its status is. */
const LONGEST_ANSWER = 64 * 1024;

interface Kept {
  request: string;
  status: number | null;
  answer: string | null;
  sent_at: number;
}

const read = (c: Context<AppEnv>, userId: number, key: string) =>
  db.first<Kept>(
    c.env.DB,
    'SELECT request, status, answer, sent_at FROM once_keys WHERE user_id = ? AND key = ?',
    userId,
    key
  );

/** Give an answer again, as it was. */
function again(kept: Kept): Response {
  return new Response(kept.answer, {
    status: kept.status ?? 200,
    headers: { 'Content-Type': 'application/json', [REPLAYED_HEADER]: 'true' },
  });
}

/** Run the route behind the session check, once for each key a create carries. */
export async function once(c: Context<AppEnv>, next: Next): Promise<Response | void> {
  const key = countsOnce(c.req.method, c.req.path) ? c.req.header(ONCE_HEADER) : undefined;
  if (!isOnceKey(key)) return next();

  const userId = c.get('userId');
  const request = bodyFingerprint({
    path: c.req.path,
    profile: c.req.header('X-Profile-Id') ?? null,
    body: await c.req.text(),
  });
  let first = await claim(c, userId, key, request);
  if (!first) {
    for (const wait of [0, ...WAITS_MS]) {
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      const kept = await read(c, userId, key);
      // Let go of meanwhile: the first send was refused, so this one is a first.
      if (!kept) {
        first = await claim(c, userId, key, request);
        if (first) break;
        continue;
      }
      if (kept.request !== request) {
        return c.json({ error: 'This key was already used for something else.' }, 422);
      }
      if (kept.status !== null) return again(kept);
      if (Date.now() - kept.sent_at >= ENDED_MS) {
        await letGo(c, userId, key);
        return c.json(
          {
            error:
              "Token Circles can't tell whether this was saved. Check whether it's there before you try again.",
            code: END_UNKNOWN_CODE,
          },
          409
        );
      }
    }
    if (!first) {
      return c.json(
        {
          error: 'Token Circles is still saving this. Try again in a moment: it counts only once.',
          code: STILL_SAVING_CODE,
        },
        409
      );
    }
  }

  const work = next().then(() => keep(c, userId, key));
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    // No execution context outside a request's life (unit tests): the create still runs.
  }
  await work;
}

/** Write the key down. False when it is there already. */
async function claim(
  c: Context<AppEnv>,
  userId: number,
  key: string,
  request: string
): Promise<boolean> {
  const written = await db.run(
    c.env.DB,
    `INSERT INTO once_keys (user_id, key, profile_id, request, sent_at)
     SELECT ?, ?, (SELECT id FROM profiles WHERE id = ?), ?, ? WHERE true
     ON CONFLICT(user_id, key) DO NOTHING`,
    userId,
    key,
    Number(c.req.header('X-Profile-Id')) || null,
    request,
    Date.now()
  );
  return (written.meta.changes ?? 0) > 0;
}

const letGo = (c: Context<AppEnv>, userId: number, key: string) =>
  db.run(c.env.DB, 'DELETE FROM once_keys WHERE user_id = ? AND key = ?', userId, key);

/** Keep a 2xx answer beside its key, or let go of the key. Never fails the request it follows. */
async function keep(c: Context<AppEnv>, userId: number, key: string): Promise<void> {
  try {
    if (!c.res.ok) {
      await letGo(c, userId, key);
      return;
    }
    const answer = await c.res.clone().text();
    await db.run(
      c.env.DB,
      'UPDATE once_keys SET status = ?, answer = ? WHERE user_id = ? AND key = ?',
      c.res.status,
      answer.length <= LONGEST_ANSWER ? answer : null,
      userId,
      key
    );
  } catch (error) {
    // The create itself is done: a repeat finds the key with no answer, and says it can't tell.
    console.error('[once] the answer was not kept', error);
  }
}

/** The daily job: answers older than a day are not given again. */
export async function sweepOnceKeys(env: Env): Promise<void> {
  await db.run(env.DB, 'DELETE FROM once_keys WHERE sent_at <= ?', Date.now() - KEPT_MS);
}
