/**
 * The theme chosen in Settings, Appearance: on this device, and on the account.
 *
 * The device keeps it in `finance-theme` (core/screenTheme.ts), which the first paint reads; nothing
 * there means light or dark as the device is set. The account keeps it under `look`
 * (core/accountState.ts), so it follows the person: a start on any browser takes the account's.
 *
 * Only a choice made in Settings is sent. What a device had before stays its own, and in use, until
 * the account has a choice. One that could not be sent is kept here under the account it was made for,
 * and sent at that account's next start, so neither an older choice there nor another person's on this
 * device can undo it.
 */
import { createRoot, createSignal } from 'solid-js'
import { UNREADABLE } from '../../../shared/accountState'
import { isThemeChoice } from '../../../shared/accountStateKeys'
import {
  accountStateOwner,
  isServerAccount,
  readAccountState,
  writeAccountState,
} from './accountState'
import { entryQueueOwner } from './entryQueue'
import { storedTheme } from './screenTheme'
import { theme } from './theme'
import type { ThemeChoice } from '../../../shared/accountStateKeys'

/** The choices that have not reached their account yet, as JSON: the account, and what it chose. */
const UNSENT_KEY = 'finance-theme-unsent'

function readUnsent(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(UNSENT_KEY) ?? '{}')
    return typeof kept === 'object' && kept !== null ? { ...kept } : {}
  } catch {
    return {}
  }
}

function unsentOf(account: string): ThemeChoice | null {
  const choice = readUnsent()[account]
  return isThemeChoice(choice) ? choice : null
}

function keepUnsent(account: string, choice: ThemeChoice | undefined): void {
  const kept = JSON.stringify({ ...readUnsent(), [account]: choice })
  if (kept === '{}') localStorage.removeItem(UNSENT_KEY)
  else localStorage.setItem(UNSENT_KEY, kept)
}

const onDevice = (): ThemeChoice => storedTheme() ?? 'device'

const [themeChoice, setThemeChoice] = createRoot(() => createSignal<ThemeChoice>(onDevice()))

/** What is chosen: one of the themes, or `device` for light or dark as the device is set. */
export { themeChoice }

function use(choice: ThemeChoice): void {
  if (choice === 'device') theme.followDevice()
  else theme.setTheme(choice)
  setThemeChoice(choice)
}

let sending: Promise<void> | null = null

/** Sends the account's unsent choice, one write at a time, again while it changed meanwhile. */
function send(account: string): Promise<void> {
  sending ??= (async () => {
    try {
      let choice = unsentOf(account)
      while (choice && accountStateOwner() === account) {
        await writeAccountState('look', { theme: choice })
        if (unsentOf(account) === choice) keepUnsent(account, undefined)
        choice = unsentOf(account)
      }
    } catch {
      // Still kept as unsent: it goes at the account's next start.
    } finally {
      sending = null
    }
  })()
  return sending
}

/** How many choices were made since the page loaded. */
let choices = 0

/** Settings: use `choice` here at once, and keep it on the account. */
export function chooseTheme(choice: ThemeChoice): void {
  choices++
  use(choice)
  const signedIn = accountStateOwner()
  if (isServerAccount(signedIn)) {
    keepUnsent(signedIn, choice)
    void send(signedIn)
    return
  }
  // Opened on trust while nothing answers: it waits for the account last signed in here.
  const trusted = entryQueueOwner()
  if (trusted) keepUnsent(trusted, choice)
}

/** Resolves once no choice is on its way. */
export function themeSent(): Promise<void> {
  return sending ?? Promise.resolve()
}

/** Start-up, signed in: a choice still unsent goes first; otherwise the account's is taken here. */
export async function followAccountTheme(): Promise<void> {
  setThemeChoice(onDevice())
  const owner = accountStateOwner()
  if (!isServerAccount(owner)) return
  const unsent = unsentOf(owner)
  if (unsent) {
    if (unsent !== onDevice()) use(unsent)
    return send(owner)
  }
  const before = choices
  const look = (await readAccountState())?.look
  if (!look || look === UNREADABLE || !isThemeChoice(look.theme)) return
  // Signed out, or a theme chosen here, while the state was on its way.
  if (accountStateOwner() !== owner || choices !== before) return
  if (look.theme !== onDevice()) use(look.theme)
}
