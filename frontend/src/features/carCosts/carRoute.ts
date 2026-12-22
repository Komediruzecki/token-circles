/**
 * Car Costs' addresses: `#carCosts` for what the car costs, `#carCosts/what-if` and
 * `#carCosts/afford` for the other two tabs, which reload, back and forward keep.
 */
import { hashRouteName } from '../../core/hashRoute'

export const CAR_TABS = ['costs', 'what-if', 'afford'] as const
export type CarTab = (typeof CAR_TABS)[number]

export const TAB_NAMES: Record<CarTab, string> = {
  costs: 'Costs',
  'what-if': 'What if',
  afford: 'Afford',
}

/** The tab an address opens; null when it is another page's. */
export function carTabOf(hash: string): CarTab | null {
  const [page, tab] = hashRouteName(hash).split('/')
  if (page !== 'carCosts') return null
  return CAR_TABS.find((name) => name === tab) ?? 'costs'
}

/** The address of a tab, with the query the address has now. */
export function carHash(tab: CarTab, now = ''): string {
  const query = now.includes('?') ? now.slice(now.indexOf('?')) : ''
  return (tab === 'costs' ? '#carCosts' : `#carCosts/${tab}`) + query
}
