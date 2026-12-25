/**
 * How badges are drawn, chosen in Settings, Appearance: on this device (core/badgeView.ts), and on
 * the account under `badges`, the same way as the theme (core/choiceOnAccount.ts).
 */
import { isBadgeView } from '../../../shared/accountStateKeys'
import { readBadgeView, showBadges, storedBadgeView } from './badgeView'
import { choiceOnAccount } from './choiceOnAccount'

const badges = choiceOnAccount({
  key: 'badges',
  unsentKey: 'finance-badges-unsent',
  isChoice: isBadgeView,
  body: (view) => ({ view }),
  read: (stored) => stored.view,
  onDevice: () => storedBadgeView() ?? 'special',
  use: showBadges,
})

/** Settings: draw the badges in `view` here at once, and keep it on the account. */
export const chooseBadges = badges.choose

/** Resolves once no choice is on its way. */
export const badgesSent = badges.sent

/** Start-up, signed in: a choice still unsent goes first; otherwise the account's is taken here. */
export function followAccountBadges(): Promise<void> {
  readBadgeView()
  return badges.follow()
}
