/** What a figure counts and what it leaves out, in the tip beside it (DataScopeInfo.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  // Each stands before what it names. The ones with a value are the same, read out in one go.
  profiles: 'Profiles:',
  profilesAre: 'Profiles: {names}.',
  tag: 'Tag:',
  tagIs: 'Tag: {name}.',
  excluded: 'Excluded:',
  excludedAre: 'Excluded: {categories}.',
  including: 'Including excluded:',
  showingExcluded: 'Showing excluded categories: {categories}.',
  // The amount of all the categories before it.
  total: '({amount} total)',

  balances: 'Account balances always include all transactions, including excluded categories.',
  balancesShort: 'Account balances always include all categories.',

  hide: 'Hide excluded in this view',
  include: 'Include excluded in this view',
} as const

export type DataScopeMessages = typeof EN
export const SCOPE = /* @__PURE__ */ defineCopy('i18n:data-scope', EN)
