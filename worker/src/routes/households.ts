/**
 * Multi-user households, membership invites, and profile visibility routes (Plan C Phase 1).
 *
 * Cloud-only routes (`WORKER_ONLY` in shared/contract/routes.ts) because local-first
 * runs in a single browser with no multi-user accounts or invites.
 */
import { Hono, type Context } from 'hono';
import type { AppEnv, Env } from '../index';
import { EMAIL_UNCONFIRMED, requireAuth } from '../auth';
import { HttpError } from '../http';
import * as db from '../db';
import { sha256Hex } from '../email-verification';
import { sendMail } from '../email';
import { renderHouseholdInvite, renderHouseholdJoined } from '../emailTemplates';
import { mailOriginsOf } from '../reminders';
import { mailZoneFor } from '../local-date';
import { clientIp, enforce } from '../ratelimit';
import {
  householdNameKey,
  normalizeHouseholdName,
  validateHouseholdName,
  validateInvitePayload,
  validateProfileVisibilityPayload,
} from '../../../shared/householdSchema';
import { NOT_FOUND } from '../../../shared/notFound.messages';

export const householdsRoutes = new Hono<AppEnv>();

const INVITE_TTL_HOURS = 48;
const INVITE_LIMIT_PER_IP_PER_HOUR = 20;
const INVITE_LIMIT_PER_USER_PER_HOUR = 10;
const INVITE_LIMIT_PER_USER_PER_DAY = 25;
const INVITE_LIMIT_PER_TARGET_PER_HOUR = 3;
/** One address gets at most this many invite mails a day, from every inviter together. */
const INVITE_LIMIT_PER_TARGET_PER_DAY = 5;
const INVITE_WINDOW_SECONDS = 3600;
const INVITE_DAY_SECONDS = 86_400;

/**
 * Per-account limits on the household routes that send no mail. They keep a script from creating
 * households without end or hammering the invite routes; a person never comes near them.
 */
const CREATE_LIMIT_PER_USER_PER_HOUR = 10;
const CREATE_LIMIT_PER_USER_PER_DAY = 30;
const RESPOND_LIMIT_PER_USER_PER_HOUR = 30;
const REVOKE_LIMIT_PER_USER_PER_HOUR = 60;
/** The inbox and the joins list are read on every Activity refresh, so their limit is higher. */
const READ_LIMIT_PER_USER_PER_HOUR = 600;

/** How long a join stays in the inviter's Activity. */
const JOIN_ACTIVITY_DAYS = 14;

/**
 * Canonical rate-limit key for a target inbox: folds case, strips `+tag` sub-addressing, and
 * removes trailing domain dots so spellings that reach the same mailbox share one quota.
 */
function inviteAddressBucket(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 0) return email.toLowerCase();
  const local = email.slice(0, at).toLowerCase().split('+')[0];
  const domain = email
    .slice(at + 1)
    .toLowerCase()
    .replace(/\.+$/, '');
  return `${local}@${domain}`;
}

/** Best-effort cron cleanup of expired unaccepted household invites. */
export async function sweepExpiredHouseholdInvites(env: Env): Promise<void> {
  await db.run(
    env.DB,
    "DELETE FROM household_invites WHERE accepted_at IS NULL AND datetime(expires_at) <= datetime('now')"
  );
}

function randomInviteToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function nowSqlUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

async function getMembership(
  d1: D1Database,
  householdId: number,
  userId: number
): Promise<{ role: string } | null> {
  return db.first<{ role: string }>(
    d1,
    'SELECT role FROM household_members WHERE household_id = ? AND user_id = ?',
    householdId,
    userId
  );
}

async function getVerifiedUserEmail(
  d1: D1Database,
  userId: number
): Promise<{ email: string; verified: boolean }> {
  const user = await db.first<{ email: string | null; email_verified: number | null }>(
    d1,
    'SELECT email, email_verified FROM users WHERE id = ?',
    userId
  );
  const email = user?.email?.trim().toLowerCase() ?? '';
  return { email, verified: Boolean(user?.email_verified) };
}

/**
 * The name of a household `userId` already belongs to that has the same name as `name` by
 * householdNameKey, leaving out `exceptHouseholdId`, or null when there is none. This is the
 * one-name-per-person rule (#798) for both creating a household and accepting an invite. SQLite's
 * LOWER folds ASCII only, so the comparison runs here; the SQL guards in the writes repeat it for
 * ASCII names to close the race between this read and the write.
 */
async function sameNamedHousehold(
  d1: D1Database,
  userId: number,
  name: string,
  exceptHouseholdId: number | null
): Promise<string | null> {
  const rows = await db.all<{ id: number; name: string }>(
    d1,
    `SELECT h.id, h.name
       FROM households h
       JOIN household_members hm ON hm.household_id = h.id
      WHERE hm.user_id = ?`,
    userId
  );
  const key = householdNameKey(name);
  const clash = rows.find(
    (row) => row.id !== exceptHouseholdId && householdNameKey(row.name) === key
  );
  return clash ? normalizeHouseholdName(clash.name) : null;
}

function sameNameError(name: string): HttpError {
  return new HttpError(
    409,
    `You already belong to a household named "${name}", so you cannot join another one with that name.`
  );
}

/**
 * Atomically claim a verified pending invite row and insert membership while clearing any
 * redundant pending invites for the same (household_id, email) pair.
 */
async function claimAndJoinInvite(
  d1: D1Database,
  invite: {
    id: number;
    household_id: number;
    invited_email: string;
    role: string;
    invited_by: number | null;
    expires_at: string;
    accepted_at: string | null;
  },
  userId: number,
  userEmail: string
): Promise<{ ok: true; household_id: number; role: string }> {
  if (invite.accepted_at !== null) {
    throw new HttpError(409, 'Invite has already been accepted');
  }

  if (invite.expires_at <= nowSqlUtc()) {
    throw new HttpError(410, 'Invite has expired');
  }

  // Invites expire immediately if the inviter left, was removed, or lost owner/admin status.
  const inviterRole =
    invite.invited_by !== null
      ? await getMembership(d1, invite.household_id, invite.invited_by)
      : null;
  if (!inviterRole || (inviterRole.role !== 'owner' && inviterRole.role !== 'admin')) {
    await db.run(
      d1,
      'DELETE FROM household_invites WHERE id = ? AND accepted_at IS NULL',
      invite.id
    );
    throw new HttpError(410, 'Invite is no longer valid');
  }

  // Reject cleanly if the user already joined this household via another path.
  const alreadyMember = await getMembership(d1, invite.household_id, userId);
  if (alreadyMember) {
    await db.run(
      d1,
      'DELETE FROM household_invites WHERE household_id = ? AND LOWER(invited_email) = ? AND accepted_at IS NULL',
      invite.household_id,
      userEmail
    );
    throw new HttpError(409, 'You are already a member of this household');
  }

  // One name per person (#798) holds on accept as it does on create.
  const target = await db.first<{ name: string }>(
    d1,
    'SELECT name FROM households WHERE id = ?',
    invite.household_id
  );
  if (!target) throw new HttpError(410, 'Invite is no longer valid');
  const clash = await sameNamedHousehold(d1, userId, target.name, invite.household_id);
  if (clash !== null) throw sameNameError(clash);

  // Single serialized D1 batch transaction: inserts membership ONLY when the invite is still
  // pending, unexpired, addressed to this verified user, backed by an active owner/admin inviter,
  // and the user is not already a member — then marks the invite accepted and clears any redundant
  // pending invites in the exact same transaction. This eliminates double-accept races, HH-108
  // races against concurrent inviter removal, ownerless-household races, and stranded invites.
  const [insertedMember] = await db.batch(d1, [
    d1
      .prepare(
        `INSERT OR IGNORE INTO household_members (household_id, user_id, role)
         SELECT i.household_id, ?, i.role
           FROM household_invites i
           JOIN households h ON h.id = i.household_id
          WHERE i.id = ?
            AND i.accepted_at IS NULL
            AND datetime(i.expires_at) > datetime('now')
            AND LOWER(i.invited_email) = ?
            AND EXISTS (
              SELECT 1 FROM household_members inviter
               WHERE inviter.household_id = i.household_id
                 AND inviter.user_id = i.invited_by
                 AND inviter.role IN ('owner', 'admin')
            )
            AND NOT EXISTS (
              SELECT 1 FROM household_members existing
               WHERE existing.household_id = i.household_id
                 AND existing.user_id = ?
            )
            AND NOT EXISTS (
              SELECT 1
                FROM households same
                JOIN household_members mine ON mine.household_id = same.id
               WHERE mine.user_id = ?
                 AND same.id <> i.household_id
                 AND LOWER(TRIM(same.name)) = LOWER(TRIM(h.name))
            )`
      )
      .bind(userId, invite.id, userEmail, userId, userId),
    d1
      .prepare(
        `UPDATE household_invites
            SET accepted_at = datetime('now')
          WHERE id = ?
            AND accepted_at IS NULL
            AND datetime(expires_at) > datetime('now')
            AND LOWER(invited_email) = ?
            AND EXISTS (
              SELECT 1 FROM household_members inviter
               WHERE inviter.household_id = household_invites.household_id
                 AND inviter.user_id = household_invites.invited_by
                 AND inviter.role IN ('owner', 'admin')
            )
            AND EXISTS (
              SELECT 1 FROM household_members me
               WHERE me.household_id = household_invites.household_id
                 AND me.user_id = ?
            )`
      )
      .bind(invite.id, userEmail, userId),
    d1
      .prepare(
        `DELETE FROM household_invites
          WHERE household_id = ?
            AND LOWER(invited_email) = ?
            AND id <> ?
            AND accepted_at IS NULL
            AND EXISTS (
              SELECT 1 FROM household_members me
               WHERE me.household_id = ?
                 AND me.user_id = ?
            )`
      )
      .bind(invite.household_id, userEmail, invite.id, invite.household_id, userId),
  ]);

  if ((insertedMember.meta.changes ?? 0) === 0) {
    const latest = await db.first<{ accepted_at: string | null; expires_at: string }>(
      d1,
      'SELECT accepted_at, expires_at FROM household_invites WHERE id = ?',
      invite.id
    );
    if (!latest) throw new HttpError(404, NOT_FOUND.invite);
    if (latest.accepted_at !== null) throw new HttpError(409, 'Invite has already been accepted');
    const existing = await getMembership(d1, invite.household_id, userId);
    if (existing) throw new HttpError(409, 'You are already a member of this household');
    if (latest.expires_at <= nowSqlUtc()) throw new HttpError(410, 'Invite has expired');
    const raced = await sameNamedHousehold(d1, userId, target.name, invite.household_id);
    if (raced !== null) throw sameNameError(raced);
    throw new HttpError(410, 'Invite is no longer valid');
  }

  return {
    ok: true,
    household_id: invite.household_id,
    role: invite.role,
  };
}

/** Accepting and declining share one per-account budget, the legacy token route included. */
function enforceRespondLimit(c: Context<AppEnv>, userId: number): Promise<Response | null> {
  return enforce(
    c,
    `household-respond-user:${userId}`,
    RESPOND_LIMIT_PER_USER_PER_HOUR,
    INVITE_WINDOW_SECONDS
  );
}

/**
 * Tell the person who sent an invite that it was accepted: a mail to their address, naming the
 * new member by the address they confirmed, with a link to the household's members where they can
 * remove them. The Activity entry comes from GET /api/households/joins. A failed send never undoes
 * the join.
 */
async function tellInviterAboutJoin(
  c: Context<AppEnv>,
  invite: { household_id: number; invited_by: number | null; role: string },
  joinerEmail: string
): Promise<void> {
  if (invite.invited_by === null) return;
  try {
    const [inviter, household] = await Promise.all([
      getVerifiedUserEmail(c.env.DB, invite.invited_by),
      db.first<{ name: string }>(
        c.env.DB,
        'SELECT name FROM households WHERE id = ?',
        invite.household_id
      ),
    ]);
    if (!inviter.email || !household) return;
    const mail = renderHouseholdJoined({
      householdId: invite.household_id,
      householdName: household.name,
      joinerEmail,
      role: invite.role === 'admin' ? 'admin' : 'member',
      ...mailOriginsOf(c.env),
      // The inviter's calendar.
      timeZone: await mailZoneFor(c, { id: invite.invited_by }),
    });
    await sendMail(c.env, inviter.email, mail.subject, mail.html, { text: mail.text });
  } catch (err) {
    console.error('Household join notice could not be sent:', err);
  }
}

// ── GET /api/households/joins — invites I sent that were accepted lately ─────
// The inviter's Activity lists these, so they hear about every join and can remove the person.
householdsRoutes.get('/api/households/joins', requireAuth, async (c) => {
  const userId = c.get('userId');
  const limited = await enforce(
    c,
    `household-joins-user:${userId}`,
    READ_LIMIT_PER_USER_PER_HOUR,
    INVITE_WINDOW_SECONDS
  );
  if (limited) return limited;

  // Only joins the caller can still act on: they are still in the household, and so is the person
  // who joined. The person is found by the address the invite was accepted with.
  const rows = await db.all<{
    invite_id: number;
    household_id: number;
    household_name: string;
    user_id: number;
    username: string | null;
    email: string;
    role: string;
    accepted_at: string;
  }>(
    c.env.DB,
    `SELECT hi.id AS invite_id,
            hi.household_id,
            h.name AS household_name,
            joiner.id AS user_id,
            joiner.username,
            joiner.email,
            member.role,
            hi.accepted_at
       FROM household_invites hi
       JOIN households h ON h.id = hi.household_id
       JOIN household_members me
         ON me.household_id = hi.household_id AND me.user_id = hi.invited_by
       JOIN users joiner ON LOWER(joiner.email) = LOWER(hi.invited_email)
       JOIN household_members member
         ON member.household_id = hi.household_id AND member.user_id = joiner.id
      WHERE hi.invited_by = ?
        AND hi.accepted_at IS NOT NULL
        AND datetime(hi.accepted_at) > datetime('now', ?)
      ORDER BY hi.accepted_at DESC, hi.id DESC
      LIMIT 20`,
    userId,
    `-${JOIN_ACTIVITY_DAYS} days`
  );

  return c.json(
    rows.map((r) => ({
      invite_id: r.invite_id,
      household_id: r.household_id,
      household_name: r.household_name,
      user_id: r.user_id,
      username: r.username?.trim() || null,
      email: r.email,
      role: r.role,
      joined_at: r.accepted_at,
    }))
  );
});

// ── GET /api/households — list households the signed-in user belongs to ──────
householdsRoutes.get('/api/households', requireAuth, async (c) => {
  const userId = c.get('userId');
  const households = await db.all<{
    id: number;
    name: string;
    created_by: number | null;
    created_at: string;
    my_role: string;
  }>(
    c.env.DB,
    `SELECT h.id, h.name, h.created_by, h.created_at, hm.role AS my_role
       FROM households h
       JOIN household_members hm ON hm.household_id = h.id
      WHERE hm.user_id = ?
      ORDER BY h.id`,
    userId
  );

  if (households.length === 0) return c.json([]);

  const hIds = households.map((h) => h.id);
  const inClause = db.inList(hIds);
  const managerIds = households
    .filter((h) => h.my_role === 'owner' || h.my_role === 'admin')
    .map((h) => h.id);

  const [members, invites, profiles] = await Promise.all([
    db.all<{
      household_id: number;
      user_id: number;
      role: string;
      joined_at: string;
      email: string | null;
      username: string | null;
    }>(
      c.env.DB,
      `SELECT hm.household_id, hm.user_id, hm.role, hm.joined_at, u.email, u.username
         FROM household_members hm
         JOIN users u ON u.id = hm.user_id
        WHERE hm.household_id ${inClause.sql}
        ORDER BY hm.joined_at, hm.user_id`,
      inClause.param
    ),
    managerIds.length > 0
      ? db.all<{
          id: number;
          household_id: number;
          invited_email: string;
          role: string;
          expires_at: string;
          created_at: string;
        }>(
          c.env.DB,
          `SELECT hi.id, hi.household_id, hi.invited_email, hi.role, hi.expires_at, hi.created_at
             FROM household_invites hi
             JOIN household_members inv_hm
               ON inv_hm.household_id = hi.household_id
              AND inv_hm.user_id = hi.invited_by
              AND inv_hm.role IN ('owner', 'admin')
            WHERE hi.household_id ${db.inList(managerIds).sql}
              AND hi.accepted_at IS NULL
              AND datetime(hi.expires_at) > datetime('now')
            ORDER BY hi.created_at DESC`,
          db.inList(managerIds).param
        )
      : Promise.resolve([]),
    db.all<{
      id: number;
      name: string;
      user_id: number;
      household_id: number;
      visibility: string;
    }>(
      c.env.DB,
      `SELECT id, name, user_id, household_id, visibility
         FROM profiles
        WHERE household_id ${inClause.sql}
          AND (user_id = ? OR visibility IN ('household_shared', 'household_view', 'household_summary'))
        ORDER BY id`,
      inClause.param,
      userId
    ),
  ]);

  const result = households.map((h) => ({
    id: h.id,
    name: h.name,
    role: h.my_role,
    created_at: h.created_at,
    members: members
      .filter((m) => m.household_id === h.id)
      .map((m) => ({
        user_id: m.user_id,
        email: m.email,
        username: m.username,
        role: m.role,
        joined_at: m.joined_at,
        is_self: m.user_id === userId,
      })),
    pending_invites:
      h.my_role === 'owner' || h.my_role === 'admin'
        ? invites.filter((inv) => inv.household_id === h.id)
        : [],
    profiles: profiles
      .filter((p) => p.household_id === h.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        visibility: p.visibility,
        is_owner: p.user_id === userId,
      })),
  }));

  return c.json(result);
});

// ── POST /api/households — create a new household (caller becomes owner) ─────
householdsRoutes.post('/api/households', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
  const check = validateHouseholdName(body?.name);
  if (!check.ok) throw new HttpError(400, check.error);

  const limited =
    (await enforce(
      c,
      `household-create-user:${userId}`,
      CREATE_LIMIT_PER_USER_PER_HOUR,
      INVITE_WINDOW_SECONDS
    )) ??
    (await enforce(
      c,
      `household-create-user-day:${userId}`,
      CREATE_LIMIT_PER_USER_PER_DAY,
      INVITE_DAY_SECONDS
    ));
  if (limited) return limited;

  if ((await sameNamedHousehold(c.env.DB, userId, check.name, null)) !== null) {
    throw new HttpError(409, `You already belong to a household named "${check.name}"`);
  }

  // Guard the insert atomically inside one D1 batch so concurrent duplicate creates also fail 409.
  const [inserted] = await db.batch(c.env.DB, [
    c.env.DB.prepare(
      `INSERT INTO households (name, created_by)
       SELECT ?, ?
        WHERE NOT EXISTS (
          SELECT 1
            FROM households h
            JOIN household_members hm ON hm.household_id = h.id
           WHERE hm.user_id = ? AND LOWER(TRIM(h.name)) = LOWER(?)
        )`
    ).bind(check.name, userId, userId, check.name),
    c.env.DB.prepare(
      `INSERT INTO household_members (household_id, user_id, role)
       SELECT h.id, ?, 'owner'
         FROM households h
        WHERE h.id = last_insert_rowid()
          AND h.created_by = ?
          AND LOWER(TRIM(h.name)) = LOWER(?)
          AND NOT EXISTS (
            SELECT 1 FROM household_members hm
             WHERE hm.household_id = h.id AND hm.user_id = ?
          )
          AND NOT EXISTS (
            SELECT 1
              FROM households h2
              JOIN household_members hm2 ON hm2.household_id = h2.id
             WHERE hm2.user_id = ? AND LOWER(TRIM(h2.name)) = LOWER(?)
          )`
    ).bind(userId, userId, check.name, userId, userId, check.name),
  ]);
  if ((inserted.meta.changes ?? 0) === 0) {
    throw new HttpError(409, `You already belong to a household named "${check.name}"`);
  }
  const householdId = inserted.meta.last_row_id as number;

  const created = await db.first<{ id: number; name: string; created_at: string }>(
    c.env.DB,
    'SELECT id, name, created_at FROM households WHERE id = ?',
    householdId
  );
  return c.json(
    {
      id: householdId,
      name: created?.name ?? check.name,
      role: 'owner',
      created_at: created?.created_at ?? new Date().toISOString(),
    },
    201
  );
});

// ── POST /api/households/:id/invites — invite a member by email (secretless) ─
householdsRoutes.post('/api/households/:id/invites', requireAuth, async (c) => {
  const userId = c.get('userId');
  const householdId = parsePositiveInt(c.req.param('id'));
  if (householdId === null) {
    throw new HttpError(400, 'Invalid household id');
  }

  const membership = await getMembership(c.env.DB, householdId, userId);
  if (!membership) throw new HttpError(404, NOT_FOUND.household);
  if (membership.role !== 'owner' && membership.role !== 'admin') {
    throw new HttpError(403, 'Only household owners or admins can send invites');
  }

  const check = validateInvitePayload(await c.req.json().catch(() => ({})));
  if (!check.ok) throw new HttpError(400, check.error);

  // Prevent inviting someone who is already a member (including self).
  const existingMember = await db.first<{ user_id: number }>(
    c.env.DB,
    `SELECT hm.user_id
       FROM household_members hm
       JOIN users u ON u.id = hm.user_id
      WHERE hm.household_id = ? AND LOWER(u.email) = ?`,
    householdId,
    check.email
  );
  if (existingMember) {
    throw new HttpError(409, 'That email address is already a member of this household');
  }

  // Rate-limit in strict sender-before-target order (IP -> sender hourly -> sender daily ->
  // canonical target inbox) so an exhausted attacker cannot poison arbitrary victims' target
  // buckets or bypass per-recipient caps with `+tag` / trailing-dot variations.
  const limited =
    (await enforce(
      c,
      `household-invite-ip:${clientIp(c)}`,
      INVITE_LIMIT_PER_IP_PER_HOUR,
      INVITE_WINDOW_SECONDS
    )) ??
    (await enforce(
      c,
      `household-invite-user:${userId}`,
      INVITE_LIMIT_PER_USER_PER_HOUR,
      INVITE_WINDOW_SECONDS
    )) ??
    (await enforce(
      c,
      `household-invite-user-day:${userId}`,
      INVITE_LIMIT_PER_USER_PER_DAY,
      INVITE_DAY_SECONDS
    )) ??
    (await enforce(
      c,
      `household-invite-target:${inviteAddressBucket(check.email)}`,
      INVITE_LIMIT_PER_TARGET_PER_HOUR,
      INVITE_WINDOW_SECONDS
    )) ??
    (await enforce(
      c,
      `household-invite-target-day:${inviteAddressBucket(check.email)}`,
      INVITE_LIMIT_PER_TARGET_PER_DAY,
      INVITE_DAY_SECONDS
    ));
  if (limited) return limited;

  const [household, inviter] = await Promise.all([
    db.first<{ id: number }>(c.env.DB, 'SELECT id FROM households WHERE id = ?', householdId),
    getVerifiedUserEmail(c.env.DB, userId),
  ]);
  if (!household) throw new HttpError(404, NOT_FOUND.household);

  // Keep token_hash populated (NOT NULL UNIQUE) with an unexposed random hash so zero secret
  // leaves the server in the HTTP response or email.
  const tokenHash = await sha256Hex(randomInviteToken());
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);

  // Atomically replace any older pending invite and insert the new one ONLY while the household
  // still exists and the caller still holds owner/admin membership (prevents FK 500 or sending
  // mail after concurrent inviter removal / household deletion).
  const [, inserted] = await db.batch(c.env.DB, [
    c.env.DB.prepare(
      `DELETE FROM household_invites
        WHERE household_id = ?
          AND LOWER(invited_email) = ?
          AND accepted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM household_members hm
             WHERE hm.household_id = ? AND hm.user_id = ? AND hm.role IN ('owner', 'admin')
          )`
    ).bind(householdId, check.email, householdId, userId),
    c.env.DB.prepare(
      `INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at)
       SELECT ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM households WHERE id = ?)
          AND EXISTS (
            SELECT 1 FROM household_members hm
             WHERE hm.household_id = ? AND hm.user_id = ? AND hm.role IN ('owner', 'admin')
          )`
    ).bind(
      householdId,
      check.email,
      check.role,
      tokenHash,
      userId,
      expiresAt,
      householdId,
      householdId,
      userId
    ),
  ]);

  if ((inserted.meta.changes ?? 0) === 0) {
    const latestMembership = await getMembership(c.env.DB, householdId, userId);
    if (!latestMembership) throw new HttpError(404, NOT_FOUND.household);
    throw new HttpError(403, 'Only household owners or admins can send invites');
  }

  // The mail names the inviter by their confirmed address and leaves out the household name and
  // the username: both are text the inviter typed, and the mail goes to any address. The app shows
  // the household name once the invitee has signed in with the invited address.
  const mail = renderHouseholdInvite({
    inviterEmail: inviter.email,
    role: check.role,
    ttlHours: INVITE_TTL_HOURS,
    ...mailOriginsOf(c.env),
    // The invitee's calendar when the address has an account, else the request's.
    timeZone: await mailZoneFor(c, { email: check.email }),
  });

  let emailSent = false;
  try {
    const mailResult = await sendMail(c.env, check.email, mail.subject, mail.html, {
      text: mail.text,
    });
    emailSent = mailResult.sent;
  } catch (err) {
    console.error('Household invite email could not be sent:', err);
    emailSent = false;
  }

  return c.json(
    {
      id: inserted.meta.last_row_id,
      household_id: householdId,
      invited_email: check.email,
      role: check.role,
      expires_at: expiresAt,
      email_sent: emailSent,
    },
    201
  );
});

// ── GET /api/households/invites/incoming — pending invites for the current user
householdsRoutes.get('/api/households/invites/incoming', requireAuth, async (c) => {
  const userId = c.get('userId');
  const limited = await enforce(
    c,
    `household-inbox-user:${userId}`,
    READ_LIMIT_PER_USER_PER_HOUR,
    INVITE_WINDOW_SECONDS
  );
  if (limited) return limited;
  const { email, verified } = await getVerifiedUserEmail(c.env.DB, userId);
  if (!email || !verified) return c.json([]);

  const rows = await db.all<{
    id: number;
    household_id: number;
    household_name: string;
    role: string;
    inviter_username: string | null;
    inviter_email: string | null;
    expires_at: string;
    created_at: string;
  }>(
    c.env.DB,
    `SELECT hi.id,
            hi.household_id,
            h.name AS household_name,
            hi.role,
            inviter.username AS inviter_username,
            inviter.email AS inviter_email,
            hi.expires_at,
            hi.created_at
       FROM household_invites hi
       JOIN households h ON h.id = hi.household_id
       JOIN household_members inv_hm
         ON inv_hm.household_id = hi.household_id
        AND inv_hm.user_id = hi.invited_by
        AND inv_hm.role IN ('owner', 'admin')
       JOIN users inviter ON inviter.id = hi.invited_by
      WHERE LOWER(hi.invited_email) = ?
        AND hi.accepted_at IS NULL
        AND datetime(hi.expires_at) > datetime('now')
        AND NOT EXISTS (
          SELECT 1 FROM household_members me
           WHERE me.household_id = hi.household_id AND me.user_id = ?
        )
      ORDER BY hi.created_at DESC`,
    email,
    userId
  );

  return c.json(
    rows.map((r) => ({
      id: r.id,
      household_id: r.household_id,
      household_name: r.household_name,
      role: r.role,
      invited_by_label: r.inviter_username?.trim() || r.inviter_email?.trim() || 'Household member',
      expires_at: r.expires_at,
      created_at: r.created_at,
    }))
  );
});

// ── POST /api/households/invites/:id/accept — accept a pending invite by id ──
householdsRoutes.post('/api/households/invites/:id/accept', requireAuth, async (c) => {
  const userId = c.get('userId');
  const inviteId = parsePositiveInt(c.req.param('id'));
  if (inviteId === null) {
    throw new HttpError(400, 'Invalid invite id');
  }
  const limited = await enforceRespondLimit(c, userId);
  if (limited) return limited;

  const { email: userEmail, verified } = await getVerifiedUserEmail(c.env.DB, userId);
  if (!userEmail) {
    throw new HttpError(
      400,
      'Your account must have an email address to accept a household invite'
    );
  }
  if (!verified) {
    return c.json(EMAIL_UNCONFIRMED, 403);
  }

  const invite = await db.first<{
    id: number;
    household_id: number;
    invited_email: string;
    role: string;
    invited_by: number | null;
    expires_at: string;
    accepted_at: string | null;
  }>(
    c.env.DB,
    'SELECT id, household_id, invited_email, role, invited_by, expires_at, accepted_at FROM household_invites WHERE id = ?',
    inviteId
  );

  // Return 404 (never 403) when the invite belongs to another email so sequential ids cannot be probed.
  if (!invite || invite.invited_email.trim().toLowerCase() !== userEmail) {
    throw new HttpError(404, NOT_FOUND.invite);
  }

  const joined = await claimAndJoinInvite(c.env.DB, invite, userId, userEmail);
  await tellInviterAboutJoin(c, invite, userEmail);
  return c.json(joined);
});

// ── POST /api/households/invites/:id/decline — decline a pending invite by id
householdsRoutes.post('/api/households/invites/:id/decline', requireAuth, async (c) => {
  const userId = c.get('userId');
  const inviteId = parsePositiveInt(c.req.param('id'));
  if (inviteId === null) {
    throw new HttpError(400, 'Invalid invite id');
  }
  const limited = await enforceRespondLimit(c, userId);
  if (limited) return limited;

  const { email: userEmail, verified } = await getVerifiedUserEmail(c.env.DB, userId);
  if (!userEmail) {
    throw new HttpError(
      400,
      'Your account must have an email address to decline a household invite'
    );
  }
  if (!verified) {
    return c.json(EMAIL_UNCONFIRMED, 403);
  }

  const res = await db.run(
    c.env.DB,
    'DELETE FROM household_invites WHERE id = ? AND LOWER(invited_email) = ? AND accepted_at IS NULL',
    inviteId,
    userEmail
  );
  if ((res.meta.changes ?? 0) === 0) {
    throw new HttpError(404, NOT_FOUND.invite);
  }
  return c.json({ ok: true });
});

// ── DELETE /api/households/:id/invites/:inviteId — revoke a pending invite ───
householdsRoutes.delete('/api/households/:id/invites/:inviteId', requireAuth, async (c) => {
  const userId = c.get('userId');
  const householdId = parsePositiveInt(c.req.param('id'));
  const inviteId = parsePositiveInt(c.req.param('inviteId'));
  if (householdId === null || inviteId === null) {
    throw new HttpError(400, 'Invalid household or invite id');
  }

  const membership = await getMembership(c.env.DB, householdId, userId);
  if (!membership) throw new HttpError(404, NOT_FOUND.household);
  if (membership.role !== 'owner' && membership.role !== 'admin') {
    throw new HttpError(403, 'Only household owners or admins can revoke invites');
  }
  const limited = await enforce(
    c,
    `household-revoke-user:${userId}`,
    REVOKE_LIMIT_PER_USER_PER_HOUR,
    INVITE_WINDOW_SECONDS
  );
  if (limited) return limited;

  const res = await db.run(
    c.env.DB,
    'DELETE FROM household_invites WHERE id = ? AND household_id = ? AND accepted_at IS NULL',
    inviteId,
    householdId
  );
  if ((res.meta.changes ?? 0) === 0) {
    throw new HttpError(404, NOT_FOUND.pendingInvite);
  }
  return c.json({ ok: true });
});

// ── POST /api/households/invites/accept — legacy token acceptance fallback ───
householdsRoutes.post('/api/households/invites/accept', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = (await c.req.json().catch(() => ({}))) as { token?: unknown };
  const rawToken = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!rawToken || rawToken.length < 16) {
    throw new HttpError(400, 'Invite token is required');
  }
  const limited = await enforceRespondLimit(c, userId);
  if (limited) return limited;

  const { email: userEmail, verified } = await getVerifiedUserEmail(c.env.DB, userId);
  if (!userEmail) {
    throw new HttpError(
      400,
      'Your account must have an email address to accept a household invite'
    );
  }
  if (!verified) {
    return c.json(EMAIL_UNCONFIRMED, 403);
  }

  const tokenHash = await sha256Hex(rawToken);
  const invite = await db.first<{
    id: number;
    household_id: number;
    invited_email: string;
    role: string;
    invited_by: number | null;
    expires_at: string;
    accepted_at: string | null;
  }>(
    c.env.DB,
    'SELECT id, household_id, invited_email, role, invited_by, expires_at, accepted_at FROM household_invites WHERE token_hash = ?',
    tokenHash
  );

  if (!invite) throw new HttpError(404, 'Invite token is invalid');
  if (invite.invited_email.trim().toLowerCase() !== userEmail) {
    throw new HttpError(403, 'This invite was issued for a different email address');
  }

  const joined = await claimAndJoinInvite(c.env.DB, invite, userId, userEmail);
  await tellInviterAboutJoin(c, invite, userEmail);
  return c.json(joined);
});

// ── DELETE /api/households/:id/members/:userId — remove member or leave ──────
householdsRoutes.delete('/api/households/:id/members/:userId', requireAuth, async (c) => {
  const actorId = c.get('userId');
  const householdId = parsePositiveInt(c.req.param('id'));
  const targetUserId = parsePositiveInt(c.req.param('userId'));
  if (householdId === null || targetUserId === null) {
    throw new HttpError(400, 'Invalid household or user id');
  }

  const actor = await getMembership(c.env.DB, householdId, actorId);
  if (!actor) throw new HttpError(404, NOT_FOUND.household);

  const target = await getMembership(c.env.DB, householdId, targetUserId);
  if (!target) throw new HttpError(404, NOT_FOUND.member);

  const isSelf = actorId === targetUserId;
  const isManager = actor.role === 'owner' || actor.role === 'admin';
  if (!isSelf && !isManager) {
    throw new HttpError(403, 'Only owners or admins can remove other members');
  }
  if (!isSelf && target.role === 'owner' && actor.role !== 'owner') {
    throw new HttpError(403, 'Only an owner can remove another owner');
  }

  // Prevent removing the last owner while other members remain.
  if (target.role === 'owner') {
    const counts = await db.first<{ owners: number; total: number }>(
      c.env.DB,
      `SELECT
         SUM(CASE WHEN role = 'owner' THEN 1 ELSE 0 END) AS owners,
         COUNT(*) AS total
       FROM household_members WHERE household_id = ?`,
      householdId
    );
    if ((counts?.owners ?? 0) <= 1 && (counts?.total ?? 0) > 1) {
      throw new HttpError(
        400,
        'Cannot remove the last owner while other members belong to the household'
      );
    }
  }

  // Remove member, cancel any pending invites they issued for this household, and reset any of
  // their profiles linked to this household back to private. For owners, re-check inside the same
  // serialized D1 transaction that removing them will not leave an ownerless household (e.g. if a
  // pending invite was accepted concurrently).
  const ownerGuard =
    target.role === 'owner'
      ? ` AND (
            (SELECT COUNT(*) FROM household_members WHERE household_id = ? AND role = 'owner') > 1
            OR (SELECT COUNT(*) FROM household_members WHERE household_id = ?) <= 1
          )`
      : '';
  const ownerGuardArgs = target.role === 'owner' ? [householdId, householdId] : [];

  const [, , deletedMember] = await db.batch(c.env.DB, [
    c.env.DB.prepare(
      `UPDATE profiles SET household_id = NULL, visibility = 'private'
        WHERE user_id = ? AND household_id = ?${ownerGuard}`
    ).bind(targetUserId, householdId, ...ownerGuardArgs),
    c.env.DB.prepare(
      `DELETE FROM household_invites
        WHERE household_id = ? AND invited_by = ? AND accepted_at IS NULL${ownerGuard}`
    ).bind(householdId, targetUserId, ...ownerGuardArgs),
    c.env.DB.prepare(
      `DELETE FROM household_members
        WHERE household_id = ? AND user_id = ?${ownerGuard}`
    ).bind(householdId, targetUserId, ...ownerGuardArgs),
  ]);

  if ((deletedMember.meta.changes ?? 0) === 0) {
    const stillThere = await getMembership(c.env.DB, householdId, targetUserId);
    if (!stillThere) throw new HttpError(404, NOT_FOUND.member);
    throw new HttpError(
      400,
      'Cannot remove the last owner while other members belong to the household'
    );
  }

  // If the household now has zero members, clear any lingering profile links and invites before
  // deleting the household atomically so a concurrent visibility race can never trip an FK error.
  const remaining = await db.first<{ n: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS n FROM household_members WHERE household_id = ?',
    householdId
  );
  if ((remaining?.n ?? 0) === 0) {
    await db.batch(c.env.DB, [
      c.env.DB.prepare(
        "UPDATE profiles SET household_id = NULL, visibility = 'private' WHERE household_id = ? AND NOT EXISTS (SELECT 1 FROM household_members WHERE household_id = ?)"
      ).bind(householdId, householdId),
      c.env.DB.prepare(
        'DELETE FROM household_invites WHERE household_id = ? AND NOT EXISTS (SELECT 1 FROM household_members WHERE household_id = ?)'
      ).bind(householdId, householdId),
      c.env.DB.prepare(
        'DELETE FROM households WHERE id = ? AND NOT EXISTS (SELECT 1 FROM household_members WHERE household_id = ?)'
      ).bind(householdId, householdId),
    ]);
  }

  return c.json({ ok: true });
});

// ── PUT /api/profiles/:id/visibility — owner sets profile visibility & link ──
householdsRoutes.put('/api/profiles/:id/visibility', requireAuth, async (c) => {
  const userId = c.get('userId');
  const profileId = parsePositiveInt(c.req.param('id'));
  if (profileId === null) {
    throw new HttpError(400, 'Invalid profile id');
  }

  // Strictly owner-only: a shared household member cannot change another user's profile visibility.
  const profile = await db.first<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM profiles WHERE id = ? AND user_id = ?',
    profileId,
    userId
  );
  if (!profile) throw new HttpError(404, NOT_FOUND.profile);

  const check = validateProfileVisibilityPayload(await c.req.json().catch(() => ({})));
  if (!check.ok) throw new HttpError(400, check.error);

  if (check.householdId !== null) {
    const member = await getMembership(c.env.DB, check.householdId, userId);
    if (!member) {
      throw new HttpError(403, 'You must be a member of that household to link a profile to it');
    }
  }

  const storedHouseholdId = check.visibility === 'private' ? null : check.householdId;

  if (storedHouseholdId !== null) {
    // Enforce membership atomically inside the UPDATE so a concurrent leave/remove cannot leave
    // a profile linked to a household the user no longer belongs to.
    const res = await db.run(
      c.env.DB,
      `UPDATE profiles
          SET visibility = ?, household_id = ?
        WHERE id = ? AND user_id = ?
          AND EXISTS (
            SELECT 1 FROM household_members hm
             WHERE hm.household_id = ? AND hm.user_id = ?
          )`,
      check.visibility,
      storedHouseholdId,
      profileId,
      userId,
      storedHouseholdId,
      userId
    );
    if ((res.meta.changes ?? 0) === 0) {
      throw new HttpError(403, 'You must be a member of that household to link a profile to it');
    }
  } else {
    await db.run(
      c.env.DB,
      'UPDATE profiles SET visibility = ?, household_id = NULL WHERE id = ? AND user_id = ?',
      check.visibility,
      profileId,
      userId
    );
  }

  return c.json({
    id: profileId,
    name: profile.name,
    visibility: check.visibility,
    household_id: storedHouseholdId,
  });
});
