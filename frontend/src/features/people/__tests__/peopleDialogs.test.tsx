/**
 * The dialogs of Who owes whom on a line: a person, giving them loan rows, merging two, and forgiving what
 * one owes. What each of them says is held by peopleTexts.test.tsx. Invented people and amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Refusal, sentTo, serverSays } from '../../../__tests__/fakeServer'
import { byId, click, draw, press, setTheStage, settle, type } from '../../../__tests__/scenes'
import { answerTo, asked, give, saidOf } from '../../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { toasts } from '../../../core/toastStore'
import type { Answer } from '../../../__tests__/fakeServer'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const FLAT = { id: 1, name: 'Flat', is_owner: true }
const STUDIO = { id: 2, name: 'Studio', is_owner: true }
const person = (id: number, name: string, extra: object = {}) => ({
  id,
  profile_id: 1,
  name,
  note: '',
  linked_profile_id: null,
  linked_profile_name: null,
  balances: [{ currency: 'EUR', open: 50, open_local: 50 }],
  is_open: true,
  last_date: '2026-12-03',
  row_count: 1,
  flag_count: 0,
  created_at: '2026-05-01',
  updated_at: '2026-05-03',
  ...extra,
})
const PIA = person(1, 'Pia', { note: 'From work' })
const BEN = person(2, 'Ben')
const UNA = person(3, 'Una')
const LOANS = {
  id: 20,
  profile_id: 1,
  name: 'Borrowed',
  type: 'expense',
  color: '#333333',
  icon: null,
  holds_loans: true,
}
const CHECKING = {
  id: 10,
  profile_id: 1,
  name: 'Checking',
  type: 'giro',
  balance: 9,
  currency: 'EUR',
}
const loan = (id: number) => ({
  id,
  date: '2026-12-01',
  description: 'Tickets',
  type: 'expense',
  amount: 50,
  currency: 'EUR',
  loan_role: null,
  category_name: 'Borrowed',
  account_name: 'Checking',
  source: 'loan',
  open_before: 0,
  open_after: 50,
  flag: null,
})
const UNNAMED = { count: 2, balances: [], last_date: '2026-12-04' }
const NONE = { count: 0, balances: [], last_date: null }

async function onThePage(people: object[], says: Record<string, Answer> = {}) {
  serverSays({
    'GET /api/people': { people, household_members: [], unnamed: UNNAMED },
    ...Object.fromEntries(
      [PIA, BEN, UNA].map((one) => [
        `GET /api/people/${String(one.id)}/rows`,
        { person: one, rows: [], balances: one.balances },
      ])
    ),
    'GET /api/people/unnamed/rows': { rows: [loan(201), loan(202)], ...UNNAMED },
    'GET /api/accounts': [CHECKING],
    'GET /api/categories': [LOANS],
    ...says,
  })
  setProfiles([FLAT, STUDIO] as never)
  setCurrentProfile(FLAT as never)
  setPage('people')
  const { default: PeoplePage } = await import('../PeoplePage')
  await draw(() => <PeoplePage />)
}

const fromMenu = async (item: string) => {
  await click('[data-person-toggle="1"]')
  await press('person-panel-menu')
  await press(item)
}
const answer = async (dialog: string, question: string, value: string) => {
  give(asked(byId(dialog), question), value)
  await settle()
}

setTheStage({ now: new Date('2026-12-25T09:00:00') })
beforeEach(() => {
  vi.stubGlobal('scrollBy', () => {})
})
afterEach(() => {
  setProfiles([])
  setCurrentProfile(null)
  window.location.hash = ''
})

describe('loan rows that name nobody', () => {
  const ASSIGN = 'POST /api/transactions/mark-loan'
  const ANSWERS = { [ASSIGN]: { updated: 1, person_id: 2, person_name: 'Ben' } }
  const assign = async () => {
    await click('[data-person-toggle="unnamed"]')
    await press('unnamed-assign-btn')
  }

  it('go to nobody until somebody is chosen', async () => {
    await onThePage([PIA, BEN], ANSWERS)
    await assign()
    expect(answerTo(byId('name-person-modal'), 'Person')).toBe('')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([])

    await answer('name-person-modal', 'Person', '2')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([{ ids: [201], person_id: 2 }])
    expect(byId('name-person-modal')).toBeNull()
  })

  it('go to somebody new by the name typed, who is not made before', async () => {
    await onThePage([PIA, BEN], ANSWERS)
    await assign()
    await press('name-person-new')
    await type('[data-test-id="name-person-new-name"]', ' Kai ')
    await press('name-person-new-save')
    expect(sentTo('POST /api/people')).toEqual([])
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([{ ids: [201], person_name: 'Kai' }])
  })

  it('go to the one on the list whose name was typed as a new one', async () => {
    await onThePage([PIA, BEN], ANSWERS)
    await assign()
    await press('name-person-new')
    await type('[data-test-id="name-person-new-name"]', 'ben')
    await press('name-person-new-save')
    expect(answerTo(byId('name-person-modal'), 'Person')).toBe('2')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([{ ids: [201], person_id: 2 }])
  })

  it('go to somebody new who was typed but not added, not to whoever was chosen before', async () => {
    await onThePage([PIA, BEN], ANSWERS)
    await assign()
    await answer('name-person-modal', 'Person', '2')
    await press('name-person-new')
    await type('[data-test-id="name-person-new-name"]', 'Kai')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([{ ids: [201], person_name: 'Kai' }])
  })

  it('go to the first person there is by the name alone, without the spaces round it', async () => {
    await onThePage([], ANSWERS)
    await assign()
    await press('name-person-submit')
    expect(saidOf(byId('name-person-new-input')!)).not.toBe('')
    expect(sentTo(ASSIGN)).toEqual([])
    await type('[data-test-id="name-person-new-input"]', ' Kai ')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([{ ids: [201], person_name: 'Kai' }])
  })

  it('lose their tick once they are assigned, and the others keep theirs', async () => {
    await onThePage([PIA, BEN], {
      ...ANSWERS,
      'GET /api/people/unnamed/rows': { rows: [loan(201), loan(202), loan(203)], ...UNNAMED },
    })
    await click('[data-person-toggle="unnamed"]')
    const inRow = (n: number, what: string) =>
      `[data-test-id="unnamed-rows"] > :nth-child(${String(n)}) [data-test-id="${what}"]`
    const bar = () => byId('unnamed-bulk-bar')?.textContent
    await click(inRow(1, 'unnamed-row-check'))
    await click(inRow(2, 'unnamed-row-check'))
    expect(bar()).toContain('2 selected')

    await click(inRow(3, 'unnamed-assign-btn'))
    await answer('name-person-modal', 'Person', '2')
    await press('name-person-submit')
    expect(bar()).toContain('2 selected')

    await press('unnamed-bulk-assign-btn')
    await answer('name-person-modal', 'Person', '2')
    await press('name-person-submit')
    expect(sentTo(ASSIGN)).toEqual([
      { ids: [203], person_id: 2 },
      { ids: [201, 202], person_id: 2 },
    ])
    expect(bar()).toContain('Select all')
  })
})

describe('two who are one', () => {
  const MERGE = 'POST /api/people/1/merge'

  it('asks who is kept, and removes nobody before', async () => {
    await onThePage([PIA, BEN, UNA], { [MERGE]: { ok: true } })
    await fromMenu('person-merge-item')
    expect(answerTo(byId('merge-person-modal'), 'Keep this person')).toBe('')
    await press('merge-confirm-btn')
    expect(sentTo(MERGE)).toEqual([])

    await answer('merge-person-modal', 'Keep this person', '3')
    await press('merge-confirm-btn')
    expect(sentTo(MERGE)).toEqual([{ into_person_id: 3 }])
    expect(byId('merge-person-modal')).toBeNull()
  })

  it('has the answer when there is only one it can be', async () => {
    await onThePage([PIA, BEN], { [MERGE]: { ok: true } })
    await fromMenu('person-merge-item')
    expect(answerTo(byId('merge-person-modal'), 'Keep this person')).toBe('2')
    await press('merge-confirm-btn')
    expect(sentTo(MERGE)).toEqual([{ into_person_id: 2 }])
  })

  it('stay two when the server refuses, and the row that was open is open again', async () => {
    await onThePage([PIA, BEN], { [MERGE]: new Refusal(500, {}) })
    await fromMenu('person-merge-item')
    await press('merge-confirm-btn')
    expect(byId('merge-person-modal')).not.toBeNull()
    expect(document.querySelector('[data-person-toggle="1"]')?.getAttribute('aria-expanded')).toBe(
      'true'
    )
  })
})

describe('money that is recorded', () => {
  it('says whose it is in the name of its dialog', async () => {
    await onThePage([PIA, BEN])
    await click('[data-person-toggle="1"]')
    await press('record-money-btn')
    const names = byId('record-loan-modal')!.getAttribute('aria-labelledby')!.split(' ')
    expect(names.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'Record money',
      'Pia',
    ])
  })
})

describe('a person who is added', () => {
  const ADD = 'POST /api/people'

  it('starts as the profile of the household whose row asked for it', async () => {
    const member = { profile_id: 2, name: 'Studio', balances: [], last_date: null, row_count: 1 }
    await onThePage([PIA], {
      'GET /api/people': { people: [PIA], household_members: [member], unnamed: UNNAMED },
      [ADD]: { ...BEN, name: 'Studio' },
    })
    await press('link-household-profile-2')
    expect(answerTo(byId('person-modal'), 'Name')).toBe('Studio')
    expect(answerTo(byId('person-modal'), 'Household profile')).toBe('2')
    await press('person-save-btn')
    expect(sentTo(ADD)).toEqual([{ name: 'Studio', note: '', linked_profile_id: 2 }])
  })

  it('is said by the name typed when the answer breaks on its way', async () => {
    await onThePage([], {
      'GET /api/people': { people: [], household_members: [], unnamed: NONE },
      [ADD]: 'unread',
    })
    await press('people-empty-add-btn')
    await answer('person-modal', 'Name', ' Kai ')
    await press('person-save-btn')
    expect(sentTo(ADD)).toEqual([{ name: 'Kai', note: '', linked_profile_id: null }])
    expect(byId('person-modal')).toBeNull()
    expect(toasts().map(({ message }) => message)).toContain('Added Kai.')
  })
})

describe('a person who is changed', () => {
  const EDIT = 'PUT /api/people/1'

  it('can be the profile of someone else, where there is another profile', async () => {
    await onThePage([PIA, BEN])
    await fromMenu('person-edit-btn')
    expect(byId('line-add-linked_profile_id')).not.toBeNull()
    await click('[data-test-id="person-modal"] [aria-label="Close"]')

    setProfiles([FLAT] as never)
    await press('person-panel-menu')
    await press('person-edit-btn')
    expect(byId('person-modal')).not.toBeNull()
    expect(byId('line-add-linked_profile_id')).toBeNull()
  })

  it('sends nothing when nothing changed, a space at the end of the note included', async () => {
    await onThePage([PIA, BEN], { [EDIT]: { ok: true } })
    await fromMenu('person-edit-btn')
    await answer('person-modal', 'Note', 'From work ')
    await press('person-save-btn')
    expect(sentTo(EDIT)).toEqual([])
    expect(byId('person-modal')).toBeNull()
  })

  it('keeps a name stored longer than one may be now, when only the note changes', async () => {
    await onThePage([{ ...PIA, name: 'P'.repeat(121) }, BEN], { [EDIT]: { ok: true } })
    await fromMenu('person-edit-btn')
    await answer('person-modal', 'Note', 'From school')
    await press('person-save-btn')
    expect(sentTo(EDIT)).toEqual([{ note: 'From school' }])
  })

  it.each<[string, Answer]>([
    ['without an answer', 'lost'],
    ['to a server that broke off', new Refusal(500, { error: 'Something went wrong.' })],
  ])('sends what changed, and again what was sent before %s', async (_how, said) => {
    await onThePage([PIA, BEN], { [EDIT]: said })
    await fromMenu('person-edit-btn')
    // Their note is on the line, the profile they have none of waits under it.
    expect(answerTo(byId('person-modal'), 'Note')).toBe('From work')
    await answer('person-modal', 'Name', 'Pia Example')
    await press('person-save-btn')
    expect(sentTo(EDIT)).toEqual([{ name: 'Pia Example' }])

    // The first may have landed, so putting the old name back has to be said. Of the note nothing was said:
    // another tab may have changed it since.
    await answer('person-modal', 'Name', 'Pia')
    await press('person-save-btn')
    expect(sentTo(EDIT)[1]).toEqual({ name: 'Pia' })
  })

  it('sends only what changed after a refusal, which wrote nothing', async () => {
    const taken = new Refusal(409, { error: 'Taken.', fields: { name: 'Taken.' } })
    await onThePage([PIA, BEN], { [EDIT]: taken })
    await fromMenu('person-edit-btn')
    await answer('person-modal', 'Name', 'Ben')
    await press('person-save-btn')
    expect(saidOf(asked(byId('person-modal'), 'Name'))).toBe('Taken.')
    await answer('person-modal', 'Name', 'Pia')
    await answer('person-modal', 'Note', 'From school')
    await press('person-save-btn')
    expect(sentTo(EDIT)).toEqual([{ name: 'Ben' }, { note: 'From school' }])
  })

  it('is asked for a name only: a note of any length and a profile are left empty as one likes', async () => {
    await onThePage([PIA, BEN])
    await fromMenu('person-edit-btn')
    await press('line-add-linked_profile_id')
    const [name, note, profile] = ['Name', 'Note', 'Household profile'].map((question) =>
      asked(byId('person-modal'), question)
    )
    const required = (el: HTMLElement) =>
      el.hasAttribute('required') || el.getAttribute('aria-required') === 'true'
    expect([name!, note!, profile!].map(required)).toEqual([true, false, false])
    expect(name!.getAttribute('autocapitalize')).toBe('words')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    note!.dispatchEvent(enter)
    expect(enter.defaultPrevented, 'a new line of the note').toBe(false)
  })
})

describe('forgiving what somebody owes', () => {
  it('is counted in a category made there, when there is none', async () => {
    const FORGIVE = 'POST /api/people/1/forgive'
    await onThePage([PIA], { 'POST /api/categories': { id: 40 }, [FORGIVE]: { ok: true } })
    await fromMenu('forgive-open-btn')
    await type('[data-test-id="forgive-category-new-name"]', 'Gifts')
    await press('forgive-category-new-save')
    expect(sentTo('POST /api/categories')).toMatchObject([{ name: 'Gifts', type: 'expense' }])
    await press('forgive-confirm-btn')
    expect(sentTo(FORGIVE)).toEqual([{ currency: 'EUR', category_id: 40, date: '2026-12-25' }])
  })
})

describe('each of them on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })

  /** The question that has the focus, and whether it is open. Nothing: the dialog has it. */
  const beginsAt = () => {
    const line = document.activeElement?.closest<HTMLElement>('[data-line]')
    if (!line) return 'nothing'
    const open = line.querySelector('[role="combobox"][aria-expanded="true"]') !== null
    return `${line.dataset.line ?? ''}${open ? ', open' : ''}`
  }

  it('begins at the name of somebody new', async () => {
    await onThePage([], {
      'GET /api/people': { people: [], household_members: [], unnamed: NONE },
    })
    await press('people-empty-add-btn')
    expect(beginsAt()).toBe('name')
  })

  it('begins nowhere for somebody known', async () => {
    await onThePage([PIA, BEN])
    await fromMenu('person-edit-btn')
    expect(byId('person-modal')).not.toBeNull()
    expect(beginsAt()).toBe('nothing')
  })

  it('begins at the amount of the money to record, and nowhere when what is open fills it in', async () => {
    await onThePage([PIA, person(2, 'Ben', { balances: [], is_open: false })])
    await press('toggle-settled-btn')
    await click('[data-person-toggle="2"]')
    await press('record-money-btn')
    expect(answerTo(byId('record-loan-modal'), 'Amount')).toBe('')
    expect(beginsAt()).toBe('amount')
    await click('[data-test-id="record-loan-modal"] [aria-label="Close"]')

    await click('[data-person-toggle="1"]')
    await press('record-money-btn')
    expect(answerTo(byId('record-loan-modal'), 'Amount')).not.toBe('')
    expect(beginsAt()).toBe('nothing')
  })

  it('shows who can be chosen, where that is all it asks', async () => {
    await onThePage([PIA, BEN, UNA])
    await click('[data-person-toggle="unnamed"]')
    await press('unnamed-assign-btn')
    expect(beginsAt()).toBe('person_id, open')
    await click('[data-test-id="name-person-modal"] [aria-label="Close"]')
    await fromMenu('person-merge-item')
    expect(beginsAt()).toBe('into_person_id, open')
    await click('[data-test-id="merge-person-modal"] [aria-label="Close"]')
    await press('person-panel-menu')
    await press('forgive-open-btn')
    expect(beginsAt()).toBe('category_id, open')
  })

  it('begins at the name of the first person there is', async () => {
    await onThePage([])
    await click('[data-person-toggle="unnamed"]')
    await press('unnamed-assign-btn')
    expect(beginsAt()).toBe('person_name')
  })

  it('begins nowhere when only one can be kept, who is the answer', async () => {
    await onThePage([PIA, BEN])
    await fromMenu('person-merge-item')
    expect(byId('merge-person-modal')).not.toBeNull()
    expect(beginsAt()).toBe('nothing')
  })
})
