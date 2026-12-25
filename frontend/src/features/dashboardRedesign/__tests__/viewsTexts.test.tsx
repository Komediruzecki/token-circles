/** The words of Views and of the filter by a tag beside it (HeaderPanel.tsx, DashboardTagFilter.tsx). */
import { createSignal } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
  draw,
  lines,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  words,
} from '../../../__tests__/scenes'
import { ALL_WIDGET_IDS, DEFAULT_VISIBLE, widgetsAtDefaults } from '../../../core/dashboardWidgets'
import type { Scene } from '../../../__tests__/scenes'
import type * as Models from '../../../types/models'

vi.mock('../SearchPanel', () => ({ default: () => null }))
vi.mock('../ActivityPanel', () => ({ default: () => null }))

const TAGS = [{ id: 3, name: 'Household' }] as Models.Tag[]

const views = async () => {
  const { default: HeaderPanel } = await import('../HeaderPanel')
  const [visible, setVisible] = createSignal([...DEFAULT_VISIBLE])
  await draw(() => (
    <HeaderPanel
      kind="views"
      focus="overview"
      onSelectFocus={() => {}}
      onClose={() => {}}
      onRefresh={() => {}}
      visibleWidgets={visible()}
      atDefaults={widgetsAtDefaults(visible(), [])}
      onToggleWidget={(id) =>
        setVisible((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))
      }
      onResetWidgets={() => setVisible([...DEFAULT_VISIBLE])}
    />
  ))
}

const SCENES: readonly Scene[] = [
  [
    'a card switched, with the menu open',
    {},
    async () => {
      await views()
      await press('dashboard-views-row-badges')
      await press('dashboard-views-more')
    },
  ],
  [
    'put back',
    {},
    async () => {
      await views()
      await press('dashboard-views-row-badges')
      await press('dashboard-views-reset')
    },
  ],
  [
    'the filter by a tag',
    {},
    async () => {
      const { default: DashboardTagFilter } = await import('../DashboardTagFilter')
      await draw(() => (
        <DashboardTagFilter tags={TAGS} selectedTagId={null} onSelectTag={() => {}} />
      ))
    },
  ],
]

vi.setConfig({ testTimeout: 20_000 })
setTheStage({ now: new Date('2026-12-25T09:00:00') })

describe('Views, word for word', () => {
  it('its frame and its cards', async () => {
    await play(SCENES, 'a card switched, with the menu open')
    expect(words()).toEqual([
      'Views',
      'Views',
      '12 of 16 on',
      'More actions',
      'Close Views',
      ...[
        'Your next step',
        'Badges',
        'Summary',
        'Savings rate',
        'Cash flow',
        'Spending heatmap',
        'Budget radar',
        'Trends',
        'Portfolio',
        'Transactions',
        'Spending by category',
        'Recent transactions',
        'Upcoming bills',
        'Budget alerts',
        'Recurring insights',
        'Income vs expenses',
      ],
      'Reset to defaults',
      'More actions',
      'Refresh data',
    ])
    expect(lines('label')).toHaveLength(ALL_WIDGET_IDS.length)
  })

  it('put back', async () => {
    await play(SCENES, 'put back')
    expect(words().slice(-2)).toEqual(['Income vs expenses', 'Back to defaults.'])
  })

  it('the filter by a tag', async () => {
    await play(SCENES, 'the filter by a tag')
    expect(words()).toEqual(['Filter Dashboard by tag', 'All tags', 'Household'])
  })
})

noPlainWordIsLeft(SCENES, ['Household'])
