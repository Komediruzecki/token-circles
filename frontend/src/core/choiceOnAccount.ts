/**
 * A choice made in Settings that is kept on this device and on the account: the theme
 * (core/themeChoice.ts) and how badges are drawn (core/badgeChoice.ts). The device keeps it for the
 * first paint, the account under its key in the account's state (core/accountState.ts), so a start
 * on any browser takes the account's.
 *
 * Only a choice made in Settings is sent. What a device had before stays its own, and in use, until
 * the account has a choice. One that could not be sent is kept on the device under the account it
 * was made for, and sent at that account's next start, so neither an older choice there nor another
 * person's on this device can undo it.
 */
import { UNREADABLE } from '../../../shared/accountState'
import {
  accountStateOwner,
  isServerAccount,
  readAccountState,
  writeAccountState,
} from './accountState'
import { entryQueueOwner } from './entryQueue'
import type { UserStateValues } from '../../../shared/accountState'

export interface ChoiceOnAccount<T> {
  /** Settings: use `choice` here at once, and keep it on the account. */
  choose: (choice: T) => void
  /** Resolves once no choice is on its way. */
  sent: () => Promise<void>
  /** Start-up, signed in: a choice still unsent goes first; otherwise the account's is taken here. */
  follow: () => Promise<void>
}

export function choiceOnAccount<K extends 'look' | 'badges', T extends string>(spec: {
  /** Where the account keeps it. */
  key: K
  /** Where the device keeps the choices not on their account yet, as JSON: the account, and its choice. */
  unsentKey: string
  isChoice: (value: unknown) => value is T
  /** What is written to the account for `choice`, and read back from what it holds. */
  body: (choice: T) => UserStateValues[K]
  read: (stored: UserStateValues[K]) => unknown
  /** What this device holds now. */
  onDevice: () => T
  /** Puts `choice` in use on this device, and keeps it there. */
  use: (choice: T) => void
}): ChoiceOnAccount<T> {
  function readUnsent(): Record<string, unknown> {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(spec.unsentKey) ?? '{}')
      return typeof kept === 'object' && kept !== null ? { ...kept } : {}
    } catch {
      return {}
    }
  }

  function unsentOf(account: string): T | null {
    const choice = readUnsent()[account]
    return spec.isChoice(choice) ? choice : null
  }

  function keepUnsent(account: string, choice: T | undefined): void {
    const kept = JSON.stringify({ ...readUnsent(), [account]: choice })
    if (kept === '{}') localStorage.removeItem(spec.unsentKey)
    else localStorage.setItem(spec.unsentKey, kept)
  }

  /** Forgets an older unsent choice, which would undo the newer one at the next start. */
  function dropUnsent(account: string): void {
    try {
      keepUnsent(account, undefined)
    } catch {
      // Blocked altogether: then nothing older can be read either.
    }
  }

  let sending: Promise<void> | null = null

  /** Sends the account's unsent choice, one write at a time, again while it changed meanwhile. */
  function send(account: string): Promise<void> {
    sending ??= (async () => {
      try {
        let choice = unsentOf(account)
        while (choice && accountStateOwner() === account) {
          await writeAccountState(spec.key, spec.body(choice))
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

  return {
    choose(choice) {
      choices++
      spec.use(choice)
      const signedIn = accountStateOwner()
      if (isServerAccount(signedIn)) {
        let kept = true
        try {
          keepUnsent(signedIn, choice)
        } catch {
          // Storage full or blocked: it is sent once, straight away.
          kept = false
          dropUnsent(signedIn)
        }
        if (kept) void send(signedIn)
        else void writeAccountState(spec.key, spec.body(choice)).catch(() => undefined)
        return
      }
      // Opened on trust while nothing answers: it waits for the account last signed in here.
      const trusted = entryQueueOwner()
      try {
        if (trusted) keepUnsent(trusted, choice)
      } catch {
        // Storage full or blocked: it holds on this page only.
        if (trusted) dropUnsent(trusted)
      }
    },
    sent: () => sending ?? Promise.resolve(),
    async follow() {
      const owner = accountStateOwner()
      if (!isServerAccount(owner)) return
      const unsent = unsentOf(owner)
      if (unsent) {
        if (unsent !== spec.onDevice()) spec.use(unsent)
        return send(owner)
      }
      const before = choices
      const stored = (await readAccountState())?.[spec.key]
      if (!stored || stored === UNREADABLE) return
      const choice = spec.read(stored as UserStateValues[K])
      if (!spec.isChoice(choice)) return
      // Signed out, or a choice made here, while the state was on its way.
      if (accountStateOwner() !== owner || choices !== before) return
      if (choice !== spec.onDevice()) spec.use(choice)
    },
  }
}
