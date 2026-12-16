/**
 * householdSchema — shared validation & types for multi-user households and profile visibility.
 *
 * Pure and runtime-neutral: used by Worker routes and frontend UI.
 */

import { STORED_EMAIL_PATTERN } from './signInSchema';

/**
 * Who sees a profile, from the least to the most: only its owner; the household its totals and
 * charts; the household every record, changing none; the household every record, changing them.
 * The labels people see are Private, Totals only, View only and View and edit
 * (frontend/src/components/HouseholdManager.tsx).
 */
export const PROFILE_VISIBILITIES = [
  'private',
  'household_summary',
  'household_view',
  'household_shared',
] as const;

export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

export const HOUSEHOLD_ROLES = ['owner', 'admin', 'member'] as const;

export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];

export const INVITE_ROLES = ['admin', 'member'] as const;

export type InviteRole = (typeof INVITE_ROLES)[number];

export function isProfileVisibility(value: unknown): value is ProfileVisibility {
  return typeof value === 'string' && (PROFILE_VISIBILITIES as readonly string[]).includes(value);
}

export function isInviteRole(value: unknown): value is InviteRole {
  return typeof value === 'string' && (INVITE_ROLES as readonly string[]).includes(value);
}

/**
 * A household name as it is stored and shown: NFKC (so full-width and other compatibility forms
 * become their plain letters), with Unicode format characters (zero-width spaces and joiners,
 * BiDi marks) taken out, every run of whitespace collapsed to one space, and the ends trimmed.
 * Two names that look the same on screen then compare equal.
 */
export function normalizeHouseholdName(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * The key two household names are compared by for the one-name-per-person rule: the normalised
 * name, case folded. Stored names from before normalisation compare by the same key.
 */
export function householdNameKey(name: string): string {
  return normalizeHouseholdName(name).toLowerCase();
}

export function validateHouseholdName(
  raw: unknown
): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === 'string' ? normalizeHouseholdName(raw) : '';
  if (name.length < 1) return { ok: false, error: 'Household name is required' };
  if (name.length > 80)
    return { ok: false, error: 'Household name must be 80 characters or fewer' };
  return { ok: true, name };
}

export function validateInvitePayload(
  raw: unknown
): { ok: true; email: string; role: InviteRole } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid invite payload' };
  const obj = raw as Record<string, unknown>;
  const email = typeof obj.email === 'string' ? obj.email.trim().toLowerCase() : '';
  if (!email || !STORED_EMAIL_PATTERN.test(email) || email.length > 254) {
    return { ok: false, error: 'A valid email address is required' };
  }
  const role: InviteRole =
    obj.role === undefined || obj.role === ''
      ? 'member'
      : isInviteRole(obj.role)
        ? obj.role
        : ('' as InviteRole);
  if (!role) {
    return { ok: false, error: 'Role must be "member" or "admin"' };
  }
  return { ok: true, email, role };
}

export function validateProfileVisibilityPayload(
  raw: unknown
):
  | { ok: true; visibility: ProfileVisibility; householdId: number | null }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid visibility payload' };
  const obj = raw as Record<string, unknown>;
  if (!isProfileVisibility(obj.visibility)) {
    return {
      ok: false,
      error:
        'Visibility must be "private", "household_summary", "household_view" or "household_shared"',
    };
  }
  const rawHouseholdId = obj.household_id ?? obj.householdId;
  let householdId: number | null = null;
  if (rawHouseholdId !== null && rawHouseholdId !== undefined && rawHouseholdId !== '') {
    const n = Number(rawHouseholdId);
    if (!Number.isInteger(n) || n <= 0) {
      return { ok: false, error: 'household_id must be a positive integer or null' };
    }
    householdId = n;
  }
  if (obj.visibility !== 'private' && householdId === null) {
    return { ok: false, error: 'Select a household to share this profile with' };
  }
  return { ok: true, visibility: obj.visibility, householdId };
}
