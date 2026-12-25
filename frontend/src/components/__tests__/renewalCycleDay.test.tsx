/**
 * The renewal orbit puts a subscription on the day of the month it renews, read from its date.
 * new Date('2026-12-20') is midnight UTC, which in Pago Pago (UTC-11) is the evening of the 19th,
 * so the orbit said "renews day 19". Invented names and amounts only.
 */
import { render } from 'solid-js/web'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import RenewalCycle from '../RenewalCycle'

const hostZone = process.env.TZ
process.env.TZ = 'Pacific/Pago_Pago'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

describe('RenewalCycle', () => {
  it('places a renewal on the day its date names, west of UTC', () => {
    expect(new Date('2026-12-20T12:00:00').getTimezoneOffset(), 'the Pago Pago pin').toBe(660)
    const host = document.createElement('div')
    const dispose = render(
      () => (
        <RenewalCycle subs={[{ name: 'Example Music', amount: 9.99, due_date: '2026-12-20' }]} />
      ),
      host
    )
    expect(host.querySelector('title')?.textContent).toContain('renews day 20')
    dispose()
  })

  it('gives each a coin of its own, clear of the others, when several renew within two days', () => {
    const host = document.createElement('div')
    const subs = [20, 20, 21].map((day, i) => ({
      name: `Example ${i + 1}`,
      amount: 10 - i,
      due_date: `2026-12-${day}`,
    }))
    const dispose = render(() => <RenewalCycle subs={subs} />, host)
    const coins = [...host.querySelectorAll('circle[class*="coin"]')].map((coin) =>
      ['cx', 'cy', 'r'].map((name) => Number(coin.getAttribute(name)))
    )
    expect(coins).toHaveLength(3)
    for (const [i, [x, y, r]] of coins.entries())
      for (const [ox, oy, or] of coins.slice(i + 1))
        expect(Math.hypot(x! - ox!, y! - oy!)).toBeGreaterThanOrEqual(r! + or!)
    dispose()
  })

  describe('the word Today', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('stands clear of its dot, of the coins and of the ring on every day of the month', () => {
      const wide = 34
      const tall = 9
      for (let day = 1; day <= 31; day++) {
        vi.useFakeTimers({ now: new Date(2026, 11, day, 12) })
        // None renews near today; or one renews today and one the day after.
        for (const renews of [[((day + 14) % 31) + 1], [day, Math.min(day + 1, 31)]]) {
          const host = document.createElement('div')
          const subs = renews.map((d, i) => ({
            name: `Example ${i + 1}`,
            amount: 10,
            due_date: `2026-12-${String(d).padStart(2, '0')}`,
          }))
          const dispose = render(() => <RenewalCycle subs={subs} />, host)
          const word = [...host.querySelectorAll('text')].find((t) => t.textContent === 'Today')!
          const x = Number(word.getAttribute('x'))
          const y = Number(word.getAttribute('y'))
          const gap = (cx: number, cy: number) =>
            Math.hypot(Math.max(x - cx, 0, cx - x - wide), Math.max(y - tall - cy, 0, cy - y))
          const said = `on the ${day}., renewing on ${renews.join(' and ')}`
          for (const circle of host.querySelectorAll('circle[r="3"], circle[class*="coin"]')) {
            const [cx, cy, r] = ['cx', 'cy', 'r'].map((name) => Number(circle.getAttribute(name)))
            expect(gap(cx!, cy!) - r!, said).toBeGreaterThanOrEqual(1.9)
          }
          expect(gap(120, 120), `${said}: outside the ring`).toBeGreaterThan(86 + 1)
          dispose()
        }
      }
    })
  })
})
