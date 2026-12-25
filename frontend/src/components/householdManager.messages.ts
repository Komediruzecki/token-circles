/** The household's cards in Settings: who owes whom, the members and their invites, and what each profile shows them. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  // How far a profile is open to the household, in the order the picker lists it.
  level: select({
    private: 'Private',
    household_summary: 'Totals only',
    household_view: 'View only',
    household_shared: 'View and edit',
  }),
  levelMeans: select({
    private: 'Only you see it.',
    household_summary:
      'The household sees its totals and charts, never a single transaction, account or bill.',
    household_view: 'The household sees every record and changes none.',
    household_shared:
      'The household sees and changes every record. Renaming, emptying, deleting and sharing it stay with you.',
  }),
  // Beside a member's name, and in the picker of an invite.
  role: select({ owner: 'owner', admin: 'admin', member: 'member' }),
  roleToGive: select({ member: 'Member', admin: 'Admin' }),
  userNumber: 'User #{id}',
  householdWith: '{household} (with {people})',
  householdOnlyYou: '{household} (only you)',
  notCreated: 'Could not create household',
  created: 'Household "{name}" created',
  inviteNotSent: 'Could not send invite',
  inviteEmailed: 'Invite emailed to {email}',
  inviteSaved:
    'Invite saved for {email}, but the email could not be sent right now. Let them know they can accept it after signing in.',
  notAccepted: 'Could not accept invite',
  notDeclined: 'Could not decline invite',
  joined: 'Joined "{name}"',
  declined: 'Declined invite to "{name}"',
  revokeSure: 'Revoke the pending invite for {email} to join "{name}"?',
  revoke: 'Revoke',
  inviteNotRevoked: 'Could not revoke invite',
  inviteRevoked: 'Revoked invite for {email}',
  leaveSure:
    'Leave household "{name}"? Your shared profiles in this household will become private.',
  removeSure: 'Remove {member} from "{name}"? They will lose access to shared household profiles.',
  leave: 'Leave',
  remove: 'Remove',
  memberNotRemoved: 'Could not remove member',
  membersUpdated: 'Household membership updated',
  visibilityNotUpdated: 'Could not update profile visibility',
  visibilityUpdated: 'Profile visibility updated',
  reverseSure:
    'Reverse "{description}" ({amount} from {from} to {to})? Both transfer legs and account balance changes will be undone.',
  reverseTransfer: 'Reverse transfer',
  transferNotReversed: 'Could not reverse cross-profile transfer',
  transferReversed: 'Cross-profile transfer reversed',
  whoOwesWhom: 'Who owes whom',
  whoOwesWhomInfo:
    'Track Borrowed and Reimbursements transfers between profiles. Combined household views net internal pairs to zero.',
  openWhoOwesWhom: 'Open Who owes whom',
  recordTransfer: 'Record transfer',
  balancesNotLoaded: "Who owes whom didn't load.",
  needsTwoProfiles: 'Add or join a second profile to track cross-profile transfers and balances.',
  allSettled: 'All settled between profiles.',
  owes: '{debtor} owes {creditor}',
  kind: select({
    borrowed: 'Borrowed',
    reimbursement: 'Reimbursement',
    standard: 'Standard transfer',
  }),
  recentTransfers: 'Recent cross-profile transfers',
  // "View and edit" is the level above.
  reverseNeedsEdit: 'Reversing it needs View and edit on both profiles.',
  reverseThis: 'Reverse transfer {description}',
  reverse: 'Reverse',
  shareTitle: 'Share a profile with your household',
  needsAccount: 'Sharing needs an account.',
  createAccount: 'Create account',
  title: 'Multi-user households & sharing',
  pendingInvitations: 'Pending invitations',
  invitedBy: 'Invited by {person} · Expires {date}',
  acceptInvite: 'Accept invite to {name}',
  accept: 'Accept',
  declineInvite: 'Decline invite to {name}',
  decline: 'Decline',
  newName: 'New household name',
  newNameExample: 'New household name (e.g. Home)',
  create: 'Create household',
  nameTaken: 'You already belong to a household named “{name}”. Choose a different name.',
  yourHouseholds: 'Your households',
  householdNamed: '{name} household',
  leaveThis: 'Leave {name}',
  removeThis: 'Remove {member} from {name}',
  inviteMember: 'Invite member',
  inviteMemberInfo:
    'We email them a notification with no secret link. They sign in with this email address to accept inside Token Circles.',
  aboutInviteMember: 'About Invite member',
  inviteEmailFor: 'Invite email for {name}',
  inviteRoleFor: 'Invite role for {name}',
  sendInvite: 'Send invite',
  pendingInvites: 'Pending invites',
  expires: 'Expires {date}',
  revokeInvite: 'Revoke invite for {email}',
  visibility: 'Profile visibility',
  visibilityInfo: 'What each level lets the household see:',
  aboutVisibility: 'About Profile visibility',
  visibilityFor: 'Visibility for {name}',
  householdFor: 'Household for {name}',
} as const

export type SharingMessages = typeof EN
export const SHARING = /* @__PURE__ */ defineCopy('i18n:household-sharing', EN)
