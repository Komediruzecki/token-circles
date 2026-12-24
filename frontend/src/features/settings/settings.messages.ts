/** Settings: the page and its sections. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Settings',
  sections: 'Settings sections',
  general: 'General',
  account: 'Account',
  household: 'Household',
  data: 'Data',
  about: 'About',
  /** The "i" beside a card's title, for a screen reader. */
  aboutCard: 'About {title}',
  planAndBilling: 'Plan & billing',
  apiAccess: 'API access',
  apiTokens: 'Personal access tokens',
  apiTokensInfo:
    'Connect Claude or another MCP client to this account. A token carries only the scopes you grant, and you can revoke it at any time.',
  noTokens: 'No tokens',
  tokens: plural({ one: '{n} token', other: '{n} tokens' }),
} as const

export type SettingsMessages = typeof EN
export const SETTINGS = /* @__PURE__ */ defineCopy('i18n:settings', EN)
