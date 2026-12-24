/** Settings, Data, API access: making a token, the list of them, and revoking one. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  name: 'Token name',
  nameExample: 'e.g. Claude on my laptop',
  scopes: 'Scopes',
  scope: select({ read: 'Read', write: 'Write', import: 'Import' }),
  scopeMeans: select({
    read: 'Transactions, budgets, reference data, snapshots',
    write: 'Add transactions, categorize, tag rules, budgets',
    import: 'Upload statements and undo import batches',
  }),
  scopeOnToken: select({ read: 'read', write: 'write', import: 'import' }),
  defaultProfile: 'Default profile',
  defaultProfileInfo:
    'Which profile a request acts on when it does not name one. Worth setting if you have more than one, so a client cannot write into the wrong ledger.',
  aboutDefaultProfile: 'About Default profile',
  noDefault: 'No default: use the first profile',
  create: 'Create token',
  creating: 'Creating…',
  notCreated: 'Could not create the token',
  // Made, but its answer, and so its one-time secret, never arrived whole.
  secretLost:
    "The token was made, but Token Circles didn't send its secret back, so it can't be shown. Delete it in the list below and make another.",
  loading: 'Loading…',
  notLoaded: 'Could not load your tokens.',
  none: 'No tokens yet.',
  firstProfile: 'First profile',
  profileDeleted: 'Its profile was deleted',
  profileNumber: 'Profile {id}',
  created: 'Created {date}',
  lastUsed: 'Last used {date}',
  neverUsed: 'Never used',
  revoked: 'Revoked',
  revoke: 'Revoke',
  revokeSure: 'Revoke "{name}"? Anything still using this token stops working immediately.',
  tokenRevoked: '"{name}" revoked',
  notRevoked: 'Could not revoke the token',
  copyNow: 'Copy your token now',
  shownOnce:
    'This is the only time it can be shown. We store only a hash of it, so if you lose it you will need to revoke this token and create another.',
  copyToken: 'Copy token',
  copied: 'Copied',
  notCopied: "Couldn't copy. Select the token and copy it by hand.",
  pointClientAt: 'Point an MCP client at:',
  savedIt: 'I’ve saved it',
} as const

export type ApiAccessMessages = typeof EN
export const API_ACCESS = /* @__PURE__ */ defineCopy('i18n:api-access', EN)
