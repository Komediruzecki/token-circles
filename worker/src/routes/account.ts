import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth, endSession } from '../auth';
import { proofNeeded } from '../reauth';
import { HttpError } from '../http';
import * as db from '../db';
import { profileRowDeletes } from '../profileData';
import { STRIPE_API_VERSION } from '../stripe';
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages';
import { NOT_FOUND } from '../../../shared/notFound.messages';

// Account-level operations (distinct from profile CRUD). Today: permanent account deletion.
export const accountRoutes = new Hono<AppEnv>();

// Best-effort: delete the Stripe customer (which also cancels their subscriptions). No-op unless
// billing is configured and the user has a customer id. Failures are swallowed — account deletion
// must not block on Stripe being reachable.
async function deleteStripeCustomer(
  env: AppEnv['Bindings'],
  customerId: string | null
): Promise<void> {
  if (!env.STRIPE_SECRET_KEY || !customerId) return;
  try {
    await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
      method: 'DELETE',
      // Pinned like every other call, even though this one sends no params and reads no response,
      // so that "no call rides the account's default version" holds without case-by-case reasoning
      // about which calls happen to be version-insensitive today.
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Stripe-Version': STRIPE_API_VERSION,
      },
    });
  } catch (err) {
    /* Continue with local deletion — GDPR requires it. Log the error so the
       operator can manually clean up the Stripe customer record if needed. */
    console.error('Stripe customer deletion failed:', err);
  }
}

// DELETE /api/account — permanently delete the signed-in user's account and ALL of their data.
// Confirm by sending { confirm } equal to the account email (case-insensitive) or the word "delete".
// The typed confirmation comes first, then a fresh proof of who it is (reauth.ts); this route must
// work in production so a user can exercise their right to delete their account and financial data.
accountRoutes.delete('/api/account', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = (await c.req.json().catch(() => ({}))) as { confirm?: string };
  const confirm = (body.confirm ?? '').trim();

  const user = await db.first<{ email: string | null; stripe_customer_id: string | null }>(
    c.env.DB,
    'SELECT email, stripe_customer_id FROM users WHERE id = ?',
    userId
  );
  if (!user) throw new HttpError(404, NOT_FOUND.account);

  const matches =
    confirm.toLowerCase() === 'delete' ||
    (!!user.email && confirm.toLowerCase() === user.email.toLowerCase());
  if (!matches) {
    throw new HttpError(400, ACCOUNT_ANSWERS.deleteWord);
  }
  const asked = await proofNeeded(c);
  if (asked) return asked;

  // Cancel/remove billing first (outside the DB batch; best-effort, never blocks).
  await deleteStripeCustomer(c.env, user.stripe_customer_id);

  const profs = await db.all<{ id: number }>(
    c.env.DB,
    'SELECT id FROM profiles WHERE user_id = ?',
    userId
  );
  const pids = profs.map((p) => p.id);

  // Capture the user's household IDs before removing memberships so orphan cleanup below stays
  // strictly scoped to households this user actually belonged to.
  const userHouseholds = await db.all<{ household_id: number }>(
    c.env.DB,
    'SELECT DISTINCT household_id FROM household_members WHERE user_id = ?',
    userId
  );
  const householdIds = userHouseholds.map((h) => h.household_id);

  // Remove R2 receipt objects for those profiles (gather the keys before the rows are deleted).
  if (c.env.RECEIPTS && pids.length) {
    const ph = db.inList(pids);
    const receipts = await db.all<{ storage_path: string }>(
      c.env.DB,
      `SELECT storage_path FROM receipts WHERE profile_id ${ph.sql}`,
      ph.param
    );
    const keys = receipts.map((r) => r.storage_path).filter(Boolean);
    const bucket = c.env.RECEIPTS;
    for (let i = 0; i < keys.length; i += 1000) {
      await bucket.delete(keys.slice(i, i + 1000));
    }
  }

  // Delete everything in one atomic D1 batch: the profiles' rows (the same deletes that clear a
  // profile), then user-scoped tables, then the profiles and the user row.
  const stmts = profileRowDeletes(c.env.DB, pids, { includeSettings: true });
  const P = (sql: string, ...args: unknown[]) => stmts.push(c.env.DB.prepare(sql).bind(...args));
  P('DELETE FROM reminder_sends WHERE user_id = ?', userId);
  P('DELETE FROM reminder_dedup WHERE user_id = ?', userId);
  P('DELETE FROM password_resets WHERE user_id = ?', userId);
  P('DELETE FROM email_verifications WHERE user_id = ?', userId);
  P('DELETE FROM totp_credentials WHERE user_id = ?', userId);
  P('DELETE FROM recovery_codes WHERE user_id = ?', userId);
  P('DELETE FROM login_codes WHERE user_id = ?', userId);
  P('DELETE FROM webauthn_credentials WHERE user_id = ?', userId);
  P('DELETE FROM api_tokens WHERE user_id = ?', userId);
  // Every device's session row, with the device and the address it signed in from, goes with
  // the account.
  P('DELETE FROM auth_sessions WHERE user_id = ?', userId);
  // Its sign-in history goes too: the rows with its id, and the attempts at its address (a wrong
  // password, a bad code), which carry the address and no id. authlog.ts stores that address
  // trimmed and lower case.
  const address = user.email?.trim().toLowerCase();
  if (address) {
    P(
      'DELETE FROM auth_logs WHERE user_id = ? OR (user_id IS NULL AND email = ?)',
      userId,
      address
    );
  } else {
    P('DELETE FROM auth_logs WHERE user_id = ?', userId);
  }
  P('DELETE FROM custom_reports WHERE user_id = ?', userId);
  // What the account kept about itself: the setup wizard's record, the tours, the cards hidden.
  P('DELETE FROM user_state WHERE user_id = ?', userId);
  P('DELETE FROM error_logs WHERE user_id = ?', userId);
  P('DELETE FROM once_keys WHERE user_id = ?', userId);
  // Multi-user household memberships, invites, and orphaned households scoped to this user.
  P('DELETE FROM household_invites WHERE invited_by = ?', userId);
  if (address) {
    P('DELETE FROM household_invites WHERE LOWER(invited_email) = ?', address);
  }
  P('DELETE FROM household_members WHERE user_id = ?', userId);
  P('UPDATE households SET created_by = NULL WHERE created_by = ?', userId);
  P('DELETE FROM profiles WHERE user_id = ?', userId);
  if (householdIds.length > 0) {
    const hPh = db.inList(householdIds);
    P(
      `UPDATE profiles SET household_id = NULL, visibility = 'private'
        WHERE household_id ${hPh.sql}
          AND household_id NOT IN (SELECT DISTINCT household_id FROM household_members)`,
      hPh.param
    );
    P(
      `DELETE FROM household_invites
        WHERE household_id ${hPh.sql}
          AND household_id NOT IN (SELECT DISTINCT household_id FROM household_members)`,
      hPh.param
    );
    P(
      `DELETE FROM households
        WHERE id ${hPh.sql}
          AND id NOT IN (SELECT DISTINCT household_id FROM household_members)`,
      hPh.param
    );
  }
  P('DELETE FROM users WHERE id = ?', userId);
  await c.env.DB.batch(stmts);

  // Drop the session so the client is signed out immediately.
  endSession(c, c.env);
  return c.json({ ok: true });
});
