/**
 * Adding a bill or a subscription, and changing one: a form on a line (components/lineForm). The Bills
 * page opens it to add or edit, and the Dashboard's Upcoming card opens it on a row to edit that bill.
 * Each owner keeps the form (createBillForm) and whether it is open; this component draws it.
 *
 * Its categories have "New" as the last of them: a name, and the bill has it.
 *
 * Editing a bill whose latest payment this app recorded, the dialog says when it was paid and
 * offers Mark unpaid, which undoes that payment (billPayment.ts): the later way back from Mark
 * paid, after its toast has gone. Not on a profile the person may not change.
 *
 * The bill can be another profile's: with several profiles selected, the lists that open it show
 * every selected profile's bills. The dialog then says whose it is, reads it there, and its save
 * and Mark unpaid go there (`profileId`), never to the active profile.
 */
import { createResource, createSignal, lazy, Show } from 'solid-js'
import { shortSymbol } from '../../../../shared/i18n/format'
import {
  AmountMark,
  CategoryMark,
  ChoiceLine,
  DateLine,
  FactLine,
  FormDialog,
  KindTrack,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import { answered } from '../../core/answered'
import { apiGet, apiPost, formatDate, getLocalCurrency } from '../../core/api'
import { ApiError } from '../../core/apiError'
import { entityVersion, invalidateEntity } from '../../core/dataVersions'
import { rowIsReadOnly } from '../../core/profileAccess'
import { WORDS } from '../../core/words.messages'
import { farDateWarning } from '../billDue'
import { hasUndoablePayment, undoBillPayment } from '../billPayment'
import { createFreeAlternatives } from '../freeAlternatives/createFreeAlternatives'
import FreeAlternativesInSheet from '../freeAlternatives/FreeAlternativesInSheet'
import FreeAlternativesRow from '../freeAlternatives/FreeAlternativesRow'
import { LoanLazyPart } from '../loans/LoanLazyPart'
import { makeCategory } from '../newCategory'
import { BILL_EDITOR } from './billEditor.messages'
import styles from './BillEditorDialog.module.css'
import { payeeWordsOff, payeeWordsOffLine } from './PayeeWordsOff'
import type { BillForm, BillKind } from '../billForm'
import type { BillPaymentFields } from '../billPayment'
import type { SubscriptionInSheet } from '../freeAlternatives/createFreeAlternatives'

/** A category the dialog offers. */
export interface BillEditorCategory {
  id: number
  name: string
  icon?: string | null
}

export interface BillEditorDialogProps {
  /** Whether the bill dialog is open. */
  open: boolean
  form: BillForm
  /** True when the dialog edits a saved bill, false when it adds one. */
  editing: boolean
  /** The categories the bill can take: its own profile's. */
  categories: readonly BillEditorCategory[]
  onClose: () => void
  /** The saved bill an edit opened, read for its latest payment. Omit when adding. */
  billId?: number | null
  /** The profile that owns the bill an edit opened: where it is read and its changes go. */
  profileId?: number | null
  /** Say whose bill it is: the person has more than one profile in view. */
  showOwner?: boolean
  /**
   * The subscription as saved, for its free alternatives. The Dashboard's editor passes it; on
   * Bills the drawer the editor opens from has them already.
   */
  subscription?: SubscriptionInSheet | null
}

type BillPayment = BillPaymentFields & {
  id: number
  name: string
  payee_pattern?: string | null
  payee_words_inert?: boolean | number | null
}

/** The saved bill as GET /api/bills/:id answers it, as far as a loan payment reads it. */
type SavedBill = BillPayment & {
  amount: number
  due_date?: string | null
  day_of_month?: number | null
  account_id?: number | null
  payee_pattern?: string | null
  loan_id?: number | null
}

// The menu with the loan payment, on demand: the editor's chunk names none of that code. Its chunk comes
// with the install (SHELL_CHUNKS); one that does not load draws nothing (LoanLazyPart).
const BillEditorLoanRow = lazy(() => import('../loans/BillEditorLoanRow'))

const REPEATS = ['weekly', 'biweekly', 'monthly', 'yearly'] as const

/** How often it falls due, in one word each. One saved as something else keeps its own. */
function repeats(stored: string) {
  const words: Readonly<Record<string, string>> = {
    daily: BILL_EDITOR.daily,
    weekly: BILL_EDITOR.weekly,
    biweekly: BILL_EDITOR.biweekly,
    monthly: BILL_EDITOR.monthly,
    yearly: BILL_EDITOR.yearly,
  }
  const offered: readonly string[] = REPEATS
  const all = stored === '' || offered.includes(stored) ? offered : [stored, ...offered]
  return all.map((value) => ({ value, label: words[value] ?? value }))
}

export default function BillEditorDialog(props: BillEditorDialogProps) {
  // The bill as saved, for its latest payment: read when an edit opens, and again after any bills
  // write (an undo here, a payment elsewhere), in the profile that owns it, where a save goes.
  const [saved] = createResource(
    () =>
      props.open &&
      props.editing &&
      typeof props.billId === 'number' &&
      !rowIsReadOnly(props.profileId)
        ? `${props.billId}|${props.profileId ?? ''}|${entityVersion('bills')}`
        : false,
    async () =>
      apiGet<SavedBill>(`/api/bills/${props.billId}`, 'active', {
        profileId: props.profileId,
      }).catch(() => null)
  )
  /** The saved bill so far, without suspending the page behind the editor (core/answered.ts). */
  const readBill = () => answered(saved)
  const payment = () => {
    const bill = readBill()
    return bill && bill.id === props.billId && hasUndoablePayment(bill) && bill.last_paid_date
      ? bill
      : null
  }
  /** The saved bill an edit opened, in a profile the person may change. */
  const savedBill = () => {
    const bill = readBill()
    return bill && bill.id === props.billId && typeof props.profileId === 'number' ? bill : null
  }
  const alternatives = createFreeAlternatives(() => props.subscription ?? null)
  const [undoing, setUndoing] = createSignal(false)
  const markUnpaid = async (bill: BillPayment) => {
    if (undoing() || rowIsReadOnly(props.profileId)) return
    setUndoing(true)
    try {
      await undoBillPayment({ id: bill.id, name: bill.name, profile_id: props.profileId })
    } finally {
      setUndoing(false)
    }
  }
  /**
   * The payee words the saved bill goes by, learned from a charge linked to it or from the
   * subscription scan's "Link to": only charges with these words pay it. Forgetting them lets
   * its name find its charges again, and undoes a link that taught it the wrong payee, with the
   * payments the matcher made from those words.
   */
  const learned = () => {
    const bill = readBill()
    const words = bill && bill.id === props.billId ? (bill.payee_pattern ?? '').trim() : ''
    return words === '' ? null : words
  }
  const [forgetting, setForgetting] = createSignal(false)
  const [forgetError, setForgetError] = createSignal<string | null>(null)
  const forgetPayee = async () => {
    if (forgetting() || rowIsReadOnly(props.profileId) || typeof props.billId !== 'number') return
    setForgetting(true)
    setForgetError(null)
    try {
      // The runtime takes back, with the words, the payments only they made (forget-payee).
      await apiPost(
        `/api/bills/${String(props.billId)}/forget-payee`,
        {},
        { profileId: props.profileId }
      )
      invalidateEntity('bills')
    } catch (err) {
      const words = err instanceof ApiError && err.status !== 0 ? err.message : ''
      setForgetError(words || BILL_EDITOR.forgetFailed)
    } finally {
      setForgetting(false)
    }
  }
  /** A date more than one period ahead is questioned under the field (billDue.ts), not refused. */
  const dateWarning = () =>
    farDateWarning(props.form.values.due_date, props.form.values.frequency, props.form.values.type)

  const values = () => props.form.values
  const title = () => {
    if (values().type === 'subscription')
      return props.editing ? BILL_EDITOR.editSubscription : BILL_EDITOR.addSubscription
    return props.editing ? BILL_EDITOR.editBill : BILL_EDITOR.addBill
  }
  /** Where a category made here goes: to the profile of the bill it is for. */
  const newCategory = (name: string) => makeCategory(name, 'expense', props.profileId)

  return (
    <Show when={props.open}>
      <FormDialog
        form={props.form}
        title={title()}
        titleId="bill-modal-heading"
        titleTestId="bill-modal-title"
        testId="bill-modal"
        noticeTestId="bill-form-notice"
        labelledBy={alternatives.labelledBy('bill-modal-heading')}
        closeLabel={BILL_EDITOR.close}
        steady
        onClose={props.onClose}
        onEscape={() => {
          if (alternatives.shown()) alternatives.back()
          else props.onClose()
        }}
        ref={(el) => {
          alternatives.holdSheet(el)
        }}
        submit={props.editing ? WORDS.save : WORDS.add}
        savingLabel={props.editing ? undefined : WORDS.adding}
        submitTestId="bill-form-submit"
        beside={
          <Show when={props.editing && props.showOwner}>
            <ProfileOwnerBadge profileId={props.profileId} testId="bill-modal-owner" />
          </Show>
        }
        menu={
          // A saved bill the bank takes for a loan: made into the loan's payment, or back, in the
          // bill's own profile.
          <Show when={savedBill()}>
            {(bill) => (
              <LoanLazyPart>
                <BillEditorLoanRow
                  bill={bill()}
                  profileId={props.profileId ?? 0}
                  label={BILL_EDITOR.more({ name: bill().name })}
                  onBound={() => {
                    // Saved as a bill, which the form says too, so Save keeps it one.
                    props.form.set('type', 'bill')
                  }}
                />
              </LoanLazyPart>
            )}
          </Show>
        }
        within={(content) => (
          <FreeAlternativesInSheet
            alternatives={alternatives}
            name={props.subscription?.name ?? ''}
            listClass={styles.alternatives}
            onClose={props.onClose}
          >
            {content()}
          </FreeAlternativesInSheet>
        )}
      >
        <KindTrack
          form={props.form}
          name="type"
          label={BILL_EDITOR.kind}
          testId="bill-form-type"
          kinds={[
            { value: 'bill', label: BILL_EDITOR.bill },
            { value: 'subscription', label: BILL_EDITOR.subscription },
          ]}
          value={values().type}
          onChoose={(kind: BillKind) => props.form.set('type', kind)}
        />
        <LineForm start={!props.editing}>
          <TextLine
            form={props.form}
            name="name"
            label={BILL_EDITOR.name}
            icon={<LineIcon name="name" />}
            look="title"
            testId="bill-form-name"
            value={values().name}
            onInput={(value) => props.form.set('name', value)}
          />
          <TextLine
            form={props.form}
            name="amount"
            label={BILL_EDITOR.amount}
            icon={<AmountMark currency={getLocalCurrency()} />}
            look="amount"
            sign={shortSymbol(getLocalCurrency())}
            testId="bill-form-amount"
            value={values().amount}
            onInput={(value) => props.form.set('amount', value)}
          />
          <ChoiceLine
            form={props.form}
            name="frequency"
            label={BILL_EDITOR.repeats}
            icon={<LineIcon name="repeat" />}
            look="track"
            testId="bill-form-frequency"
            choices={repeats(values().frequency)}
            value={values().frequency}
            onInput={(value) => props.form.set('frequency', value)}
          />
          <DateLine
            form={props.form}
            name="due_date"
            label={BILL_EDITOR.due}
            icon={<LineIcon name="date" />}
            looks="ahead"
            everyMonth={values().frequency === 'monthly'}
            hint={dateWarning() ?? undefined}
            testId="bill-form-date"
            value={values().due_date}
            onInput={(value) => props.form.set('due_date', value)}
          />
          <ChoiceLine
            form={props.form}
            name="category_id"
            label={BILL_EDITOR.category}
            icon={<LineIcon name="category" />}
            look="rounds"
            // Asked of a new one. A saved one without it is not asked again.
            optional={props.editing}
            required={false}
            none
            testId="bill-form-category"
            choices={props.categories.map((category) => ({
              value: String(category.id),
              label: category.name,
              icon: () => <CategoryMark name={category.name} icon={category.icon} />,
            }))}
            add={{
              ask: BILL_EDITOR.newCategory,
              make: newCategory,
              testId: 'bill-form-category-new',
            }}
            value={values().category_id}
            onInput={(value) => props.form.set('category_id', value)}
          />
          <SwitchLine
            name="autopay"
            label={BILL_EDITOR.autopay}
            icon={<LineIcon name="automatic" />}
            info={BILL_EDITOR.autopayInfo}
            testId="bill-form-autopay"
            on={values().autopay}
            onChange={(on) => props.form.set('autopay', on)}
          />
          <Show when={payment()}>
            {(bill) => (
              <FactLine
                name="paid"
                icon={<LineIcon name="check" />}
                testId="bill-editor-payment"
                action={{
                  label: undoing() ? BILL_EDITOR.undoing : BILL_EDITOR.markUnpaid,
                  testId: 'bill-editor-mark-unpaid',
                  busy: undoing(),
                  run: () => void markUnpaid(bill()),
                }}
              >
                {BILL_EDITOR.paid({ date: formatDate(bill().last_paid_date!) })}
              </FactLine>
            )}
          </Show>
          <Show when={learned()}>
            {(words) => (
              <FactLine
                name="payee"
                icon={<LineIcon name="payee" />}
                testId="bill-editor-payee"
                action={{
                  label: forgetting() ? BILL_EDITOR.forgetting : BILL_EDITOR.forgetPayee,
                  testId: 'bill-editor-forget-payee',
                  busy: forgetting(),
                  disabled: rowIsReadOnly(props.profileId),
                  run: () => void forgetPayee(),
                }}
                failed={forgetError()}
                failedTestId="bill-editor-forget-error"
              >
                {readBill() && payeeWordsOff(readBill()!)
                  ? payeeWordsOffLine(words())
                  : BILL_EDITOR.payee({ words: words() })}
              </FactLine>
            )}
          </Show>
          <Show when={(savedBill()?.loan_id ?? null) !== null}>
            <FactLine name="loan" icon={<LineIcon name="loan" />} testId="bill-editor-loan-badge">
              {BILL_EDITOR.loanPayment}
            </FactLine>
          </Show>
        </LineForm>
        <FreeAlternativesRow alternatives={alternatives} />
      </FormDialog>
    </Show>
  )
}
