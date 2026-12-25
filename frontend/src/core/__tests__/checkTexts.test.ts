/**
 * What shared/balanceAnchors.ts, checkedPeriod.ts, waitingQuestion.ts and transferLinks.ts say, word for
 * word and in the test language: why a balance check or a decision on a transfer is refused, what a change
 * does to a check, and why a row waits. The rules are held by the tests beside this one.
 */
import { describe, expect, it } from 'vitest'
import {
  ANCHOR_MESSAGES,
  checkAnchorInput,
  checkAnchorList,
  checkChangeMessage,
  checkDriftSettings,
  checkNotYoursMessage,
  checkOpening,
  MAX_ANCHORS_PER_REQUEST,
  planOpening,
} from '../../../../shared/balanceAnchors'
import {
  CHECKED_PERIOD_MESSAGES,
  checkedPeriodReason,
  MAX_CHECKED_PERIOD_IDS,
  readCheckedPeriodRequest,
  waitingAtCheckLine,
  willWaitAtCheckLine,
} from '../../../../shared/checkedPeriod'
import { withLanguage } from '../../../../shared/i18n/testing'
import {
  DEFAULT_LINK_SETTINGS,
  readTransferDecision,
  readTransferSectionDecision,
  TRANSFER_REVIEW_MESSAGES,
  transferReviewReason,
} from '../../../../shared/transferLinks'
import { waitingCheckLine, waitingQuestion } from '../../../../shared/waitingQuestion'
import type { AnchorAccount, AnchorChange, StoredAnchor } from '../../../../shared/balanceAnchors'
import type { TransferReviewReason } from '../../../../shared/transferLinks'

type Read = { ok: true } | { ok: false; fields: object }
const fieldsOf = (read: Read) => (read.ok ? [] : Object.values(read.fields))
const anchor = (as_of_date: string, source = 'manual') => ({ as_of_date, source }) as StoredAnchor
/** An opening on `day`, with a balance known on `on`, for an account with `anchors`. */
const opening = (day: string, on: string, ...anchors: StoredAnchor[]) =>
  fieldsOf(
    planOpening(
      { id: 1 } as AnchorAccount,
      anchors,
      { as_of_date: day, balance: 100, balance_date: on },
      [],
      '2026-12-25T09:00:00Z'
    )
  )
const change = (day: string, by: number) => ({ as_of_date: day, change: by }) as AnchorChange
const reason = (reasons: TransferReviewReason[], days = 2) => [
  transferReviewReason(reasons, {
    ...DEFAULT_LINK_SETTINGS,
    linkWindowDays: days,
    reviewWindowDays: days,
    autoLinkFrom: '2026-10-14',
  }),
]
const at = (as_of_date: string) => [{ account_id: 10, as_of_date }]
const wait = (rows: number, account: string | null) => ({
  rows,
  as_of_date: '2026-10-14',
  account,
})
const money = (amount: number) => `EUR ${amount}`
const move = { as_of_date: '2026-10-12', from: 240, to: 176 }

type Says = readonly [string, () => unknown[], string[]]
/** What each screen calls the rows that will wait. */
const willWait = (many: 'rows' | 'entries' | 'transactions', single: string): Says => [
  `how many ${many} will wait`,
  () => [
    willWaitAtCheckLine(wait(1, null), many),
    willWaitAtCheckLine(wait(2, null), many),
    willWaitAtCheckLine(wait(1, 'Pia'), many),
    willWaitAtCheckLine(wait(2, 'Pia'), many),
  ],
  [
    `1 ${single} will wait at your 14 Oct 2026 check, for you to import or skip.`,
    `2 ${many} will wait at your 14 Oct 2026 check, for you to import or skip.`,
    `1 ${single} will wait at your 14 Oct 2026 check on Pia, for you to import or skip.`,
    `2 ${many} will wait at your 14 Oct 2026 check on Pia, for you to import or skip.`,
  ],
]

const SAYS: readonly Says[] = [
  [
    'a balance check that is refused',
    () =>
      fieldsOf(
        checkAnchorInput({
          as_of_date: '2026-13-40',
          balance: 'x',
          holds: -1,
          note: 5,
          source: 'me',
          currency: 'euro',
        })
      ),
    [
      'Enter the day as a real date, written like 2026-10-14.',
      'Enter the balance as a number, like 1250.00.',
      'Enter the holds as an amount of 0 or more, like 25.00, or leave them blank.',
      'Write the note as text.',
      'Choose you, statement or bank_api as the source.',
      'Use a three-letter currency code, like EUR.',
    ],
  ],
  [
    'no balance in the list',
    () => fieldsOf(checkAnchorList({ anchors: [] })),
    [`Send between 1 and ${MAX_ANCHORS_PER_REQUEST} balances.`],
  ],
  [
    'an opening that is refused',
    () => fieldsOf(checkOpening({ as_of_date: 'x', balance: 'x', balance_date: 'x' })),
    [
      'Enter the day as a real date, written like 2026-10-14.',
      'Enter the balance as a number, like 1250.00.',
      'Enter the day as a real date, written like 2026-10-14.',
    ],
  ],
  [
    'an opening that does not fit its account',
    () => [
      ...fieldsOf(
        checkOpening({ as_of_date: '2026-03-02', balance: 1, balance_date: '2026-03-01' })
      ),
      ...opening('2026-01-01', '2026-01-01', anchor('2026-01-01', 'migrated')),
      ...opening('2026-01-01', '2026-01-01'),
      ...opening('2026-03-01', '2026-03-01', anchor('2026-03-01')),
      ...opening('2026-01-01', '2026-03-02', anchor('2026-03-01')),
    ],
    [
      'Give the balance for the opening day or a later one, up to its first balance check.',
      'This account already has an opening balance.',
      'Enter a balance check first: the opening balance comes before it.',
      'The account has to open before its first balance check.',
      'Give the balance for the opening day or a later one, up to its first balance check.',
    ],
  ],
  [
    'the settings of the drift',
    () => fieldsOf(checkDriftSettings({ drift_tolerance: 'x', drift_check: 'x' })),
    [
      'Enter the tolerance as an amount of 0 or more, like 0.01, or leave it blank.',
      'Turn the drift check on (1) or off (0).',
    ],
  ],
  [
    'what only the account can tell',
    () => [
      ANCHOR_MESSAGES.tolerance,
      ANCHOR_MESSAGES.driftCheck,
      ANCHOR_MESSAGES.migrated,
      ANCHOR_MESSAGES.dayTaken,
      ANCHOR_MESSAGES.notFound,
      ANCHOR_MESSAGES.followsCheck,
      ANCHOR_MESSAGES.openingTaken,
      ANCHOR_MESSAGES.openingNoCheck,
      ANCHOR_MESSAGES.openingDay,
      ANCHOR_MESSAGES.openingBalanceDay,
    ],
    [
      'Enter the tolerance as an amount of 0 or more, like 0.01, or leave it blank.',
      'Turn the drift check on (1) or off (0).',
      'The opening balance is set from your starting balance and cannot be accepted.',
      'This account already has a balance for that day. Change that one instead.',
      'This account has no balance check with that id.',
      "This account's balance follows its latest balance check, so it can't be typed here. Enter today's balance instead.",
      'This account already has an opening balance.',
      'Enter a balance check first: the opening balance comes before it.',
      'The account has to open before its first balance check.',
      'Give the balance for the opening day or a later one, up to its first balance check.',
    ],
  ],
  [
    'a change that reaches a check',
    () => [
      checkChangeMessage([]),
      checkChangeMessage([change('2026-11-30', -12.4)]),
      checkChangeMessage([change('2026-11-30', 1234.5), change('2026-12-31', 1)]),
      checkChangeMessage([
        change('2026-11-30', 5),
        change('2026-12-15', 1),
        change('2026-12-31', 1),
      ]),
    ],
    [
      'This changes a balance check. Change it anyway?',
      'This changes your 30 Nov 2026 check by 12.40. Change it anyway?',
      'This changes your 30 Nov 2026 check by 1234.50 and 1 more. Change it anyway?',
      'This changes your 30 Nov 2026 check by 5.00 and 2 more. Change it anyway?',
    ],
  ],
  [
    'a check that cannot move',
    () =>
      ['migrated', 'bank_api', 'statement'].map((source) =>
        checkNotYoursMessage({ as_of_date: '2026-11-30', source })
      ),
    [
      "This account's count starts again at its opening balance on 30 Nov 2026, so its checks can't move with rows from before. Import them with the checks kept as they are.",
      "Your 30 Nov 2026 check came from your bank, so it can't move with the rows. Import them with the check kept as it is.",
      "Your 30 Nov 2026 check came from a statement, so it can't move with the rows. Import them with the check kept as it is.",
    ],
  ],

  [
    'a request for the waiting rows that is refused',
    () => [
      ...fieldsOf(readCheckedPeriodRequest({})),
      ...fieldsOf(readCheckedPeriodRequest({ ids: [] })),
      ...fieldsOf(readCheckedPeriodRequest({ account_id: 'x' })),
      ...fieldsOf(readCheckedPeriodRequest({ account_id: 1, as_of_date: 'x' })),
      ...fieldsOf(readCheckedPeriodRequest({ ids: [1], check: 'x' })),
      CHECKED_PERIOD_MESSAGES.notFound({ id: 5 }),
      CHECKED_PERIOD_MESSAGES.notOpen({ id: 5 }),
      CHECKED_PERIOD_MESSAGES.decideHere,
    ],
    [
      'Name the rows by id, or give an account_id, with an as_of_date for one check.',
      `Send between 1 and ${MAX_CHECKED_PERIOD_IDS} ids, each a whole number.`,
      'Give the account as its id, a whole number.',
      'Give the check day as a real date, written like 2026-10-14, with its account_id.',
      "Send check as 'keep' or 'move', or leave it out to keep the checks.",
      'No row waits at a balance check with id 5.',
      'Row 5 no longer waits at a balance check.',
      'This row waits at a balance check: choose Import anyway or Skip for it, not a transfer decision.',
    ],
  ],
  [
    'why a row waits',
    () => [
      checkedPeriodReason([], () => null),
      checkedPeriodReason(at('2026-10-14'), () => null),
      checkedPeriodReason(at('2026-10-14'), () => 'Pia'),
    ],
    [
      'This row is dated inside a balance check, so importing it would change it.',
      'This row is dated inside your 14 Oct 2026 check, so importing it would change that check.',
      'This row is dated inside your 14 Oct 2026 check on Pia, so importing it would change that check.',
    ],
  ],
  [
    'how many wait',
    () => [
      waitingAtCheckLine(1, '2026-10-14', null),
      waitingAtCheckLine(2, '2026-10-14', null),
      waitingAtCheckLine(1, '2026-10-14', 'Pia'),
      waitingAtCheckLine(3, '2026-10-14', 'Pia'),
    ],
    [
      '1 row waits at your 14 Oct 2026 check.',
      '2 rows wait at your 14 Oct 2026 check.',
      '1 row waits at your 14 Oct 2026 check on Pia.',
      '3 rows wait at your 14 Oct 2026 check on Pia.',
    ],
  ],
  willWait('rows', 'row'),
  willWait('entries', 'entry'),
  willWait('transactions', 'transaction'),
  [
    'the question over the rows',
    () => [
      waitingQuestion('cash'),
      waitingQuestion('giro'),
      waitingCheckLine(move, 'move', money, '2026-12-25'),
      waitingCheckLine(move, 'keep', money, '2027-01-02'),
    ],
    [
      'How much is in it now?',
      'What does your bank show now?',
      '12 Oct check EUR 240 → EUR 176',
      '12 Oct 2026 check stays EUR 240',
    ],
  ],

  [
    'why two rows were not linked',
    () => [
      ...reason(['ambiguous']),
      ...reason(['late'], 1),
      ...reason(['late'], 3),
      ...reason(['shared_category']),
      ...reason(['before_auto_link']),
      ...reason(['card_wallet']),
      ...reason(['sub_account'], 1),
      ...reason(['sub_account'], 7),
      ...reason(['previously_dismissed']),
      TRANSFER_REVIEW_MESSAGES.lookLikeOne,
      ...reason(['late', 'shared_category']),
    ],
    [
      'One of the rows could pair with another row too, so which pair is the move is a guess.',
      'The rows are more than 1 day apart, so they do not link on their own.',
      'The rows are more than 3 days apart, so they do not link on their own.',
      'The rows count as spending or income now: linking the pair takes them out of your totals.',
      'The rows are dated before 2026-10-14, the day pairs start linking on their own.',
      'The bank booked the money to one account, and another account recorded it arriving. Pick the account that got it.',
      'This row moves money to or from a sub-account you have no account for, and no move within 1 day pairs with it. Import the statement with the move that funded it, or add an account for the sub-account.',
      'This row moves money to or from a sub-account you have no account for, and no move within 7 days pairs with it. Import the statement with the move that funded it, or add an account for the sub-account.',
      'You dismissed this pair earlier, and one of its rows changed since then, so it did not link on its own.',
      'Both rows look like one move between your accounts. Review and link them into one transfer, or keep them apart.',
      'The rows are more than 2 days apart, so they do not link on their own. The rows count as spending or income now: linking the pair takes them out of your totals.',
    ],
  ],
  [
    'a decision that is refused',
    () => [
      ...Object.values(readTransferDecision({ action: 'x' })),
      ...Object.values(readTransferDecision({ action: 'link', to: 'x' })),
      ...Object.values(readTransferSectionDecision({ kind: 'x', action: 'link' })),
      ...Object.values(readTransferSectionDecision({ kind: 'pair', action: 'x' })),
      ...(
        [
          'notFound',
          'notOpen',
          'rowsGone',
          'pickAccount',
          'waiting',
          'notLinked',
          'transactionNotFound',
          'unreadable',
          'accountGone',
        ] as const
      ).map((why) => TRANSFER_REVIEW_MESSAGES[why]({ id: 5 })),
    ],
    [
      'Send action "link", "keep_apart" or "dismiss".',
      'Send "to" as the id of the account that got the money.',
      'Send kind "pair" or "card_wallet": the section to decide.',
      'Send action "link", "keep_apart" or "dismiss".',
      'This profile has no transfer to check with id 5.',
      'Transfer to check 5 is decided already.',
      'A row of transfer to check 5 is no longer in the app, so it cannot be linked.',
      'Transfer to check 5 needs "to": the account the money reached, one of the two it names.',
      'Transfer to check 5 has one row, waiting for the move that funded it. Import the statement with that move and the import links them, or keep it apart or dismiss it.',
      'Transaction 5 has fewer than two sources, so there is nothing to unlink.',
      'This profile has no transaction 5.',
      'The second row of transaction 5 no longer reads as a row with the rules of today, so it cannot be split off.',
      'The second row of transaction 5 names an account that is no longer in the app, so it cannot be split off.',
    ],
  ],
]

describe('what the balance checks and the transfers to check say', () => {
  it.each(SAYS)('%s', (_name, says, english) => {
    expect(says()).toEqual(english)
  })

  it.each(SAYS)('%s, in the test language', (_name, says) => {
    for (const sentence of withLanguage('en-XA', says)) expect(sentence).toMatch(/^⟦.*⟧$/)
  })
})
