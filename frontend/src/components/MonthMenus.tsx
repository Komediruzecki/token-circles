/**
 * A month of a year, picked from two menus: the month's name, then the year.
 *
 * For a month long past, such as a birth month. `<input type="month">` is a bare text box in
 * Firefox and in Safari on a Mac, and nothing there says that it wants "1985-05".
 *
 * It goes in a `group` Field, whose label names the pair. The value is 'YYYY-MM', or '' with both
 * menus blank. With one of them picked it is that half ('-05', '1985-'): the menus keep it, and the
 * form refuses it until the other one is picked too.
 */
import { createMemo, For } from 'solid-js'
import { monthNames } from '../../../shared/dateFormat'
import { MONTH_MENUS } from './monthMenus.messages'
import styles from './MonthMenus.module.css'
import type { FieldControl } from './form'

interface MonthMenusProps {
  /** What the group Field hands its control. */
  control: FieldControl
  value: string
  /** The newest month offered, 'YYYY-MM'. */
  max: string
  /** How many years the list goes back. */
  yearsBack: number
  onChange: (value: string) => void
  /** The page's own class for its controls, on each menu. */
  class?: string
  /** The group's; its menus are `<testId>-month` and `<testId>-year`. */
  testId: string
}

const months = () =>
  monthNames('long').map((name, i) => ({ name, value: String(i + 1).padStart(2, '0') }))

/** 'YYYY-MM' or half of it, as the menus hold it. */
function halves(value: string): { year: string; month: string } {
  const [year = '', month = ''] = value.split('-')
  return { year, month }
}

export default function MonthMenus(props: MonthMenusProps) {
  const picked = () => halves(props.value)
  const newest = () => halves(props.max)

  const years = createMemo(() => {
    const last = Number(newest().year)
    const list = Array.from({ length: props.yearsBack + 1 }, (_, i) => String(last - i))
    // A stored year the list does not reach stays on it, or the menu would read as blank.
    const stored = picked().year
    return stored && !list.includes(stored) ? [...list, stored] : list
  })
  /** A month of the newest year that has not come yet. */
  const isAhead = (year: string, month: string) => year === newest().year && month > newest().month

  const change = (year: string, month: string) => {
    const kept = isAhead(year, month) ? '' : month
    props.onChange(year || kept ? `${year}-${kept}` : '')
  }

  return (
    <div {...props.control} class={styles.menus} data-test-id={props.testId}>
      <select
        class={props.class}
        aria-label={MONTH_MENUS.month}
        autocomplete="bday-month"
        data-test-id={`${props.testId}-month`}
        onChange={(e) => {
          change(picked().year, e.currentTarget.value)
        }}
      >
        <option value="" selected={picked().month === ''}>
          {MONTH_MENUS.month}
        </option>
        <For each={months()}>
          {(month) => (
            <option
              value={month.value}
              selected={picked().month === month.value}
              disabled={isAhead(picked().year, month.value)}
            >
              {month.name}
            </option>
          )}
        </For>
      </select>
      <select
        class={props.class}
        aria-label={MONTH_MENUS.year}
        autocomplete="bday-year"
        data-test-id={`${props.testId}-year`}
        onChange={(e) => {
          change(e.currentTarget.value, picked().month)
        }}
      >
        <option value="" selected={picked().year === ''}>
          {MONTH_MENUS.year}
        </option>
        <For each={years()}>
          {(year) => (
            <option value={year} selected={picked().year === year}>
              {year}
            </option>
          )}
        </For>
      </select>
    </div>
  )
}
