/**
 * What "15" means where a form asks for a day. For what falls due it is the next 15th there is, for what
 * has happened the last one: a purchase put into next month is missing from every figure until then.
 * The reading itself is tested in core/__tests__/typedDate.test.ts; here each form says which way it looks.
 * The bill's, the recurring rule's and the entry's own tests hold theirs.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { asked, type, valueOf } from '../../components/lineForm/testing'
import { createAccountForm } from '../accountForm'
import AccountDialog from '../accountsRedesign/AccountDialog'
import { createGoalForm } from '../goalForm'
import GoalDialog from '../goalsRedesign/GoalDialog'
import { createHoldingForm } from '../holdingForm'
import HousingDialog from '../HousingDialog'
import { createHousingForm } from '../housingForm'
import HoldingDialog from '../portfolioRedesign/HoldingDialog'
import ProfileTransferDialog from '../ProfileTransferDialog'
import { createProfileTransferForm } from '../profileTransferForm'
import type { JSX } from 'solid-js'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-28T10:00:00'))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

const nothing = () => {}

const account = () => {
  const form = createAccountForm({ onSaved: nothing })
  form.open()
  return (
    <AccountDialog
      form={form}
      editing={false}
      homeLoans={[]}
      loanTicked={() => false}
      onToggleLoan={nothing}
      onClose={nothing}
    />
  )
}

const goal = () => {
  const form = createGoalForm({ onSaved: nothing })
  form.open()
  return <GoalDialog form={form} categories={[]} onClose={nothing} />
}

const holding = () => {
  const form = createHoldingForm({ holdings: () => [] })
  form.openNew()
  return <HoldingDialog form={form} />
}

const housing = () => {
  const form = createHousingForm({ onSaved: nothing })
  form.open()
  // It opens on the next 1st, and a day alone is one of the month that stands there.
  form.set('due', '')
  return <HousingDialog form={form} onClose={nothing} />
}

const transfer = () => {
  const form = createProfileTransferForm({
    accounts: () => [],
    nameOf: String,
    onRecorded: nothing,
    onUnsure: nothing,
  })
  form.open()
  return <ProfileTransferDialog form={form} nameOf={String} />
}

const NEXT = '2027-01-15'
const LAST = '2026-12-15'

it.each<[string, () => JSX.Element, string, string]>([
  ['a housing cost', housing, 'Due date', NEXT],
  ['a goal', goal, 'Target date', NEXT],
  ['a purchase of shares', holding, 'Purchase date', LAST],
  ['the balance an account starts with', account, 'Starting date', LAST],
  ['a transfer between two profiles', transfer, 'Date', LAST],
])('%s takes the 15th that makes sense for it', (_, dialog, label, day) => {
  dispose = render(dialog, host)
  // An account asks for it behind a chip.
  host.querySelector<HTMLButtonElement>('[data-test-id="line-add-starting_date"]')?.click()
  const question = asked(host, label)
  type(question, '15')
  expect(valueOf(question)).toBe(day)
})
