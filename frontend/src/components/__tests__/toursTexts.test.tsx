/** The words of Tours: the path, the money basics and the pictures in them (TourSelectionModal.tsx, tours/). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CIRCLE_NAMES } from '../../../../shared/guidance/circles'
import {
  click,
  draw,
  keep,
  lines,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  words,
} from '../../__tests__/scenes'
import {
  setShowTourSelection,
  setTourModalRequest,
  SPOTLIGHT_TOURS,
} from '../../core/spotlightStore'
import type { Scene } from '../../__tests__/scenes'

const open = async (...done: string[]) => {
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem(
    'finance_spotlight_tours',
    JSON.stringify(Object.fromEntries(done.map((id) => [id, true])))
  )
  setShowTourSelection(true)
  const { default: TourSelectionModal } = await import('../TourSelectionModal')
  await draw(() => <TourSelectionModal />)
}
const phone = () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('719px'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

const SCENES: readonly Scene[] = [
  [
    'two done, the third chosen, with the menu open',
    {},
    async () => {
      await open('dashboard', 'accounts')
      await press('tours-more')
    },
  ],
  [
    'the question before starting over',
    {},
    async () => {
      await open('dashboard')
      await press('tours-more')
      await press('tour-reset-all')
    },
  ],
  [
    'every tour, chosen one after the other, all done',
    {},
    async () => {
      await open(...SPOTLIGHT_TOURS.map((tour) => tour.id))
      for (const { id } of SPOTLIGHT_TOURS) {
        await click(`input[value="${id}"]`)
        keep('[data-test-id="tour-preview-bar"]')()
      }
    },
  ],
  [
    'the money basics',
    {},
    async () => {
      await open()
      await press('tour-tab-basics')
    },
  ],
  [
    'the money basics on a phone',
    {},
    async () => {
      phone()
      await open()
      await press('tour-tab-basics')
    },
  ],
  [
    'how the seven circles work',
    {},
    async () => {
      await open()
      await press('tour-tab-basics')
      await press('money-guide-read-seven-circles')
    },
  ],
]

vi.setConfig({ testTimeout: 20_000 })
setTheStage({ now: new Date('2026-12-25T09:00:00') })
afterEach(() => {
  setTourModalRequest(null)
  setShowTourSelection(false)
})

describe('Tours, word for word', () => {
  it('the path, its foot and its menu', async () => {
    await play(SCENES, 'two done, the third chosen, with the menu open')
    expect(words()).toEqual([
      'Tours',
      'Tours and visual guides',
      'App tours',
      'Money basics',
      '2 of 16 done',
      'More actions',
      'Close',
      'App tours',
      'Start here',
      ...['Dashboard', 'Done', 'Accounts', 'Done', 'Transactions', 'Next up'],
      ...['Import Data', '2 steps'],
      'Daily control',
      ...['Categories', '3 steps', 'Budgets', '4 steps', 'Bills', '3 steps'],
      ...['Counterparties', '2 steps'],
      'Build and grow',
      ...['Savings Goals', '3 steps', 'Loans', '4 steps', 'Portfolio', '3 steps'],
      ...['Analytics', '4 steps'],
      'Mastery',
      ...['Progress', '4 steps', 'Retirement', '4 steps', 'Calculators', '6 steps'],
      ...['Settings', '5 steps'],
      'App master',
      'Transactions',
      '4 steps',
      'Search, filter, categorize, and edit your daily entries.',
      'Guide: Zero-based budgets',
      'Take the full tour',
      'Start tour',
      'More actions',
      'Run setup again',
      'Reset all tours',
    ])
  })

  it('the question before starting over', async () => {
    await play(SCENES, 'the question before starting over')
    expect(lines('[role="alertdialog"]')).toEqual([
      'Reset all tours?All tours count as new again in this browser.CancelReset all tours',
    ])
  })

  it('the money basics', async () => {
    await play(SCENES, 'the money basics')
    expect(lines('article h3')).toEqual([
      'Net worth explained',
      'Zero-based budgets',
      'Emergency fund cushion',
      'Loans and amortization',
      'Investment types',
      'The seven circles',
    ])
    expect(lines('article button')).toEqual([
      'Open Accounts',
      'Open Budgets',
      'Open calculator',
      'Open Loans',
      'Open Portfolio',
      'Read guide',
      'Open Progress',
    ])
  })

  it('how the seven circles work', async () => {
    await play(SCENES, 'how the seven circles work')
    expect(lines('[data-test-id="money-guide-detail-seven-circles"] > *:not(ol, div)')).toEqual([
      'Back to Money basics',
      'How the seven circles work',
      'The seven circles are milestones worked out privately on your device from your own accounts, entries, loans, and bills. Each circle builds on the one before it so Your next step matches where you stand right now.',
      'The seven circles in order',
      'Key ideas behind the checks',
    ])
    expect(lines('[data-test-id="money-guide-detail-seven-circles"] li')).toHaveLength(7)
  })
})

// The tours' names are in core/spotlightStore.ts, and the circles' in shared/guidance/circles.ts.
noPlainWordIsLeft(SCENES, [
  ...SPOTLIGHT_TOURS.map((tour) => tour.label),
  ...Object.values(CIRCLE_NAMES),
])
