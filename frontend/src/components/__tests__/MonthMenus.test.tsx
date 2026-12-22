/** A month of a year from two menus: what each pick gives, and what the lists offer. */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import MonthMenus from '../MonthMenus'
import type { FieldControl } from '../form'

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
})

const control: FieldControl = {
  id: 'born',
  'aria-invalid': undefined,
  'aria-describedby': undefined,
  role: 'group',
  'aria-labelledby': 'born-label',
}

function mount(start: string, max = '2026-05') {
  const [value, setValue] = createSignal(start)
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <MonthMenus
        control={control}
        value={value()}
        max={max}
        yearsBack={3}
        onChange={setValue}
        testId="born"
      />
    ),
    host
  )
  const menu = (half: 'month' | 'year') =>
    host.querySelector<HTMLSelectElement>(`[data-test-id="born-${half}"]`)!
  const pick = (half: 'month' | 'year', option: string) => {
    menu(half).value = option
    menu(half).dispatchEvent(new Event('change', { bubbles: true }))
    return value()
  }
  return { value, menu, pick }
}

describe('MonthMenus', () => {
  it('shows a stored month, and gives the new one as each menu changes', () => {
    const { menu, pick } = mount('2024-05')
    expect(menu('month').selectedOptions[0]!.text).toBe('May')
    expect(menu('year').value).toBe('2024')
    expect(pick('month', '11')).toBe('2024-11')
    expect(pick('year', '2023')).toBe('2023-11')
  })

  it('holds the half that is picked until the other one is', () => {
    const { menu, pick } = mount('')
    expect(pick('month', '05')).toBe('-05')
    expect(menu('month').value).toBe('05')
    expect(pick('year', '2024')).toBe('2024-05')
    expect(pick('month', '')).toBe('2024-')
    expect(menu('year').value).toBe('2024')
    expect(pick('year', '')).toBe('')
  })

  it('offers no month that has not come yet', () => {
    const { menu, pick } = mount('2025-11')
    // November 2026 is ahead of May 2026: the year is taken and the month is asked for again.
    expect(pick('year', '2026')).toBe('2026-')
    expect(menu('month').value).toBe('')
    const ahead = [...menu('month').options].filter((option) => option.disabled)
    expect(ahead.map((option) => option.text)).toEqual([
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ])
  })

  it('goes back as many years as asked, and keeps a stored year further back on the list', () => {
    const { menu } = mount('1901-02')
    expect([...menu('year').options].map((option) => option.text)).toEqual([
      'Year',
      '2026',
      '2025',
      '2024',
      '2023',
      '1901',
    ])
    expect(menu('year').value).toBe('1901')
  })

  it('names the menus, and the group carries the field’s name', () => {
    const { menu } = mount('')
    expect(menu('month').getAttribute('aria-label')).toBe('Month')
    expect(menu('year').getAttribute('aria-label')).toBe('Year')
    const group = menu('month').parentElement!
    expect(group.getAttribute('role')).toBe('group')
    expect(group.getAttribute('aria-labelledby')).toBe('born-label')
  })
})
