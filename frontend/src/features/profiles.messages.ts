/** Making a profile, and renaming one. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Create Profile',
  name: 'Profile Name',
  nameExample: 'Holiday house, Side business...',
  create: 'Create',
  creating: 'Creating…',
  upgrade: 'Upgrade',
  added: 'Added "{name}" to your profiles and switched to it.',
  notCreated: "Couldn't create the profile. Try again.",
  renamed: 'Renamed "{before}" to "{after}".',
  notRenamed: "Couldn't rename the profile. Try again.",
} as const

export type ProfilesMessages = typeof EN
export const PROFILES = /* @__PURE__ */ defineCopy('i18n:profiles', EN)
