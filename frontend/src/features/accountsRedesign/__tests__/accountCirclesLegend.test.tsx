/**
 * The account circles' legend names each account's type, and its dot takes that type's colour.
 *
 * The Accounts page hands the circles each type as the Worker stored it, so a row older versions
 * saved still says `retirement` or `checking`. The legend reads those as the types that replaced
 * them, and a type this build does not have as "Other account", in a colour of its own.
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

/** Each legend row's account name, type label and dot colour. */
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
          color: row.querySelector<HTMLElement>('span[style]')!.style.background,
        },
      ]
    })
  )
}

describe('the account circles legend', () => {
  it('names a type this build does not have "Other account", in the plain colour', () => {
    const rows = legend([account(1, 'Everyday', 'giro'), account(2, 'Sock drawer', 'sock_drawer')])
    expect(rows['Sock drawer'].label).toBe('Other account')
    expect(rows['Sock drawer'].color).not.toBe(rows.Everyday.color)
  })

  it('names a credit card "Credit Card", in a colour of its own', () => {
    const rows = legend([
      account(1, 'Everyday', 'giro'),
      account(2, 'Visa', 'credit'),
      account(3, 'Sock drawer', 'sock_drawer'),
    ])
    expect(rows.Visa.label).toBe('Credit Card')
    expect(rows.Visa.color).not.toBe(rows.Everyday.color)
    expect(rows.Visa.color).not.toBe(rows['Sock drawer'].color)
  })

  it('names a type v4 renamed as the type that replaced it, in its colour', () => {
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
    expect(rows.Everyday.label).toBe('Checking')
  })
})
