/**
 * A loan's payment, on the loan's page, in "Which loan does it pay?" and at its bill: each sentence
 * in English, and no plain word left in the test language. What a press does is held by
 * loanPaymentPicker.test.tsx and loanPaymentPanel.test.tsx. Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  byId,
  draw,
  lines,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  words,
} from '../../../__tests__/scenes'
import { give } from '../../../components/lineForm/testing'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { invalidateEntity } from '../../../core/dataVersions'
import { toasts } from '../../../core/toastStore'
import { BILL_EDITOR } from '../../billsRedesign/billEditor.messages'
import BillEditorLoanRow from '../BillEditorLoanRow'
import { formatsFor } from '../loanCopy'
import { createLoanHistory } from '../loanHistoryApi'
import { LOAN_PAYMENT } from '../loanPayment.messages'
import { BindRefusal, existingBillOf } from '../loanPaymentBinding'
import {
  bankTakesLine,
  boundToast,
  dayMismatchLine,
  dayToUse,
  onManyBillsLine,
  onOtherLoanLine,
  onOtherLoansHistoryLine,
  paymentsSeenLine,
} from '../loanPaymentCopy'
import { LoanPaymentPanel, LoanPaymentStatus } from '../LoanPaymentPanel'
import { LoanPaymentButton, LoanPaymentPicker } from '../LoanPaymentPicker'
import type { LoanPaymentRole } from '../../../../../shared/loanHistory/types'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { BindResult, LoanPaymentSource } from '../loanPaymentBinding'
import type { PaymentCharge } from '../loanPaymentCharges'
import type { PaymentQuestion } from '../loanPaymentLater'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const CAR = { id: 3, name: 'Car loan', profile_id: 1 }
const HOUSE = { id: 4, name: 'Mortgage', profile_id: 1 }
const BILL = {
  id: 90,
  profile_id: 1,
  name: 'House bill',
  loan_id: 4,
  amount: 640,
  due_date: '2026-12-10',
}
const RESULT: BindResult = { billId: 90, linked: 2, leftOut: 0, toCheck: 0, early: 0 }

const here = () => {
  // Written since the scene before: its bills and payments are read again.
  invalidateEntity('bills')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  Element.prototype.scrollIntoView = () => {}
  const flat = { id: 1, name: 'Flat', is_owner: true }
  setProfiles([flat] as never)
  setCurrentProfile(flat as never)
}

type Bind = LoanPaymentSource['bind']
/** "Which loan does it pay?", and what the presses in it do. */
const picker = (
  name: string,
  {
    loans = [CAR, HOUSE],
    bind = async () => RESULT,
    day,
    says = {},
    act = async () => {},
  }: {
    loans?: Answer
    bind?: Bind
    day?: string
    says?: Readonly<Record<string, Answer>>
    act?: () => Promise<unknown>
  } = {}
): Scene => [
  name,
  { 'GET /api/loans': loans, 'GET /api/bills': [BILL], ...says },
  async () => {
    here()
    await draw(() => (
      <LoanPaymentPicker
        source={{
          payee: 'Northwind Bank',
          amount: 640,
          firstDate: '2026-10-09',
          profileId: 1,
          on: day,
          bind,
        }}
        onClose={() => {}}
      />
    ))
    await act()
  },
]
const choose = (at: number) => () => press('loan-payment-choice', at)
const refused = (why: () => string) => () => Promise.reject(new BindRefusal(why))
const QUESTION: PaymentQuestion = {
  ask: {
    dues: [
      { due_date: '2026-10-10', paid: null },
      { due_date: '2026-11-10', paid: { on: '2026-11-12', by: 'loan' } },
      { due_date: '2026-12-10', paid: { on: null, by: 'loan' } },
    ],
    before: true,
  },
}

const paid = (id: number, day: string, amount = 640) => ({
  id,
  occurrence: day,
  paid_date: day,
  transaction_id: id,
  amount,
})
const HISTORY = {
  loan_id: 4,
  today: '2026-12-22',
  due: [],
  next: null,
  linked: [],
  found: [
    {
      transaction_id: 41,
      due_date: '2026-10-10',
      role: 'installment',
      amount: 640,
      charge: {
        date: '2026-10-10',
        amount: 640,
        text: '',
        type: 'expense',
        account_id: null,
        category_id: null,
      },
    },
  ],
  questions: [],
  not_found: [],
  counts: { due: 2, linked: 0, found: 1, asked: 0, not_found: 1 },
}
/** The loan page's section, for a loan whose bank takes it on the 12th. */
const panel = (
  name: string,
  payments: object[],
  act: () => Promise<unknown> = async () => {},
  says: Readonly<Record<string, Answer>> = {}
): Scene => [
  name,
  {
    'GET /api/bills': [BILL],
    'GET /api/bills/90/payments': { payments },
    'GET /api/loans/4/history': HISTORY,
    ...says,
  },
  async () => {
    here()
    const loan = { ...HOUSE, start_date: '2024-01-10', monthly_payment: 650 }
    await draw(() => {
      const history = createLoanHistory(() => loan)
      return (
        <>
          <LoanPaymentPanel
            loan={loan}
            canWrite={true}
            money={formatsFor('EUR').money}
            history={history}
          />
          <LoanPaymentStatus loan={loan} />
        </>
      )
    })
    await act()
  },
]
/** The menu in the bill editor's head, open, for a bill that pays a loan or none. */
const row = (
  name: string,
  loan_id: number | null,
  { unbinds = false, answer = {} }: { unbinds?: boolean; answer?: Answer } = {}
): Scene => [
  name,
  { 'PUT /api/bills/90': answer, 'GET /api/bills': [BILL] },
  async () => {
    here()
    await draw(() => (
      <BillEditorLoanRow
        bill={{ ...BILL, loan_id } as never}
        profileId={1}
        label={BILL_EDITOR.more({ name: BILL.name })}
        onBound={() => {}}
      />
    ))
    await press('bill-editor-more')
    if (unbinds) await press('bill-editor-unbind')
  },
]
const TWELFTH = [paid(1, '2026-10-12'), paid(2, '2026-11-12'), paid(3, '2026-12-12')]
const undo = async () => {
  toasts().at(-1)?.action?.onClick()
  await settle()
}

const SCENES: readonly Scene[] = [
  picker('the loans to pick from'),
  picker('the loans, not read yet', { loans: 'waits' }),
  picker('the loans, not read', { loans: 'breaks' }),
  picker('one payment, by its day', { day: '2026-10-09' }),
  picker('a loan picked, being linked', { bind: () => new Promise(() => {}), act: choose(0) }),
  picker('a loan picked, not linked', {
    bind: () => Promise.reject(new TypeError('Unforeseen')),
    act: choose(0),
  }),
  picker('a loan refused', {
    bind: refused(() => LOAN_PAYMENT.onManyBills(2, { bills: 'BILL-A, BILL-B' })),
    act: choose(0),
  }),
  picker('a payment to say more about', { bind: async () => QUESTION, act: choose(0) }),
  picker('a payment to say more about, being linked', {
    bind: (_, answer) => (answer === undefined ? Promise.resolve(QUESTION) : new Promise(() => {})),
    act: async () => {
      await choose(0)()
      await press('loan-payment-answer')
    },
  }),
  picker('a payment linked, with more to review', {
    act: choose(0),
    says: { 'GET /api/loans/3/history': HISTORY },
  }),
  picker('a payment linked, undone', {
    bind: async () => ({ ...RESULT, linked: 1, runId: 'run' }),
    act: async () => {
      await choose(0)()
      await undo()
    },
  }),
  picker('a payment linked, not undone', {
    bind: async () => ({ ...RESULT, linked: 1, runId: 'run' }),
    act: async () => {
      await choose(0)()
      await undo()
    },
    says: { 'DELETE /api/loans/3/payments/runs/run': 'breaks' },
  }),
  picker('a loan added, its payment not linked', {
    bind: () => Promise.reject(new TypeError('Unforeseen')),
    act: async () => {
      await press('loan-payment-new')
      give(byId('loans-form-name'), 'LOAN-B')
      give(byId('loans-form-principal'), '9000')
      give(byId('loans-form-rate'), '4')
      give(byId('loans-form-term'), '48')
      give(byId('loans-form-start-date'), '2027-01-05')
      one('[data-test-id="loans-modal"] form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      )
      await settle()
    },
    says: { 'POST /api/loans': { id: 5 } },
  }),
  panel('a payment seen on another day', TWELFTH),
  panel('a payment not seen yet', TWELFTH.slice(0, 2)),
  panel('the day moved', TWELFTH, () => press('loan-payment-use-day')),
  panel('the day not moved', TWELFTH, () => press('loan-payment-use-day'), {
    'PUT /api/loans/4': 'breaks',
  }),
  ...(['', 'label'] as const).map((labelClass): Scene => [
    labelClass ? 'the button, drawn as an icon' : 'the button',
    {},
    async () => {
      await draw(() => (
        <LoanPaymentButton source={() => ({}) as LoanPaymentSource} labelClass={labelClass} />
      ))
    },
  ]),
  row('a bill that pays no loan', null),
  row('a bill that pays a loan', 4),
  row('a bill taken off its loan', 4, { unbinds: true }),
  row('a bill not taken off its loan', 4, { unbinds: true, answer: 'breaks' }),
]

setTheStage({ now: new Date(2026, 11, 22, 12) })

/** The day an ordinal ends on, for each of its forms. */
const DAYS = [
  [1, '1st'],
  [2, '2nd'],
  [3, '3rd'],
  [11, '11th'],
  [21, '21st'],
  [22, '22nd'],
  [23, '23rd'],
  [30, '30th'],
] as const

const CHECK = {
  amountDiffers: false,
  bankAmount: 640,
  scheduleAmount: 640,
  dayDiffers: true,
}

describe('the days of a payment', () => {
  it.each(DAYS)('the %i', (day, written) => {
    expect(dayToUse(day)).toBe(`Use the ${written}`)
    expect(dayMismatchLine({ ...CHECK, bankDay: day, scheduleDay: day })).toBe(
      `Your bank takes it on the ${written}. The schedule says the ${written}.`
    )
  })
})

describe('what a payment did', () => {
  const said = (result: Partial<BindResult>) => boundToast('Car loan', { ...RESULT, ...result })
  it.each<[LoanPaymentRole, string]>([
    ['extra', 'Linked to "Car loan" as an extra payment.'],
    ['fee', 'Linked to "Car loan" as a fee.'],
    ['interim', 'Linked to "Car loan" as interim interest.'],
    ['insurance', 'Linked to "Car loan" as insurance.'],
    ['payout', 'Linked to "Car loan" as money paid out.'],
  ])('%s', (role, line) => {
    expect(said({ linked: 1, as: { role, due_date: '2026-12-10' } }).message).toBe(line)
  })

  it.each<[Partial<BindResult>, string]>([
    [{ already: true }, '"Car loan" has this payment already.'],
    [{ as: { role: 'installment', due_date: '2026-12-10' } }, 'Linked to "Car loan" for Dec 2026.'],
    [
      { linked: 0, leftOut: 1 },
      'Nothing new was linked to "Car loan". 1 wasn\'t linked: it\'s on another bill, or its date is paid already.',
    ],
    [
      { linked: 1, leftOut: 2 },
      'Linked 1 payment to "Car loan". 2 weren\'t linked: they\'re on another bill, or their dates are paid already.',
    ],
    [
      { leftOut: 1, early: 1 },
      'Linked 2 payments to "Car loan". 1 pays the next period\'s bill: link it once that period starts.',
    ],
    [
      { leftOut: 2, early: 2 },
      'Linked 2 payments to "Car loan". 2 pay a later period\'s bill: link them once that period starts.',
    ],
    [
      { unclear: 1, taken: 1 },
      'Linked 2 payments to "Car loan". 1 wasn\'t linked: open it to say what it was. 1 is on another bill or loan already.',
    ],
    [
      { unclear: 2, taken: 2 },
      'Linked 2 payments to "Car loan". 2 are on another bill or loan already. 2 weren\'t linked: open each one to say what it was.',
    ],
    [
      { toCheck: 3 },
      'Linked 2 payments to "Car loan". Bills asks about 3 under Payments to check.',
    ],
  ])('%o', (result, line) => {
    expect(said(result).message).toBe(line)
  })

  it('counts what it saw', () => {
    expect(paymentsSeenLine(1, '2026-12-12')).toBe('1 payment seen · last on 12 Dec 2026')
    expect(paymentsSeenLine(3, '2026-12-12')).toBe('3 payments seen · last on 12 Dec 2026')
    expect(bankTakesLine(1240.5)).toBe('Your bank takes 1,240.50 a month.')
  })
})

const toast = async (name: string) => {
  await play(SCENES, name)
  const last = toasts().at(-1)!
  return [last.message, last.also?.label, last.action?.label]
}
const dialog = async (name: string) => {
  await play(SCENES, name)
  return words(one('[role="dialog"]'))
}

describe('in English', () => {
  it('asks which loan it pays', async () => {
    expect(await dialog('the loans to pick from')).toMatchInlineSnapshot(`
      [
        "Which loan does it pay?",
        "Close",
        "Your bank takes 640.00 a month.",
        "Car loan",
        "Mortgage",
        "Linked to House bill already",
        "Add a new loan",
      ]
    `)
  })

  it('names one payment by its amount and day', async () => {
    expect((await dialog('one payment, by its day'))[2]).toBe('640.00 on 9 Oct 2026')
  })

  it.each([
    ['the loans, not read yet', 'Loading your loans.'],
    ['the loans, not read', "Your loans didn't load. Try again."],
    ['a loan picked, being linked', 'Linking…'],
    ['a loan picked, not linked', "Couldn't link the payment to the loan. Try again."],
    [
      'a loan refused',
      'These payments are on 2 bills: BILL-A, BILL-B. Pick the payments of one of them and try again.',
    ],
  ])('says so: %s', async (name, line) => {
    expect(await dialog(name)).toContain(line)
  })

  it('asks what the payment was', async () => {
    expect(await dialog('a payment to say more about')).toMatchInlineSnapshot(`
      [
        "What was it?",
        "Close",
        "Car loan · Your bank takes 640.00 a month.",
        "Payment for Oct 2026",
        "Due 10 Oct 2026",
        "Payment for Nov 2026",
        "Paid 12 Nov 2026",
        "Payment for Dec 2026",
        "Paid another way",
        "Extra payment",
        "Fee",
        "Interim interest",
        "Insurance",
        "Another loan",
      ]
    `)
  })

  it.each([
    [
      'a payment linked, with more to review',
      ['Linked to "Car loan". Its payments show on the Loans page.', undefined, 'Review 1 payment'],
    ],
    ['a payment linked, undone', ['Unlinked it.', undefined, undefined]],
    ['a payment linked, not undone', ["Couldn't undo that. Try again.", undefined, undefined]],
    [
      'a loan added, its payment not linked',
      ['Added "LOAN-B". Couldn\'t link the payment to it. Try again.', undefined, undefined],
    ],
    ['the day moved', ["The schedule's payments are on the 12th now.", undefined, undefined]],
    ['the day not moved', ["Couldn't move the payment day. Try again.", undefined, undefined]],
    [
      'a bill taken off its loan',
      ["It's a plain bill again. Its payments stay on it.", undefined, undefined],
    ],
    [
      'a bill not taken off its loan',
      ["Couldn't take the bill off its loan. Try again.", undefined, undefined],
    ],
  ])('says it in the corner: %s', async (name, said) => {
    expect(await toast(name)).toEqual(said)
  })

  it("says it on the loan's page", async () => {
    await play(SCENES, 'a payment seen on another day')
    expect(words()).toMatchInlineSnapshot(`
      [
        "The payment your bank takes",
        "Paid this month · 12 Dec",
        "Your bank takes 640.00 a month. This schedule expects 650.00. Check the rate or the balance.",
        "Your bank takes it on the 12th. The schedule says the 10th.",
        "Use the 12th",
        "0 of 2 payments linked",
        "Review 1 payment",
        "Paid this month · 12 Dec",
      ]
    `)
    expect(byId('loan-payment-panel').getAttribute('aria-label')).toBe(
      'The payment your bank takes'
    )
  })

  it('says that this month has none yet', async () => {
    await play(SCENES, 'a payment not seen yet')
    expect(lines('[data-test-id="loan-payment-status"]')).toEqual(['Not seen yet', 'Not seen yet'])
  })

  it('offers to take it back at a bill that pays one', async () => {
    await play(SCENES, 'a bill that pays a loan')
    expect(words(one('[role="menu"]'))).toEqual(['Not a loan payment'])
  })

  it('offers it at a bill that pays none', async () => {
    await play(SCENES, 'a bill that pays no loan')
    expect(words(one('[role="menu"]'))).toEqual(['This is a loan payment'])
  })
})

noPlainWordIsLeft(SCENES, [
  'Northwind Bank',
  'Car loan',
  'Mortgage',
  'House bill',
  'BILL-A',
  'LOAN-B',
  'BILL-B',
])

describe('the smaller words around them', () => {
  it.each([
    ['the loans, not read', 'Try again'],
    ['a payment to say more about, being linked', 'Linking…'],
  ])('%s: %s', async (scene, text) => {
    await play(SCENES, scene)
    expect(words()).toContain(text)
  })

  it.each([
    ['the button', [null, null, 'This is a loan payment']],
    // Its words may be hidden there, so it is named too.
    ['the button, drawn as an icon', Array.from({ length: 3 }, () => 'This is a loan payment')],
  ])('%s', async (scene, all) => {
    await play(SCENES, scene)
    const button = byId('loan-payment-action')
    expect([
      button.getAttribute('title'),
      button.getAttribute('aria-label'),
      button.textContent,
    ]).toEqual(all)
  })
})

describe('why a payment is not linked', () => {
  it.each([
    [
      onManyBillsLine(['BILL-A', 'BILL-B', 'BILL-C']),
      'These payments are on 3 bills: BILL-A, BILL-B and BILL-C. Pick the payments of one of them and try again.',
    ],
    [
      onOtherLoanLine('LOAN-B'),
      'These payments pay the bill for "LOAN-B". Pick that loan, or open the bill and choose Not a loan payment first.',
    ],
    [
      onOtherLoansHistoryLine('LOAN-B'),
      'It\'s linked to "LOAN-B" already. Take it back there first.',
    ],
  ])('%#', (line, said) => {
    expect(line).toBe(said)
  })

  it('a bill it is on was not among those read', () => {
    const charge = { id: 5, amount: 640 } as PaymentCharge
    expect(() => existingBillOf([], new Map([[5, 90]]), [charge])).toThrow(
      "Your bills didn't load in full. Try again."
    )
  })
})
