/**
 * What the API answers when an invite, a member or a shared profile cannot be changed
 * (worker/src/routes/households.ts). What is wrong with a household's name or an address is in
 * householdSchema.messages.ts.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  alreadyAccepted: 'Invite has already been accepted',
  expired: 'Invite has expired',
  notValid: 'Invite is no longer valid',
  unknownInvite: 'Invite token is invalid',
  otherAddress: 'This invite was issued for a different email address',
  alreadyMember: 'You are already a member of this household',
  theyAreMember: 'That email address is already a member of this household',
  acceptNeedsEmail: 'Your account must have an email address to accept a household invite',
  declineNeedsEmail: 'Your account must have an email address to decline a household invite',
  // One name for each household somebody belongs to.
  sameName: 'You already belong to a household named "{name}"',
  sameNameJoin:
    'You already belong to a household named "{name}", so you cannot join another one with that name.',
  // What takes a role in the household.
  inviteRole: 'Only household owners or admins can send invites',
  revokeRole: 'Only household owners or admins can revoke invites',
  removeRole: 'Only owners or admins can remove other members',
  removeOwnerRole: 'Only an owner can remove another owner',
  lastOwner: 'Cannot remove the last owner while other members belong to the household',
  linkRole: 'You must be a member of that household to link a profile to it',
} as const;

export type HouseholdAnswers = typeof EN;
export const HOUSEHOLD_ANSWERS = /* @__PURE__ */ defineCopy('i18n:household-answers', EN);
