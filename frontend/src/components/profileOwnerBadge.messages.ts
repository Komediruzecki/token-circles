/** The badge that says whose row it is, where several profiles are open (ProfileOwnerBadge.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  another: 'Another profile',
  belongsTo: 'Belongs to {name}',
} as const

export type ProfileOwnerBadgeMessages = typeof EN
export const OWNER_BADGE = /* @__PURE__ */ defineCopy('i18n:profileOwnerBadge', EN)
