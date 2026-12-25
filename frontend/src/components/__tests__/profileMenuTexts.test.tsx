/**
 * The profiles menu on the rail and in the phone's panel, and the buttons at the top right of every
 * page: each word in English, and no plain word left in the test language.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { draw, noPlainWordIsLeft, play, setTheStage, words } from '../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import {
  resetGlobalUtilityStoreForTests,
  setGlobalUnreadActivity,
  setGlobalUtilityHostMounted,
  toggleGlobalUtilityPanel,
} from '../../core/globalUtilityStore'
import { resetRailStateForTests } from '../OrbitRail/railState'
import type { Scene } from '../../__tests__/scenes'
import type { GlobalUtilityPanelKind } from '../../core/globalUtilityStore'
import type { RailHouseholdProps } from '../OrbitRail/RailHousehold'

vi.mock('../../features/dashboardRedesign/activityStore', () => ({
  getUnreadActivityCount: () => 0,
  refreshActivityFeeds: () => Promise.resolve(),
  resetActivityStore: () => {},
}))
// What the panels hold, which has not moved.
vi.mock('../../features/dashboardRedesign/SearchPanel', () => ({ default: () => null }))
vi.mock('../../features/dashboardRedesign/ActivityPanel', () => ({ default: () => null }))

const OWN = { id: 1, name: 'Flat', is_owner: true } as const
const TOTALS = { id: 2, name: 'Studio', is_owner: false, visibility: 'household_summary' } as const
const VIEW = { id: 3, name: 'Cabin', is_owner: false, visibility: 'household_view' } as const
const BLANK = { id: 4, name: ' ', is_owner: true } as const
const EXAMPLE = { id: 5, name: 'Example Mid Income', is_owner: true } as const
type Profiles = readonly (
  typeof OWN | typeof TOTALS | typeof VIEW | typeof BLANK | typeof EXAMPLE
)[]

const household = (
  profiles: Profiles,
  selected: readonly number[],
  signedIn: boolean
): RailHouseholdProps & { onApplySelection: () => void } => ({
  open: () => true,
  onToggle: () => {},
  onDismiss: () => {},
  profiles: () => profiles,
  selectedIds: () => selected,
  currentId: () => selected.at(0),
  signedIn: () => signedIn,
  onToggleProfile: () => {},
  onSelectProfile: () => {},
  onApplySelection: () => {},
  onCreateProfile: () => {},
  onLogin: () => {},
  onManageAccount: () => {},
  onLogout: () => {},
  chipRef: () => {},
})

type Menu = readonly [profiles: Profiles, selected: readonly number[], signedIn: boolean]
const MENUS: Readonly<Record<string, Menu>> = {
  'signed in, each kind of profile': [[OWN, TOTALS, VIEW, BLANK], [1, 2, 3], true],
  'signed in, two in view': [[OWN, TOTALS], [1, 2], true],
  'signed in, none in view': [[OWN], [], true],
  'signed in, no profile': [[], [], true],
  'not signed in, a profile of their own': [[BLANK], [4], false],
  'not signed in, the example': [[EXAMPLE], [5], false],
  'not signed in, no profile': [[], [], false],
}
const onTheRail: readonly Scene[] = Object.entries(MENUS).map(([name, menu]) => [
  `the rail, ${name}`,
  {},
  async () => {
    const { RailHousehold } = await import('../OrbitRail/RailHousehold')
    await draw(() => <RailHousehold {...household(...menu)} />)
  },
])
const onAPhone: readonly Scene[] = Object.entries(MENUS).map(([name, menu]) => [
  `a phone, ${name}`,
  {},
  async () => {
    const { default: ProfilePanel } = await import('../GlobalUtility/ProfilePanel')
    await draw(() => <ProfilePanel household={household(...menu)} onClose={() => {}} />)
  },
])

const buttons = (
  name: string,
  variant: 'strip' | 'header',
  unread: number,
  open: boolean
): Scene => [
  name,
  {},
  async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: variant === 'strip' && query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    resetRailStateForTests()
    setPage('budgets')
    setCurrentProfile(open ? (OWN as never) : null)
    setGlobalUnreadActivity(unread)
    const { GlobalHeaderActions } = await import('../GlobalUtility/GlobalHeaderActions')
    await draw(() => <GlobalHeaderActions variant={variant} page="budgets" />)
  },
]
const BUTTONS: readonly Scene[] = [
  buttons('the buttons of a page', 'header', 0, true),
  buttons('the buttons on a phone, one unread', 'strip', 1, true),
  buttons('the buttons on a phone, several unread and no profile', 'strip', 3, false),
]
const panel = (kind: GlobalUtilityPanelKind): Scene => [
  `the panel: ${kind}`,
  {},
  async () => {
    setGlobalUtilityHostMounted(true)
    const { GlobalUtilityHost } = await import('../GlobalUtility/GlobalUtilityHost')
    toggleGlobalUtilityPanel(kind, null)
    await draw(() => <GlobalUtilityHost household={household([OWN], [1], true)} />)
  },
]
const PANELS = (['search', 'activity', 'profile'] as const).map(panel)

const SCENES: readonly Scene[] = [...onTheRail, ...onAPhone, ...BUTTONS, ...PANELS]
const titles = () =>
  [...document.body.querySelectorAll('[title]')].map((one) => one.getAttribute('title'))

setTheStage({ now: new Date('2026-12-25T09:00:00') })
beforeEach(() => {
  resetGlobalUtilityStoreForTests()
  setProfiles([])
})
afterEach(() => {
  resetGlobalUtilityStoreForTests()
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  resetRailStateForTests()
})

describe('the profiles menu, word for word', () => {
  const tips = [
    'Set as primary profile',
    'Set as primary profile',
    'Its owner shares totals and charts only',
    'Set as primary profile',
    'Its owner shares every record to see, none to change',
    'Set as primary profile',
  ]
  const rows = [
    'Include Flat',
    'Flat',
    'primary',
    'Include Studio',
    'Studio',
    'totals only',
    'Include Cabin',
    'Cabin',
    'view only',
    'Include Unnamed profile',
    'Unnamed profile',
  ]

  it('on the rail, with each kind of profile', async () => {
    await play(SCENES, 'the rail, signed in, each kind of profile')
    expect(words()).toEqual([
      'Flat and 2 more profiles',
      'Fl',
      'Flat',
      '+ 2',
      'Profiles',
      'Profiles',
      '3 of 4 selected',
      ...rows,
      'Create profile',
      'Manage account',
      'Logout',
    ])
    expect(titles()).toEqual([...tips, 'Logout'])
  })

  it('on a phone, with each kind of profile', async () => {
    await play(SCENES, 'a phone, signed in, each kind of profile')
    expect(words()).toEqual([
      '3 of 4 selected',
      ...rows,
      'Create profile',
      'Manage account',
      'Logout',
    ])
    expect(titles()).toEqual(tips)
  })

  it.each([
    ['signed in, two in view', 'Flat and 1 more profile'],
    ['signed in, none in view', 'No profile selected'],
    ['not signed in, a profile of their own', 'Unnamed profile'],
  ])('what the chip on the rail is called: %s', async (menu, name) => {
    await play(SCENES, `the rail, ${menu}`)
    expect(words()[0]).toBe(name)
  })

  it('and what the chip shows, with none in view', async () => {
    await play(SCENES, 'the rail, signed in, none in view')
    const [chip] = document.querySelectorAll('[aria-label="No profile selected"]')
    expect(chip.textContent).toContain('No profile selected')
  })

  it.each([
    ['the rail, signed in, no profile', 'Manage account'],
    ['the rail, not signed in, no profile', 'Login'],
  ])('with no profile, one button: %s', async (scene, name) => {
    await play(SCENES, scene)
    expect(new Set(words())).toEqual(new Set([name]))
  })

  it.each([
    ['a phone, signed in, no profile', ['No profiles', 'Manage account']],
    ['a phone, not signed in, no profile', ['No profiles', 'Sign in']],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    expect(words()).toEqual(all)
  })

  it.each([
    ['a profile of their own', 'This browser only'],
    ['the example', 'Example data'],
  ])('not signed in, whose data it is: %s', async (whose, status) => {
    await play(SCENES, `the rail, not signed in, ${whose}`)
    expect(words().slice(-3)).toEqual(['Create profile', status, 'Sign in'])
    document.body.firstElementChild!.replaceChildren()
    await play(SCENES, `a phone, not signed in, ${whose}`)
    expect(words().slice(-3)).toEqual(['Create profile', status, 'Sign in'])
  })
})

describe('the buttons at the top right, word for word', () => {
  it.each([
    [
      'the buttons of a page',
      ['Tour this page', 'Search', 'Activity'],
      ['Tour this page: Budgets', 'Search (/)', 'Activity'],
    ],
    [
      'the buttons on a phone, one unread',
      ['Tour this page', 'Search', 'Activity (1 unread)', 'Profile: Flat', 'F'],
      ['Tour this page: Budgets', 'Search (/)', 'Activity', 'Flat'],
    ],
    [
      'the buttons on a phone, several unread and no profile',
      ['Tour this page', 'Search', 'Activity (3 unread)', 'Profiles'],
      ['Tour this page: Budgets', 'Search (/)', 'Activity', 'Profiles'],
    ],
  ])('%s', async (scene, all, tips) => {
    await play(SCENES, scene)
    expect(words()).toEqual(all)
    expect(titles()).toEqual(tips)
  })

  it.each([
    ['search', 'Search'],
    ['activity', 'Activity'],
    ['profile', 'Profiles'],
  ])('the panel: %s', async (kind, title) => {
    await play(SCENES, `the panel: ${kind}`)
    const frame = document.querySelector('[role="dialog"]')!
    expect(frame.getAttribute('aria-label')).toBe(title)
    expect(frame.querySelector('h2')!.textContent).toBe(title)
    expect(frame.querySelector('button')!.getAttribute('aria-label')).toBe(`Close ${title}`)
  })
})

// Profiles' names and their initials, and the page tour's name, which has not moved.
noPlainWordIsLeft(SCENES, [
  'Flat',
  'Studio',
  'Cabin',
  'Example Mid Income',
  'Fl',
  'F',
  'EM',
  'Budgets',
])
