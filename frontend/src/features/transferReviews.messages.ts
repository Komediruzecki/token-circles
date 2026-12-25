/** Transfers to check (TransferReviews.tsx). What a decision did is in core/transferReviews.messages.ts. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Transfers to check',
  search: 'Check existing transactions',
  checking: 'Checking...',
  didNotLoad: 'Transfers to check did not load.',
  empty: 'Nothing waiting to check',
  emptyLead: 'Every transfer between your accounts is settled.',
  back: 'Back to Transactions',

  // The four sections, and what the info beside each title says.
  pairs: 'Possible pairs',
  pairsAbout: 'About possible pairs',
  pairsInfo:
    'Two imported rows that may record the same move between your accounts. Linking merges them into one transfer and keeps both source records.',
  cardOrWallet: 'Card or wallet',
  cardOrWalletAbout: 'About card or wallet',
  cardOrWalletInfo:
    'A card top-up booked to one account while another wallet recorded the arrival. Pick which account got the money, or keep both moves separate.',
  otherSide: 'Waiting for the other side',
  otherSideAbout: 'About waiting for the other side',
  otherSideInfo: 'Sub-account moves held out of your totals until the matching statement arrives.',
  atCheck: 'Waiting at a balance check',
  atCheckAbout: 'About waiting at a balance check',
  atCheckInfo:
    'Imported rows dated inside a balance check that counts. Pick what your bank shows now: one figure keeps the check, the other moves it with the rows. Same payment skips a row the app has already.',
  linkAll: 'Link all {n} as suggested',

  // One item: its rows, what they would be as one transfer, and the choices.
  route: '{from} to {to}',
  noAccount: 'No account',
  // In the place of an account's name.
  account: 'Account',
  accountNumber: 'Account #{id}',
  noDescription: 'No description',
  oneTransfer: 'One transfer:',
  asOne: '{from} to {to}, {amount}, {day}',
  asOneArrives: '{from} to {to}, {amount}, {day} (arrives {arrives})',
  oneOrTwo: 'One top-up or two?',
  choose: 'Choose destination:',
  pick: 'Pick which account received {amount} from {account} on {day}.',
  pickYours: 'Pick which account received {amount} from your account on {day}.',
  sameRoute: plural({
    one: 'Do the same for the {n} other like this',
    other: 'Do the same for the {n} others like this',
  }),
  link: 'Link',
  linking: 'Linking...',
  keepApart: 'Keep apart',
  saving: 'Saving...',
  twoMoves: 'Two moves',
  dismissing: 'Dismissing...',

  savedShown: 'Saved. The list shows what changed.',
  transferNotUpdated: "Couldn't update that transfer. Try again.",
  itemNotUpdated: "Couldn't update that item. Try again.",
  topUpNotLinked: "Couldn't link that top-up. Try again.",
  pairsNotLinked: "Couldn't link the suggested pairs. Try again.",
  notSearched: "Couldn't scan existing transactions. Try again.",
  noTopUps: 'No matching top-ups could be linked.',
  noneSuggested: 'No suggested items are ready to link.',

  // Asked before every top-up on a route is decided the same way.
  linkRoute: plural({
    one: 'Link {n} top-up on this route into transfers to {account}.',
    other: 'Link {n} top-ups on this route into transfers to {account}.',
  }),
  linkRouteKeeps: 'Each pair keeps both source records and can be unlinked later.',
  linkRouteTitle: plural({
    one: 'Link {n} top-up to {account}?',
    other: 'Link {n} top-ups to {account}?',
  }),
  linkRouteYes: 'Link {n} to {account}',
  keepRoute: plural({
    one: 'Keep {n} item on this route as separate moves. Future imports will not propose them again.',
    other:
      'Keep {n} items on this route as separate moves. Future imports will not propose them again.',
  }),
  keepRouteTitle: plural({ one: 'Keep apart {n} item?', other: 'Keep apart {n} items?' }),
  keepRouteYes: 'Keep apart {n}',
  dismissRoute: plural({
    one: 'Dismiss {n} item on this route without deciding.',
    other: 'Dismiss {n} items on this route without deciding.',
  }),
  dismissRouteTitle: plural({ one: 'Dismiss {n} item?', other: 'Dismiss {n} items?' }),
  dismissRouteYes: 'Dismiss {n}',

  // Asked before every suggested pair is linked. The first five follow, a line each.
  linkSuggested: plural({
    one: 'This links {n} pair into single transfers, keeping both source records on each transfer.',
    other:
      'This links {n} pairs into single transfers, keeping both source records on each transfer.',
  }),
  linkSuggestedTitle: plural({
    one: 'Link {n} pair as suggested?',
    other: 'Link {n} pairs as suggested?',
  }),
  linkYes: 'Link {n}',
  reviewNumber: 'Review #{id}',
  andMore: 'And {n} more.',
  // {why} is a sentence: why the first of them was not linked.
  skipped: plural({
    one: '{n} item was skipped: {why}',
    other: '{n} items were skipped: {why}',
  }),

  // Asked after a search. {found} is one of the two after it, or both: "2 clear pairs to link and 1 pair
  // to open for review".
  found: 'Found {found} in your existing imported transactions.',
  foundToLink: plural({ one: '{n} clear pair to link', other: '{n} clear pairs to link' }),
  foundToOpen: plural({
    one: '{n} pair to open for review',
    other: '{n} pairs to open for review',
  }),
  willLink: 'Link: {from} to {to}, {amount} ({day})',
  willOpen: 'Review: {from} to {to}, {amount} ({day})',
  linkAndOpen: 'Link and open',
  linkFound: plural({ one: 'Link {n} pair', other: 'Link {n} pairs' }),
  openFound: plural({ one: 'Open {n} pair', other: 'Open {n} pairs' }),
} as const

export type TransfersToCheckMessages = typeof EN
export const TRANSFERS = /* @__PURE__ */ defineCopy('i18n:transfers-to-check', EN)
