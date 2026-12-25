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
 * device can undo it (core/choiceOnAccount.ts).
 */
import { createRoot, createSignal } from 'solid-js'
import { isThemeChoice } from '../../../shared/accountStateKeys'
import { choiceOnAccount } from './choiceOnAccount'
import { storedTheme } from './screenTheme'
import { theme } from './theme'
import type { ThemeChoice } from '../../../shared/accountStateKeys'

const onDevice = (): ThemeChoice => storedTheme() ?? 'device'

const [themeChoice, setThemeChoice] = createRoot(() => createSignal<ThemeChoice>(onDevice()))

/** What is chosen: one of the themes, or `device` for light or dark as the device is set. */
export { themeChoice }

const look = choiceOnAccount({
  key: 'look',
  // The choices that have not reached their account yet.
  unsentKey: 'finance-theme-unsent',
  isChoice: isThemeChoice,
  body: (choice) => ({ theme: choice }),
  read: (stored) => stored.theme,
  onDevice,
  use(choice) {
    if (choice === 'device') theme.followDevice()
    else theme.setTheme(choice)
    setThemeChoice(choice)
  },
})

/** Settings: use `choice` here at once, and keep it on the account. */
export const chooseTheme = look.choose

/** Resolves once no choice is on its way. */
export const themeSent = look.sent

/** Start-up, signed in: a choice still unsent goes first; otherwise the account's is taken here. */
export function followAccountTheme(): Promise<void> {
  setThemeChoice(onDevice())
  return look.follow()
}
