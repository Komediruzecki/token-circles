/**
 * Settings > Email reminders: subscriptions in the bills email are off until the person turns them
 * on, and a save sends the switch with the others (notificationsForm.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNotificationsForm, notificationValues } from '../notificationsForm'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('subscriptions in the bills email', () => {
  it('is off unless the account says it is on', () => {
    expect(notificationValues(null).billsSubscriptions).toBe(false)
    expect(notificationValues({ billsReminders: true }).billsSubscriptions).toBe(false)
    expect(notificationValues({ billsSubscriptions: true }).billsSubscriptions).toBe(true)
  })

  it('is saved with the other switches', async () => {
    const sent: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}'))
        return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } })
      })
    )
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    const form = createNotificationsForm({ onSaved: () => {} })
    form.set('email', 'owner@example.com')
    form.set('billsSubscriptions', true)
    await form.submit()
    expect(sent).toEqual([expect.objectContaining({ billsSubscriptions: true })])
  })
})
