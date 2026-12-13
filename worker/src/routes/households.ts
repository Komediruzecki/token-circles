/**
 * Multi-user households, membership invites, and profile visibility routes (Plan C Phase 1).
 *
 * Cloud-only routes (`WORKER_ONLY` in shared/contract/routes.ts) because local-first
 * runs in a single browser with no multi-user accounts or invites.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { HttpError } from '../http';
import * as db from '../db';
import { sha256Hex } from '../email-verification';
import {
  validateHouseholdName,
  validateInvitePayload,
  validateProfileVisibilityPayload,
} from '../../../shared/householdSchema';

export const householdsRoutes = new Hono<AppEnv>();

const INVITE_TTL_DAYS = 7;

function randomInviteToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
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
  const inClause = hIds.map(() => '?').join(',');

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
        WHERE hm.household_id IN (${inClause})
        ORDER BY hm.joined_at, hm.user_id`,
      ...hIds
    ),
    db.all<{
      id: number;
      household_id: number;
      invited_email: string;
      role: string;
      expires_at: string;
      created_at: string;
    }>(
      c.env.DB,
      `SELECT id, household_id, invited_email, role, expires_at, created_at
         FROM household_invites
        WHERE household_id IN (${inClause})
          AND accepted_at IS NULL
          AND expires_at > datetime('now')
        ORDER BY created_at DESC`,
      ...hIds
    ),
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
        WHERE household_id IN (${inClause})
          AND (user_id = ? OR visibility IN ('household_shared', 'household_view', 'household_summary'))
        ORDER BY id`,
      ...hIds,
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

  const [inserted] = await db.batch(c.env.DB, [
    c.env.DB.prepare('INSERT INTO households (name, created_by) VALUES (?, ?)').bind(
      check.name,
      userId
    ),
    c.env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (last_insert_rowid(), ?, 'owner')"
    ).bind(userId),
  ]);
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

// ── POST /api/households/:id/invites — invite a member by email ──────────────
householdsRoutes.post('/api/households/:id/invites', requireAuth, async (c) => {
  const userId = c.get('userId');
  const householdId = parseInt(c.req.param('id') ?? '', 10);
  if (!Number.isInteger(householdId) || householdId <= 0) {
    throw new HttpError(400, 'Invalid household id');
  }

  const membership = await getMembership(c.env.DB, householdId, userId);
  if (!membership) throw new HttpError(404, 'Household not found');
  if (membership.role !== 'owner' && membership.role !== 'admin') {
    throw new HttpError(403, 'Only household owners or admins can send invites');
  }

  const check = validateInvitePayload(await c.req.json().catch(() => ({})));
  if (!check.ok) throw new HttpError(400, check.error);

  // Prevent inviting someone who is already a member.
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

  const rawToken = randomInviteToken();
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);

  const res = await db.run(
    c.env.DB,
    `INSERT INTO household_invites (household_id, invited_email, role, token_hash, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    householdId,
    check.email,
    check.role,
    tokenHash,
    userId,
    expiresAt
  );

  return c.json(
    {
      id: res.meta.last_row_id,
      household_id: householdId,
      invited_email: check.email,
      role: check.role,
      expires_at: expiresAt,
      token: rawToken,
    },
    201
  );
});

// ── POST /api/households/invites/accept — accept an invite token ─────────────
householdsRoutes.post('/api/households/invites/accept', requireAuth, async (c) => {
  const userId = c.get('userId');
  const body = (await c.req.json().catch(() => ({}))) as { token?: unknown };
  const rawToken = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!rawToken || rawToken.length < 16) {
    throw new HttpError(400, 'Invite token is required');
  }

  const user = await db.first<{ email: string | null }>(
    c.env.DB,
    'SELECT email FROM users WHERE id = ?',
    userId
  );
  const userEmail = user?.email?.trim().toLowerCase() ?? '';
  if (!userEmail) {
    throw new HttpError(
      400,
      'Your account must have an email address to accept a household invite'
    );
  }

  const tokenHash = await sha256Hex(rawToken);
  const invite = await db.first<{
    id: number;
    household_id: number;
    invited_email: string;
    role: string;
    expires_at: string;
    accepted_at: string | null;
  }>(
    c.env.DB,
    'SELECT id, household_id, invited_email, role, expires_at, accepted_at FROM household_invites WHERE token_hash = ?',
    tokenHash
  );

  if (!invite) throw new HttpError(404, 'Invite token is invalid');
  if (invite.accepted_at !== null) throw new HttpError(409, 'Invite has already been accepted');

  // Compare ISO UTC timestamps cleanly.
  const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (invite.expires_at <= nowSql) {
    throw new HttpError(410, 'Invite has expired');
  }

  if (invite.invited_email.trim().toLowerCase() !== userEmail) {
    throw new HttpError(403, 'This invite was issued for a different email address');
  }

  await db.batch(c.env.DB, [
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO household_members (household_id, user_id, role) VALUES (?, ?, ?)'
    ).bind(invite.household_id, userId, invite.role),
    c.env.DB.prepare(
      "UPDATE household_invites SET accepted_at = datetime('now') WHERE id = ?"
    ).bind(invite.id),
  ]);

  return c.json({
    ok: true,
    household_id: invite.household_id,
    role: invite.role,
  });
});

// ── DELETE /api/households/:id/members/:userId — remove member or leave ──────
householdsRoutes.delete('/api/households/:id/members/:userId', requireAuth, async (c) => {
  const actorId = c.get('userId');
  const householdId = parseInt(c.req.param('id') ?? '', 10);
  const targetUserId = parseInt(c.req.param('userId') ?? '', 10);
  if (
    !Number.isInteger(householdId) ||
    householdId <= 0 ||
    !Number.isInteger(targetUserId) ||
    targetUserId <= 0
  ) {
    throw new HttpError(400, 'Invalid household or user id');
  }

  const actor = await getMembership(c.env.DB, householdId, actorId);
  if (!actor) throw new HttpError(404, 'Household not found');

  const target = await getMembership(c.env.DB, householdId, targetUserId);
  if (!target) throw new HttpError(404, 'Member not found');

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

  // Remove member and reset any of their profiles linked to this household back to private.
  await db.batch(c.env.DB, [
    c.env.DB.prepare(
      "UPDATE profiles SET household_id = NULL, visibility = 'private' WHERE user_id = ? AND household_id = ?"
    ).bind(targetUserId, householdId),
    c.env.DB.prepare('DELETE FROM household_members WHERE household_id = ? AND user_id = ?').bind(
      householdId,
      targetUserId
    ),
  ]);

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
  const profileId = parseInt(c.req.param('id') ?? '', 10);
  if (!Number.isInteger(profileId) || profileId <= 0) {
    throw new HttpError(400, 'Invalid profile id');
  }

  // Strictly owner-only: a shared household member cannot change another user's profile visibility.
  const profile = await db.first<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM profiles WHERE id = ? AND user_id = ?',
    profileId,
    userId
  );
  if (!profile) throw new HttpError(404, 'Profile not found');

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
