/**
 * The account circles' legend names each account's type, with the icon that type has in its circle.
 *
 * The Accounts page hands the circles each type as the Worker stored it, so a row older versions
 * saved still says `retirement` or `checking`. The legend reads those as the types that replaced
 * them, and a type this build does not have as "Other account".
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import AccountCircles from '../AccountCircles'
import type { AccountCircleItem } from '../AccountCircles'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

const account = (id: number, name: string, type: string): AccountCircleItem => ({
  id,
  name,
  type,
  // Distinct balances: the legend lists accounts largest first.
  balance: 1000 - id * 100,
})

/** Each legend row's account name, type label and icon, which its circle has too. */
function legend(accounts: AccountCircleItem[]) {
  dispose = render(() => <AccountCircles accounts={accounts} onSelect={() => {}} />, host)
  const items = Array.from(
    host.querySelectorAll<HTMLElement>('[data-test-id="account-circles-legend"] button')
  )
  return Object.fromEntries(
    accounts.map((a) => {
      const row = items.find((item) => item.textContent?.includes(a.name))!
      return [
        a.name,
        {
          label: row.querySelector('[data-test-id="constellation-type"]')?.textContent,
          icon: row.querySelector('path')!.getAttribute('d'),
        },
      ]
    })
  )
}

describe('the account circles legend', () => {
  it('names a type this build does not have "Other account"', () => {
    const rows = legend([account(1, 'Everyday', 'giro'), account(2, 'Sock drawer', 'sock_drawer')])
    expect(rows['Sock drawer'].label).toBe('Other account')
    expect(rows.Everyday.label).toBe('Checking')
  })

  it('names a credit card "Credit card", with an icon of its own', () => {
    const rows = legend([account(1, 'Everyday', 'giro'), account(2, 'Visa', 'credit')])
    expect(rows.Visa.label).toBe('Credit card')
    expect(rows.Visa.icon).not.toBe(rows.Everyday.icon)
  })

  it('names a type v4 renamed as the type that replaced it, with its icon', () => {
    const rows = legend([
      account(1, 'Everyday', 'giro'),
      account(2, 'Brokerage', 'ib'),
      account(3, 'Old current', 'checking'),
      account(4, 'Pension', 'retirement'),
      account(5, 'Funds', 'investment'),
    ])
    expect(rows['Old current']).toEqual(rows.Everyday)
    expect(rows.Pension).toEqual(rows.Brokerage)
    expect(rows.Funds).toEqual(rows.Brokerage)
    expect(rows.Brokerage.label).toBe('Investment')
  })

  it('shows the same icon in the circle as in the row', () => {
    const rows = legend([account(1, 'Everyday', 'giro'), account(2, 'Visa', 'credit')])
    const inCircle = (id: number) =>
      host.querySelector(`[data-test-id="account-circle-node-${id}"] path`)!.getAttribute('d')
    expect([inCircle(1), inCircle(2)]).toEqual([rows.Everyday.icon, rows.Visa.icon])
  })
})
