/** The subscription catalog: services to tick, their plans, and adding them (SubscriptionCatalogModal.tsx). */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  title: 'Subscription catalog',
  search: 'Search services…',
  searchLabel: 'Search the catalog',
  clearSearch: 'Clear search',
  /** Over each part of the list, by the name it has in features/subscriptionCatalog.ts. */
  group: select({
    streaming: 'Streaming',
    music: 'Music',
    storage: 'Cloud and storage',
    software: 'Software and productivity',
    ai: 'AI',
    developer: 'Developer',
    security: 'Privacy and security',
    gaming: 'Gaming',
    reading: 'News and reading',
    health: 'Health and fitness',
    utilities: 'Utilities',
  }),
  noMatch: 'No services match “{search}”. You can still add it from the form.',

  // A service that is ticked.
  price: '{name} price',
  plans: '{name} plan',
  /** A plan as a screen reader says it, and what a pointer brings up. */
  planPrice: '{plan}, {price}',

  // The foot.
  noneSelected: 'Nothing selected',
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  aMonth: '{amount} a month',
  add: 'Add',
  addSome: 'Add {n}',
  adding: 'Adding…',

  // What an add answers.
  added: plural({ one: '{n} subscription added', other: '{n} subscriptions added' }),
  addFailed: "Couldn't add the subscriptions. Try again.",
} as const

export type CatalogMessages = typeof EN
export const CATALOG = /* @__PURE__ */ defineCopy('i18n:subscription-catalog', EN)
