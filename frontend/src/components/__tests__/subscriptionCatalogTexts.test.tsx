/** The words of the subscription catalog, in each state it can be brought to (SubscriptionCatalogModal.tsx). */
import { createSignal } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  type,
  words,
} from '../../__tests__/scenes'
import { toasts } from '../../core/toastStore'
import { CATALOG_ITEMS, SUBSCRIPTION_CATALOG } from '../../features/subscriptionCatalog'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const catalog = async () => {
  const { SubscriptionCatalogModal } = await import('../SubscriptionCatalogModal')
  // A message waits while a sheet is open (core/toastStore.ts), so this one shuts.
  const [open, setOpen] = createSignal(true)
  await draw(() => (
    <SubscriptionCatalogModal isOpen={open} onClose={() => setOpen(false)} categories={() => []} />
  ))
}
const SEARCH = '[data-test-id="catalog-form"] input'
const tick = (name: string) =>
  click(`[data-test-id="catalog-row"][data-name="${name}"] [data-test-id="catalog-tick"]`)

const SCENES: readonly Scene[] = [
  ['nothing ticked', {}, catalog],
  [
    'two ticked, one of them searched for',
    {},
    async () => {
      await catalog()
      await tick('Netflix')
      await tick('Figma')
      await type(SEARCH, 'Netflix')
    },
  ],
  [
    'nothing that matches',
    {},
    async () => {
      await catalog()
      await type(SEARCH, 'xyz')
    },
  ],
  [
    'one added',
    { 'POST /api/bills': { id: 1 } },
    async () => {
      await catalog()
      await tick('Netflix')
      await press('catalog-add')
    },
  ],
]

/** What the services call themselves and their plans, and the code of the currency. */
const THEIRS = [
  ...CATALOG_ITEMS.flatMap((item) => [
    ...(item.plans ?? []).map((plan) => plan.label),
    item.tier ?? '',
    item.name,
  ]),
  'EUR',
  'xyz',
]
  .filter(Boolean)
  .sort((a, b) => b.length - a.length)

vi.setConfig({ testTimeout: 20_000 })
setTheStage({ now: new Date('2026-12-25T09:00:00') })

describe('the subscription catalog, word for word', () => {
  it('its frame, with nothing ticked', async () => {
    await play(SCENES, 'nothing ticked')
    const names = CATALOG_ITEMS.flatMap((item) => [item.name, item.tier ?? ''])
    const listed = words().filter((word) => !names.includes(word) && !word.startsWith('€'))
    expect(listed.slice(0, 5)).toEqual([
      'Subscription catalog',
      'Subscription catalog',
      'Close',
      'Search the catalog',
      'Search services…',
    ])
    expect([...document.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual([
      'Streaming',
      'Music',
      'Cloud and storage',
      'Software and productivity',
      'AI',
      'Developer',
      'Privacy and security',
      'Gaming',
      'News and reading',
      'Health and fitness',
      'Utilities',
    ])
    expect(SUBSCRIPTION_CATALOG).toHaveLength(11)
    expect(listed.slice(-2)).toEqual(['Nothing selected', 'Add'])
  })

  it('a service that is ticked', async () => {
    await play(SCENES, 'two ticked, one of them searched for')
    expect(words(byId('catalog-row'))).toEqual([
      'Netflix',
      'Netflix price',
      'EUR',
      'Netflix plan',
      ...['With ads, €5.99', 'With ads'],
      ...['Standard, €13.99', 'Standard'],
      ...['Premium, €19.99', 'Premium'],
    ])
    expect(one('button[aria-label="Clear search"]')).not.toBeNull()
    expect(words(byId('catalog-total'))).toEqual(['€28.99 a month', '2 selected'])
    expect(byId('catalog-add').textContent).toBe('Add 2')
  })

  it('nothing that matches', async () => {
    await play(SCENES, 'nothing that matches')
    expect(words()).toContain('No services match “xyz”. You can still add it from the form.')
  })

  it('one added', async () => {
    await play(SCENES, 'one added')
    expect(toasts().map(({ message }) => message)).toEqual(['1 subscription added'])
  })
})

/** A service's mark can be a letter or two of its name, which is no word. */
const withoutMarks = SCENES.map(([name, answers, act]): Scene => [
  name,
  answers,
  async () => {
    await act()
    for (const mark of document.querySelectorAll(
      '[data-test-id="catalog-row"] label > [aria-hidden]'
    ))
      mark.remove()
  },
])

noPlainWordIsLeft(withoutMarks, THEIRS)
