/**
 * Counterparties: the page, the figure of who paid what (FlowMeridian.tsx) and the panel of one of them.
 * An amount comes written, as "€1,234", and {n} counts what stands beside it.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  views: 'Counterparty views',
  view: select({ overview: 'Overview', key: 'People & orgs', shops: 'Shops' }),
  periodPick: 'Time period',
  period: select({ '30d': '30 days', '90d': '90 days', ytd: 'YTD', all: 'All time' }),
  search: 'Search counterparties',
  searchHint: 'Search counterparties...',
  clearSearch: 'Clear search',
  closeSearch: 'Close counterparty search',

  notLoaded: "Couldn't load counterparties. Try again.",
  retry: 'Retry',
  notSaved: "Couldn't save counterparty group.",
  nothing: 'No counterparty activity in this period',
  nothingYet:
    'Transactions with a beneficiary or payor field appear here, grouped into people, organizations, and shops.',
  showAllTime: 'Show all time',
  openTransactions: 'Open transactions',

  // Over the figures, with a link to the page by that name.
  lentOrBorrowed: 'Money lent or borrowed',
  whoOwesWhom: 'Who owes whom',

  // The four figures.
  summary: 'Counterparty summary',
  twoWayNet: 'Two-way net',
  activePeople: plural({ one: '{n} active person', other: '{n} active people' }),
  noTwoWay: 'No two-way entries',
  received: 'Received',
  fromPayors: plural({ one: 'From {n} payor', other: 'From {n} payors' }),
  paidOut: 'Paid out',
  acrossEntities: plural({ one: 'Across {n} entity', other: 'Across {n} entities' }),
  tracked: 'Tracked entities',
  key: '{n} key',
  shopsApart: plural({
    one: '{n} shop grouped separately',
    other: '{n} shops grouped separately',
  }),

  // The figure, and the mix of the groups under it.
  meridian: 'Flow meridian',
  topMerchants: 'Top merchant flow',
  topShopsIn: 'Top shops · {period}',
  topKeyIn: 'Top key entities · {period}',
  entity: 'Entity',
  net: 'Net',
  noFlow: 'No net cash flow in this period.',
  dotSize: 'Dot size: entries',
  moreInList: '+{n} more in list',
  hovered: plural({
    one: '{name} · In {received} · Out {paid} · {n} entry',
    other: '{name} · In {received} · Out {paid} · {n} entries',
  }),
  mix: 'Group mix',
  entities: plural({ one: '{n} entity', other: '{n} entities' }),

  group: select({
    people: 'People & two-way',
    orgs: 'Income & organizations',
    shops: 'Shops & merchants',
    hidden: 'Hidden',
  }),

  // The list.
  list: 'Counterparty directory',
  listTitle: select({
    overview: 'Key counterparties',
    key: 'People & organizations',
    shops: 'Shops & merchants',
  }),
  hideSmall: 'Hide small (< {amount})',
  hideSmallHidden: 'Hide small (< {amount}) · {n} hidden',
  sort: 'Sort counterparties',
  sortBy: select({
    net: 'Largest net',
    recent: 'Most recent',
    count: 'Most active',
    name: 'Name A-Z',
  }),
  noShops: 'No shops match the current filter.',
  noMatch: 'No counterparties match your search.',
  showAll: 'Show all in view',
  oneOffsHidden: plural({ one: '{n} one-off hidden', other: '{n} one-offs hidden' }),
  shopsFound: 'Shops & merchants (matching search)',
  /** What the shops took: "12 merchants · -€340 in 90 days". */
  shopsSpent: plural({
    one: '{n} merchant · -{amount} {within}',
    other: '{n} merchants · -{amount} {within}',
  }),
  within: select({
    '30d': 'in 30 days',
    '90d': 'in 90 days',
    ytd: 'in ytd',
    all: 'in all time',
  }),
  viewShops: 'View shops',
  hidden: plural({ one: '{n} hidden entity', other: '{n} hidden entities' }),
  hideList: 'Hide list',
  showHidden: 'Show hidden',
  hiddenOnes: 'Hidden counterparties',

  // A row of the list.
  twoWay: 'Two-way',
  /** The person put it in this group themselves. */
  moved: 'Moved',
  rowLine: plural({
    one: '{category} · {n} entry · Last {date}',
    other: '{category} · {n} entries · Last {date}',
  }),
  inAndOut: 'In {received} · Out {paid}',
  receivedIn: plural({ one: 'Received · {n} entry', other: 'Received · {n} entries' }),
  paidIn: plural({ one: 'Paid · {n} entry', other: 'Paid · {n} entries' }),
  noCategory: 'Uncategorized',

  // The panel of one of them.
  close: 'Close counterparty details',
  twoWayLast: 'Two-way · Last {date}',
  categoryLast: '{category} · Last {date}',
  netWithin: select({
    '30d': 'Net cash flow (30 days)',
    '90d': 'Net cash flow (90 days)',
    ytd: 'Net cash flow (ytd)',
    all: 'Net cash flow (all time)',
  }),
  entries: 'Entries',
  groupTitle: 'Counterparty group',
  resetToAuto: 'Reset to auto',
  assign: 'Assign counterparty group',
  assignTo: select({ people: 'People', orgs: 'Org', shops: 'Shop', hidden: 'Hide' }),
  /** Before the sentence that says where it would be of itself. */
  assigned: 'Manually assigned.',
  why: select({
    twoWay: 'Auto: two-way cash flow.',
    borrowed: 'Auto: borrowed or reimbursement entry.',
    personal: 'Auto: personal or debt category.',
    payor: 'Auto: income payor.',
    institution: 'Auto: recurring institution or bill.',
    retail: 'Auto: one-way retail spending.',
  }),
  recent: 'Recent transactions',
  openWhoOwesWhom: 'Open in Who owes whom',
  allEntries: 'All entries',
} as const

export type CounterpartiesMessages = typeof EN
export const COUNTERPARTIES = /* @__PURE__ */ defineCopy('i18n:counterparties', EN)
