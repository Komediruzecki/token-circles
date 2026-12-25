/** Settings, Household: the profiles, and which ones show together. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  profiles: 'Profiles',
  profilesInfo: 'The profiles you tick show together, in every page and total.',
  loadProfiles: 'Load Profiles',
  selectAll: 'Select all',
  clearSelection: 'Clear',
  renameProfile: 'Rename profile',
  active: 'Active',
  newNameFor: 'New name for {name}',
  overview: 'Household Overview',
  profile: 'Profile',
  entries: 'Txns',
  accounts: 'Accts',
  total: 'Total',
  profileNotDeleted: 'Failed to delete profile',
  lockedHint:
    'This is your active profile, so it is always included: new transactions, categories and accounts are saved to it. To change it, switch profiles in the profile menu.',
} as const

export type HouseholdMessages = typeof EN
export const HOUSEHOLD = /* @__PURE__ */ defineCopy('i18n:settings-household', EN)
