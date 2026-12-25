/** The profiles menu: on the rail (OrbitRail/RailHousehold.tsx) and in the phone's panel (GlobalUtility/ProfilePanel.tsx). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Profiles',
  none: 'No profiles',
  noneInView: 'No profile selected',
  // A profile whose name is blank.
  unnamed: 'Unnamed profile',
  // The rail's chip: the first profile in view, and how many others are.
  andMore: plural({
    one: '{name} and {n} more profile',
    other: '{name} and {n} more profiles',
  }),
  // The phone's button, for the profile that is open.
  open: 'Profile: {name}',
  selected: plural({ one: '{n} of {total} selected', other: '{n} of {total} selected' }),
  include: 'Include {name}',
  setPrimary: 'Set as primary profile',

  // Small tags beside a name.
  primary: 'primary',
  totalsOnly: 'totals only',
  totalsOnlyTip: 'Its owner shares totals and charts only',
  viewOnly: 'view only',
  viewOnlyTip: 'Its owner shares every record to see, none to change',

  create: 'Create profile',
  manageAccount: 'Manage account',
  logIn: 'Login',
  signIn: 'Sign in',
  logOut: 'Logout',
  // Not signed in: whose data is on the screen.
  exampleData: 'Example data',
  thisBrowser: 'This browser only',
} as const

export type ProfileMenuMessages = typeof EN
export const PROFILE_MENU = /* @__PURE__ */ defineCopy('i18n:profile-menu', EN)
