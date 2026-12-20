/**
 * The renewal orbit puts a subscription on the day of the month it renews, read from its date.
 * new Date('2026-12-20') is midnight UTC, which in Pago Pago (UTC-11) is the evening of the 19th,
 * so the orbit said "renews day 19". Invented names and amounts only.
 */
import { render } from 'solid-js/web'
import { afterAll, describe, expect, it } from 'vitest'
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
})
