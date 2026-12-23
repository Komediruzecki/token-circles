/** The page: what it asks, answers, keeps, says aloud and says about the year. Invented amounts. */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setPage } from '../../../core/appStore'
import GrossNet from '../GrossNet'
import { SETTINGS_PREFIX } from '../payForm'

const find = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

function at(id: string): HTMLElement {
  const el = find(id)
  if (!el) throw new Error(`no ${id} on the page`)
  return el
}
const press = (id: string) => {
  at(id).click()
}
const key = (el: HTMLElement, name: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

function type(el: HTMLInputElement, text: string) {
  el.value = text
  el.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

function choose(el: HTMLSelectElement, value: string) {
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
let close: (() => void) | undefined

function leave() {
  close?.()
  close = undefined
  document.body.textContent = ''
}
const field = () => at('gross-net-amount') as HTMLInputElement
const year = () => at('gross-net-year') as HTMLSelectElement
const saved = (profile = 1, where = 'local') =>
  JSON.parse(localStorage.getItem(`${SETTINGS_PREFIX}${where}:${profile}`) ?? '{}') as Record<
    string,
    unknown
  >

function switchProfile(id: number) {
  localStorage.setItem('currentProfileId', String(id))
  bumpProfileVersion()
}

function open(now: string, settings?: Record<string, unknown>) {
  vi.setSystemTime(new Date(now))
  if (settings) localStorage.setItem(`${SETTINGS_PREFIX}local:1`, JSON.stringify(settings))
  setPage('grossNet')
  const root = document.body.appendChild(document.createElement('div'))
  close = render(() => <GrossNet />, root)
}

beforeEach(() => {
  // jsdom lays nothing out, so it has nowhere to scroll to.
  Element.prototype.scrollIntoView = () => {}
  vi.useFakeTimers()
  localStorage.setItem('finance_storage_mode', 'serverless')
})
afterEach(() => {
  leave()
  localStorage.clear()
  vi.useRealTimers()
})

describe('the answer', () => {
  it('stands on the first visit, for Zagreb, with the country beside the year', () => {
    open('2026-12-22T12:00:00')
    expect(at('gross-net-header').textContent).toContain('Croatia')
    expect(at('gross-net-town-name').textContent).toBe('Zagreb')
    expect(at('gross-net-answer').textContent).toBe('€1,370.00')
    expect(at('gross-net-year-total').textContent).toBe('€16,440.00 a year')
    expect(at('gross-net-pillar1-amount').textContent).toBe('€300.00')
    expect(at('gross-net-pillar2-amount').textContent).toBe('€100.00')
    expect(at('gross-net-tax-amount').textContent).toBe('€230.00')
    expect(at('gross-net-cost').textContent).toBe('€2,330.00')
  })

  it('says beside each part what share of the gross it takes, and nothing without a gross', () => {
    open('2026-12-22T12:00:00')
    const shares = () =>
      ['pillar1', 'pillar2', 'tax'].map(
        (id) => at(`gross-net-${id}`).querySelector('small')?.textContent
      )
    expect(shares()).toEqual(['15% of gross', '5% of gross', '11.5% of gross'])
    type(field(), '')
    expect(shares()).toEqual([undefined, undefined, undefined])
  })

  it('follows the field while it is typed in, and never writes to it', () => {
    open('2026-12-22T12:00:00')
    field().focus()
    for (const [text, net] of [
      ['3', '€2.85'],
      ['3.', '€2.85'],
      ['3.5', '€3.32'],
      ['3.500,5', '€2,294.30'],
    ] as const) {
      type(field(), text)
      expect(field().value).toBe(text)
      expect(at('gross-net-answer').textContent, text).toBe(net)
    }
    field().blur()
    expect(field().value).toBe('3,500.50')
  })

  it('is nothing for an emptied field, which stays empty', () => {
    open('2026-12-22T12:00:00')
    type(field(), '')
    field().blur()
    expect(field().value).toBe('')
    expect(at('gross-net-answer').textContent).toBe('€0.00')
    expect(at('gross-net-tax-amount').textContent).toBe('€0.00')
    expect(at('gross-net-cost').textContent).toBe('€0.00')
  })

  it('turns round with the answer in the field, and back to the same gross', () => {
    open('2026-12-22T12:00:00')
    press('gross-net-turn')
    expect(field().value).toBe('1,370')
    expect(field().labels?.[0]?.textContent).toBe('Net a month')
    expect(at('gross-net-answer').textContent).toBe('€2,000.00')
    press('gross-net-turn')
    expect(field().value).toBe('2,000')
    expect(at('gross-net-answer').textContent).toBe('€1,370.00')
  })

  it('counts children, from none to nine', () => {
    open('2026-12-22T12:00:00')
    expect(at('gross-net-children-less')).toHaveProperty('disabled', true)
    press('gross-net-children-more')
    expect(at('gross-net-children').textContent).toBe('1')
    expect(at('gross-net-answer').textContent).toBe('€1,439.00')
    for (let i = 0; i < 12; i++) press('gross-net-children-more')
    expect(at('gross-net-children').textContent).toBe('9')
    expect(at('gross-net-children-more')).toHaveProperty('disabled', true)
  })

  it('writes every amount in euro, with its sign, when the app is set to dollars', () => {
    localStorage.setItem('localCurrency', 'USD')
    open('2026-12-22T12:00:00')
    const page = at('gross-net-page').textContent
    expect(page).not.toContain('$')
    for (const [amount, before] of [...page.matchAll(/(.?)\d[\d,]*\.\d\d/g)].map((m) => [
      m[0],
      m[1],
    ])) {
      expect(before, amount).toBe('€')
    }
  })
})

describe('the year', () => {
  it.each([
    ['2026-12-31T23:59:00', '2026'],
    ['2027-01-01T00:00:30', '2027'],
    ['2027-01-31T12:00:00', '2027'],
  ])('is the one on the calendar at %s', (now, expected) => {
    open(now)
    expect(year().value).toBe(expected)
  })

  it('moves by itself at midnight on New Year while the page is open', () => {
    open('2026-12-31T23:58:00', { amount: 105000 })
    expect(at('gross-net-note').textContent).toBe('')
    vi.advanceTimersByTime(3 * 60_000)
    expect(year().value).toBe('2027')
    expect(at('gross-net-page').textContent).toContain('Rates for Zagreb, 2027.')
    expect(at('gross-net-note').textContent).toContain('2027 full-time minimum')
  })

  it('moves when a device that slept over New Year wakes', () => {
    open('2026-12-31T12:00:00')
    vi.setSystemTime(new Date('2027-01-02T09:00:00'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(year().value).toBe('2027')
  })

  it('stays where the person put it', () => {
    open('2026-12-31T23:58:00')
    choose(year(), '2026')
    vi.advanceTimersByTime(3 * 60_000)
    expect(year().value).toBe('2026')
    expect(saved().year).toBe(2026)
    leave()
    open('2027-03-01T12:00:00')
    expect(year().value).toBe('2026')
  })

  it('says so when it has only older rules and rates, and never otherwise', () => {
    open('2031-05-05T12:00:00')
    expect(year().value).toBe('2031')
    expect(at('gross-net-older').textContent).toBe(
      "No 2031 rules or town rates here yet. Counted with 2027's."
    )
    expect(at('gross-net-page').textContent).toContain('Rates for Zagreb, 2027.')
    press('gross-net-town')
    expect(at('gross-net-towns-older').textContent).toBe(
      "No 2031 town rates here yet. Counted with 2027's."
    )
    key(at('gross-net-town-search'), 'Escape')
    choose(year(), '2027')
    expect(find('gross-net-older')).toBeNull()
    press('gross-net-town')
    expect(find('gross-net-towns-older')).toBeNull()
  })
})

describe('what is said aloud', () => {
  it('waits until typing stops, then says the answer once', () => {
    open('2026-12-22T12:00:00')
    const said = at('gross-net-said')
    expect(said.getAttribute('role')).toBe('status')
    expect(said.textContent).toBe('')
    for (const text of ['3', '35', '350', '3500']) {
      type(field(), text)
      vi.advanceTimersByTime(300)
      expect(said.textContent).toBe('')
    }
    vi.advanceTimersByTime(900)
    expect(said.textContent).toBe('Net a month €2,294.00.')
  })

  it('leaves the changing figure itself silent, and the coins out', () => {
    open('2026-12-22T12:00:00')
    const page = at('gross-net-page')
    expect(at('gross-net-answer').closest('[aria-live], [role=status]')).toBeNull()
    expect(page.querySelectorAll('[role=status], [aria-live]')).toHaveLength(1)
    expect(at('gross-net-roll').getAttribute('aria-hidden')).toBe('true')
    for (const coins of page.querySelectorAll('[data-coins]')) {
      expect(coins.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('judges an amount only once it is finished', () => {
    open('2026-12-22T12:00:00')
    type(field(), '9')
    expect(at('gross-net-note').textContent).toBe('')
    type(field(), '900')
    vi.advanceTimersByTime(900)
    expect(at('gross-net-note').textContent).toBe('Under the 2026 full-time minimum, €1,050 gross.')
  })

  it('names the limit at once, and marks the field', () => {
    open('2026-12-22T12:00:00')
    type(field(), '1000001')
    expect(at('gross-net-note').textContent).toBe('Up to €1,000,000 a month.')
    expect(field().getAttribute('aria-invalid')).toBe('true')
  })
})

describe('the town', () => {
  const search = () => at('gross-net-town-search') as HTMLInputElement

  it('is found without accents, taken with Enter, and kept', async () => {
    open('2026-12-22T12:00:00')
    press('gross-net-town')
    await Promise.resolve()
    expect(document.activeElement).toBe(search())
    type(search(), 'djakovo')
    const active = search().getAttribute('aria-activedescendant')
    expect(document.getElementById(active!)?.textContent).toContain('Đakovo')
    key(search(), 'Enter')
    expect(find('gross-net-towns')).toBeNull()
    expect(at('gross-net-town-name').textContent).toBe('Đakovo')
    vi.advanceTimersByTime(300)
    leave()
    open('2026-12-23T12:00:00')
    expect(at('gross-net-town-name').textContent).toBe('Đakovo')
  })

  it('is walked with the arrows, and Escape changes nothing', () => {
    open('2026-12-22T12:00:00')
    press('gross-net-town')
    type(search(), 'sveti')
    const first = search().getAttribute('aria-activedescendant')
    key(search(), 'ArrowDown')
    expect(search().getAttribute('aria-activedescendant')).not.toBe(first)
    key(search(), 'ArrowUp')
    key(search(), 'ArrowUp')
    expect(search().getAttribute('aria-activedescendant')).toBe(first)
    key(search(), 'Escape')
    expect(find('gross-net-towns')).toBeNull()
    expect(at('gross-net-town-name').textContent).toBe('Zagreb')
  })

  it("names a town's county in English, and says where the tax is halved", () => {
    open('2026-12-22T12:00:00')
    press('gross-net-town')
    const places = (text: string) => {
      type(search(), text)
      return [...at('gross-net-towns').querySelectorAll('[role="option"] small')].map(
        (el) => el.textContent
      )
    }
    expect(places('sveta nedelja')).toEqual(['Istria County', 'Zagreb County'])
    expect(places('vukovar')).toEqual(['Vukovar-Srijem County, half the monthly tax'])
    expect(places('zagreb')).toEqual(['City of Zagreb'])
  })

  it('says when there is no such town, and Enter does nothing', () => {
    open('2026-12-22T12:00:00')
    press('gross-net-town')
    type(search(), 'atlantis')
    expect(at('gross-net-towns').textContent).toContain('No town called "atlantis".')
    key(search(), 'Enter')
    expect(at('gross-net-towns')).toBeTruthy()
  })

  it('shuts when the page is left', () => {
    open('2026-12-22T12:00:00')
    press('gross-net-town')
    expect(at('gross-net-towns')).toBeTruthy()
    setPage('compound')
    expect(find('gross-net-towns')).toBeNull()
  })
})

describe('whose pay it is', () => {
  it('opens another profile with its own, and has the first one back after it', () => {
    open('2026-12-22T12:00:00')
    type(field(), '3500')
    field().blur()
    press('gross-net-children-more')

    switchProfile(2)
    expect(field().value).toBe('2,000')
    expect(at('gross-net-children').textContent).toBe('0')
    expect(at('gross-net-answer').textContent).toBe('€1,370.00')
    expect(JSON.stringify(saved(2))).not.toContain('350000')
    type(field(), '1800')

    switchProfile(1)
    expect(field().value).toBe('3,500')
    expect(at('gross-net-children').textContent).toBe('1')
    expect(saved(1)).toMatchObject({ amount: 350000, children: 1 })
    expect(saved(2)).toMatchObject({ amount: 180000, children: 0 })
  })

  it("does not show an account's pay to a local profile with the same id", () => {
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    open('2026-12-22T12:00:00')
    type(field(), '3500')
    field().blur()
    // Signed out: the next person has no account, and their profile is a 2 as well.
    localStorage.setItem('finance_storage_mode', 'serverless')
    bumpProfileVersion()
    expect(field().value).toBe('2,000')
    expect(saved(2, 'account')).toMatchObject({ amount: 350000 })
    expect(saved(2)).not.toMatchObject({ amount: 350000 })
  })

  it('says nothing of the last profile once it has been left', () => {
    open('2026-12-22T12:00:00')
    type(field(), '900')
    switchProfile(2)
    vi.advanceTimersByTime(5000)
    expect(at('gross-net-said').textContent).toBe('')
    expect(at('gross-net-note').textContent).toBe('')
  })

  it('keeps what is typed when the same profile is only read again', () => {
    open('2026-12-22T12:00:00')
    field().focus()
    type(field(), '3500.')
    bumpProfileVersion()
    expect(field().value).toBe('3500.')
  })

  it('notices on the way back in that the profile changed while another page was open', () => {
    open('2026-12-22T12:00:00')
    type(field(), '3500')
    field().blur()
    setPage('compound')
    localStorage.setItem('currentProfileId', '2')
    setPage('grossNet')
    expect(field().value).toBe('2,000')
  })
})

describe('Simple and Advanced', () => {
  const tab = (mode: string) => at(`gross-net-tab-${mode}`)
  const text = (id: string) => at(id).textContent
  const amount = (id: string, value: string) => {
    const el = at(id) as HTMLInputElement
    el.focus()
    type(el, value)
    el.blur()
  }

  it('opens on Simple, and goes over by click and by arrow with the same answer', () => {
    open('2026-12-22T12:00:00')
    expect(tab('simple').getAttribute('aria-selected')).toBe('true')
    expect(find('gross-net-advanced')).toBeNull()
    expect(find('gross-net-counted')).toBeNull()
    tab('advanced').click()
    expect(tab('advanced').getAttribute('aria-selected')).toBe('true')
    expect(text('gross-net-answer')).toBe('€1,370.00')
    expect(text('gross-net-cost')).toBe('€2,330.00')
    expect(text('gross-net-back')).toBe('None')
    expect(text('gross-net-reaches')).toBe('€16,440.00')
    tab('advanced').focus()
    key(tab('advanced'), 'ArrowRight')
    expect(document.activeElement).toBe(tab('simple'))
    expect(find('gross-net-advanced')).toBeNull()
    expect(saved()).toMatchObject({ mode: 'simple' })
  })

  it('shows on each closed row what it counts with', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', children: 2 })
    const values = ['kind', 'allowance', 'extras', 'settlement'].map((id) =>
      text(`gross-net-${id}-value`)
    )
    expect(values).toEqual(['Salary', '€1,320.00', 'None', 'Full year'])
    expect(document.querySelectorAll('details[open]')).toHaveLength(0)
    amount('gross-net-other', '600')
    press('gross-net-scheme-first')
    press('gross-net-first-job')
    press('gross-net-share-5000')
    expect(document.querySelector('#gross-net-award-limit')?.textContent).toBe(
      'Up to €1,200 a year'
    )
    amount('gross-net-award', '1500')
    press('gross-net-age-to30')
    press('gross-net-months-less')
    expect(
      ['kind', 'allowance', 'extras', 'settlement'].map((id) => text(`gross-net-${id}-value`))
    ).toEqual([
      'Salary, two jobs, first pillar, first job',
      '€960.00',
      '€1,200.00 a year',
      '26 to 30, 11 months',
    ])
    expect(document.querySelector('#gross-net-award-limit')?.textContent).toBe(
      '€300.00 over: taxed as pay, not counted'
    )
    expect(at('gross-net-award').getAttribute('aria-invalid')).toBe('true')
    press('gross-net-returned')
    expect(text('gross-net-settlement-value')).toBe('Moved back, 11 months')
  })

  it('says in Simple what of it counts, and leads to that row', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', amount: 125000, children: 1 })
    press('gross-net-share-5000')
    amount('gross-net-other', '100')
    const net = text('gross-net-answer')
    tab('simple').click()
    expect(text('gross-net-answer')).toBe(net)
    expect(text('gross-net-counted')).toBe('From AdvancedSecond job, 1 child shared')
    press('gross-net-counted')
    expect(tab('advanced').getAttribute('aria-selected')).toBe('true')
    const kind = at('gross-net-kind') as HTMLDetailsElement
    expect(kind.open).toBe(true)
    expect(document.activeElement).toBe(kind.querySelector('summary'))
    expect((at('gross-net-allowance') as HTMLDetailsElement).open).toBe(false)
    // Gone over by the tab, nothing is opened for them.
    tab('simple').click()
    tab('advanced').click()
    expect((at('gross-net-kind') as HTMLDetailsElement).open).toBe(false)
  })

  it('counts the months paid into the year in Simple', () => {
    open('2026-12-22T12:00:00', { months: 6 })
    expect(text('gross-net-year-total')).toBe('€8,220.00 a year')
    expect(text('gross-net-counted')).toContain('6 months paid')
  })

  it('shows the year on every line, the shares as they were', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', months: 10, other: 50000 })
    const share = () => at('gross-net-tax').querySelector('small')?.textContent
    const before = share()
    press('gross-net-per-year')
    expect(document.querySelector('h2')?.textContent).toBe('Net a year')
    expect(text('gross-net-answer')).toBe('€13,700.00')
    expect(text('gross-net-pillar1-amount')).toBe('€3,000.00')
    expect(text('gross-net-cost')).toBe('€23,300.00')
    expect(text('gross-net-second')).toBe('€3,080.00')
    expect(share()).toBe(before)
    expect(text('gross-net-said')).toBe('Net a year €13,700.00.')
    // The field still asks for a month.
    expect(field().value).toBe('2,000')
    expect(document.querySelector('label')?.textContent).toBe('Gross a month')
    tab('simple').click()
    expect(text('gross-net-answer')).toBe('€1,370.00')
  })

  it('names tax still to pay as that', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', amount: 650000, other: 100000 })
    expect(text('gross-net-back-name')).toBe('Tax to pay after the year')
    expect(text('gross-net-back')).toBe('€480.00')
  })

  it('leaves a contract for work only what it has', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', amount: 50000 })
    expect(text('gross-net-note')).toContain('full-time minimum')
    press('gross-net-paid-as-contract')
    for (const gone of ['allowance', 'extras', 'settlement', 'other', 'first-job', 'reaches']) {
      expect(find(`gross-net-${gone}`), gone).toBeNull()
    }
    expect(text('gross-net-note')).toBe('')
    press('gross-net-paid-as-salary')
    expect(find('gross-net-settlement')).not.toBeNull()
  })

  it('says the children do not count for a contract, in both, and has them again after', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', children: 2 })
    const row = () =>
      document.querySelector('#gross-net-children-name')?.closest('div')?.textContent
    press('gross-net-paid-as-contract')
    expect(find('gross-net-children-more')).toBeNull()
    expect(row()).toBe('ChildrenNot counted')
    tab('simple').click()
    expect(row()).toBe('ChildrenNot counted')
    expect(text('gross-net-counted')).toBe('From AdvancedContract for work')
    press('gross-net-counted')
    press('gross-net-paid-as-salary')
    expect(text('gross-net-children')).toBe('2')
  })

  it('opens no row for a profile that comes later', () => {
    localStorage.setItem(`${SETTINGS_PREFIX}local:2`, JSON.stringify({ mode: 'simple' }))
    localStorage.setItem(`${SETTINGS_PREFIX}local:3`, JSON.stringify({ mode: 'advanced' }))
    open('2026-12-22T12:00:00', { firstJob: true })
    press('gross-net-counted')
    expect((at('gross-net-kind') as HTMLDetailsElement).open).toBe(true)
    switchProfile(2)
    switchProfile(3)
    expect((at('gross-net-kind') as HTMLDetailsElement).open).toBe(false)
  })

  it('halves the tax of a salary in Vukovar, and not of a contract', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', town: 5185 })
    const name = () => at('gross-net-tax').querySelector('dt')?.textContent
    expect(text('gross-net-town-name')).toBe('Vukovar')
    expect(name()).toContain('Income tax, halved')
    press('gross-net-paid-as-contract')
    expect(name()).not.toContain('halved')
  })

  it('writes an amount of Advanced back as it is read, and says the answer after it', () => {
    open('2026-12-22T12:00:00', { mode: 'advanced', amount: 90000 })
    const other = at('gross-net-other') as HTMLInputElement
    other.focus()
    type(other, '1.250,5')
    expect(other.value).toBe('1.250,5')
    expect(text('gross-net-said')).toBe('')
    other.blur()
    expect(other.value).toBe('1,250.50')
    expect(text('gross-net-said')).toContain('Net a month')
    type(other, '99999999')
    other.blur()
    expect(other.value).toBe('1,000,000')
  })

  it("puts another profile's Advanced on screen, its amounts too", () => {
    localStorage.setItem(
      `${SETTINGS_PREFIX}local:2`,
      JSON.stringify({ mode: 'advanced', other: 70000 })
    )
    open('2026-12-22T12:00:00', { mode: 'advanced', other: 60000 })
    expect((at('gross-net-other') as HTMLInputElement).value).toBe('600')
    switchProfile(2)
    expect((at('gross-net-other') as HTMLInputElement).value).toBe('700')
    // Also while somebody stands in the field.
    at('gross-net-other').focus()
    switchProfile(1)
    expect((at('gross-net-other') as HTMLInputElement).value).toBe('600')
  })

  it('adds its own laws to the sources', () => {
    open('2026-12-22T12:00:00')
    const sources = () => {
      press('gross-net-sources-open')
      const list = at('gross-net-sources').textContent
      key(at('gross-net-sources'), 'Escape')
      return list
    }
    expect(sources()).not.toContain('Contract for work')
    tab('advanced').click()
    expect(sources()).toContain('Contract for work7.5% and 2.5% off, 7.5% on top')
  })
})
