/**
 * Settings, Account: Sign out stands in the head of the first card, once, and asks App to sign out
 * (core/signOutRequest.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, expect, it, vi } from 'vitest'
import { createForm } from '../../../components/form'
import { SIGN_OUT_REQUEST_EVENT } from '../../../core/signOutRequest'
import { AccountSection } from '../AccountSection'
import type { SettingsState } from '../settingsState'

vi.mock('../../../components/AccountDeletion', () => ({ default: () => null }))
vi.mock('../../../components/PasskeySettings', () => ({ default: () => null }))
vi.mock('../../../components/SignedInDevices', () => ({ default: () => null }))
vi.mock('../../../components/TwofaSettings', () => ({ default: () => null }))

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  document.body.innerHTML = ''
})

it('has Sign out at the head of the first card, once, and asks App to sign out', () => {
  const host = document.body.appendChild(document.createElement('div'))
  dispose = render(() => {
    const nothing = () => null
    const state = {
      accountInfo: nothing,
      notif: nothing,
      accountEmail: nothing,
      emailForm: createForm({
        initial: { email: '' },
        check: () => ({}),
        send: async () => {},
        failure: 'Failed.',
      }),
      pendingTaken: () => false,
      emailChangeBusy: () => false,
      billing: nothing,
      planLabel: () => '',
      openView: () => {},
    }
    return <AccountSection state={state as unknown as SettingsState} />
  }, host)

  const buttons = host.querySelectorAll<HTMLButtonElement>('[data-test-id="settings-sign-out"]')
  expect(buttons).toHaveLength(1)
  const head = host.firstElementChild!.firstElementChild!
  expect(head.querySelector('h2')!.textContent).toBe('Email and sign-in')
  expect(head.contains(buttons[0]!)).toBe(true)

  const asked = vi.fn((event: Event) => {
    event.stopImmediatePropagation()
  })
  window.addEventListener(SIGN_OUT_REQUEST_EVENT, asked, { once: true })
  buttons[0]!.click()
  expect(asked).toHaveBeenCalledTimes(1)
})
