/**
 * Update value: each sentence in English, and no plain word left in the test language. What a press
 * does is held by propertyValue.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  agree,
  byId,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  type,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setProfiles } from '../../core/appStore'
import { confirmRequests } from '../../core/confirmStore'
import { toasts } from '../../core/toastStore'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const HOUSEHOLD = { id: 1, name: 'Household', is_owner: true }
const VALUES = 'GET /api/accounts/10/anchors'
const ADD = 'POST /api/accounts/10/anchors'
const DELETE = 'DELETE /api/accounts/10/anchors/3'

const value = (id: number, as_of_date: string, balance: number, source = 'you') => ({
  id,
  account_id: 10,
  as_of_date,
  balance,
  source,
  currency: 'EUR',
})
const report = (anchors: object[]) => ({ account_id: 10, balance: 215000, anchors })
const NONE = report([])
const THREE = report([
  value(1, '2025-06-30', 200000, 'migrated'),
  value(2, '2026-03-01', 220000),
  value(3, '2026-06-01', 215000),
])

const scene = (
  name: string,
  values: Answer,
  acts: readonly (() => Promise<unknown>)[] = [],
  says: Record<string, Answer> = {}
): Scene => [
  name,
  { [VALUES]: values, ...says },
  async () => {
    setProfiles([HOUSEHOLD] as never)
    setCurrentProfile(HOUSEHOLD as never)
    const { PropertyValueDialog } = await import('../PropertyValue')
    await draw(() => (
      <PropertyValueDialog account={{ id: 10, name: 'Sample Flat' }} onClose={() => {}} />
    ))
    for (const act of acts) await act()
  },
]
const add = () => press('property-value-add')
const save = () => press('property-value-save')
const worth = (text: string) => () => type('[data-test-id="property-value-worth"]', text)
const on = (day: string) => () => type('[data-test-id="property-value-day"]', day)
const more = () => press('property-value-more')
const remove = () => press('property-value-delete')

const SCENES: readonly Scene[] = [
  scene('loading', 'waits'),
  scene('not read', 'breaks'),
  scene('no values', NONE),
  scene('three values', THREE),
  scene('its three dots', THREE, [more]),
  scene('a new value', NONE, [add]),
  scene('a new value, nothing in it', NONE, [add, on(''), save]),
  scene('a new value, a day ahead', NONE, [add, worth('5'), on('2026-12-26'), save]),
  scene('a new value, sent', NONE, [add, worth('5'), save], { [ADD]: 'waits' }),
  scene('saved', NONE, [add, worth('5'), save]),
  scene('not saved', NONE, [add, worth('5'), save], { [ADD]: 'breaks' }),
  scene('deleting', THREE, [more, remove]),
  scene('deleted', THREE, [more, remove, agree]),
  scene('not deleted', THREE, [more, remove, agree], { [DELETE]: 'breaks' }),
]

setTheStage({ now: new Date('2026-12-25T09:00:00') })
afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
})

const HEAD = ['Update value', 'Sample Flat', 'Close']
const NOW = ['Worth now', '€215,000.00']

describe('Update value, word for word', () => {
  it.each([
    ['loading', 'Loading the values…'],
    ['not read', "Couldn't load its values."],
  ])('%s', async (name, says) => {
    await play(SCENES, name)
    expect(words(byId('property-value'))).toEqual([...HEAD, says])
  })

  it('no values', async () => {
    await play(SCENES, 'no values')
    expect(words(byId('property-value'))).toEqual([...HEAD, ...NOW, 'Update value'])
  })

  it('three values', async () => {
    await play(SCENES, 'three values')
    expect(words(byId('property-value'))).toEqual([
      ...HEAD,
      ...NOW,
      'Values',
      ...['1 Jun 2026', '€215,000.00', '-€5,000.00', 'More actions for 1 Jun 2026'],
      ...['1 Mar 2026', '€220,000.00', '+€20,000.00', 'More actions for 1 Mar 2026'],
      ...['30 Jun 2025', '€200,000.00'],
      'Update value',
    ])
  })

  it('its three dots', async () => {
    await play(SCENES, 'its three dots')
    expect(words(byId('property-value-more-list'))).toEqual(['Edit', 'Delete'])
  })

  it.each([
    ['a new value', {}, 'Save'],
    [
      'a new value, nothing in it',
      { worth: "Enter what it's worth, like 230000.", day: 'Enter the day of this value.' },
      'Save',
    ],
    ['a new value, a day ahead', { day: 'Choose today or an earlier day.' }, 'Save'],
    ['a new value, sent', {}, 'Saving…'],
    ['not saved', { notice: "Couldn't save the value." }, 'Save'],
  ] as [string, { notice?: string; worth?: string; day?: string }, string][])(
    '%s',
    async (name, { notice, worth: ofWorth, day: ofDay }, button) => {
      await play(SCENES, name)
      const said = (text?: string) => (text === undefined ? [] : [text])
      expect(words(byId('property-value-form'))).toEqual([
        ...said(notice),
        ...['Worth', '€', '230000', ...said(ofWorth)],
        ...['On', ...said(ofDay)],
      ])
      expect(words(one('[data-test-id="property-value"] > :last-child'))).toEqual([
        'Cancel',
        button,
      ])
    }
  )

  it('deleting', async () => {
    await play(SCENES, 'deleting')
    expect(confirmRequests()).toMatchObject([
      { title: 'Delete its worth on 1 Jun 2026?', confirmText: 'Delete', danger: true },
    ])
    expect(words(one('[role="alertdialog"]'))).toEqual([
      'Delete its worth on 1 Jun 2026?',
      ...['Cancel', 'Delete'],
    ])
  })

  it.each([
    ['saved', 'success', 'Saved its worth on 25 Dec 2026.'],
    ['deleted', 'success', 'Deleted its worth on 1 Jun 2026.'],
    ['not deleted', 'error', "Couldn't delete the value."],
  ])('%s', async (name, kind, message) => {
    await play(SCENES, name)
    expect(toasts()).toMatchObject([{ type: kind, message }])
  })
})

noPlainWordIsLeft(SCENES, ['Sample Flat', 'Household', 'EUR'])
