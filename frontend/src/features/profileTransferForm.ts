/**
 * The form that records money moved between two profiles, in Settings' household part
 * (ProfileTransferDialog.tsx draws it): its values, what it checks, the call, and what is said of it.
 *
 * - An account says whose it is, so there are two questions where there were four. The one it goes to is of
 *   another profile and in the same currency, which both runtimes ask for (shared/crossProfileTransfer.ts):
 *   no other is offered.
 * - An answer belongs to the form that sent it. The form can be closed, and opened anew, while it sends, so
 *   a late answer is a notice that names the transfer, and the form open by then stays as it is.
 */
import { createSignal, onCleanup } from 'solid-js'
import { calendarDay, formatDate } from '../../../shared/dateFormat'
import { createForm } from '../components/form'
import { formatCurrency, getLocalCurrency, showToast } from '../core/api'
import { ApiError, plainMessage, WriteUnconfirmedError } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { invalidateForRequest } from '../core/dataVersions'
import { FAILURE } from '../core/failures.messages'
import { getStorageMode } from '../core/storage/storageFactory'
import { readAmount } from '../core/typedNumber'
import { localToday } from '../utils/period'
import { PROFILE_TRANSFER } from './profileTransfer.messages'
import type { CrossProfileTransferRole } from '../../../shared/crossProfileTransfer'
import type { FieldErrors } from '../../../shared/refusal'
import type { Form } from '../components/form'

const PATH = '/api/transfers/cross-profile'
/** How long a notice stays that has a transfer to tell apart, as for any late answer (core/apiFetch.ts). */
const LONG = { durationMs: 12_000 }

/** An account of any profile that a transfer can touch. */
export interface TransferAccount {
  id: number
  name: string
  type: string
  profile_id: number
  balance: number
  currency: string
}

export interface ProfileTransferValues {
  amount: string
  /** The accounts' ids. */
  from: string
  to: string
  role: CrossProfileTransferRole
  date: string
  description: string
}

export type ProfileTransferForm = Form<ProfileTransferValues> & {
  isOpen: () => boolean
  /** Opens it between the first two accounts that money can go between. */
  open: () => void
  close: () => void
  /** The accounts of every profile the person can change. */
  accounts: () => readonly TransferAccount[]
  accountOf: (id: string) => TransferAccount | undefined
  /** The accounts the money can go to from this one. */
  goesTo: (from: TransferAccount | undefined) => TransferAccount[]
  /** Another account to take it from. One the money can't go to from there is changed as well. */
  takeFrom: (id: string) => void
}

export const currencyOf = (account: TransferAccount | undefined): string =>
  account?.currency || getLocalCurrency()

export function createProfileTransferForm(options: {
  /** The accounts of every profile the person can change. */
  accounts: () => readonly TransferAccount[]
  nameOf: (profileId: number) => string
  /** One is recorded: what it changed is read again. */
  onRecorded: () => void
  /** After one that may be recorded or not. */
  onUnsure: () => void
}): ProfileTransferForm {
  const [isOpen, setIsOpen] = createSignal(false)
  /** Goes up as the form is opened or shut, and as the page is left. */
  let time = 0
  onCleanup(() => {
    time += 1
  })

  const accountOf = (id: string) => options.accounts().find((account) => String(account.id) === id)
  const canGo = (from: TransferAccount, to: TransferAccount) =>
    from.profile_id !== to.profile_id && currencyOf(from) === currencyOf(to)
  const goesTo = (from: TransferAccount | undefined) =>
    from === undefined ? [] : options.accounts().filter((to) => canGo(from, to))

  const form = createForm<ProfileTransferValues>({
    initial: {
      amount: '',
      from: '',
      to: '',
      role: 'borrowed',
      date: localToday(),
      description: '',
    },
    check: (values) => {
      const wrong: FieldErrors = {}
      if ((readAmount(values.amount) ?? 0) <= 0) wrong.amount = PROFILE_TRANSFER.amountNeeded
      if (!accountOf(values.from)) wrong.from = PROFILE_TRANSFER.fromNeeded
      if (!accountOf(values.to)) wrong.to = PROFILE_TRANSFER.toNeeded
      if (calendarDay(values.date) === null) {
        wrong.date = PROFILE_TRANSFER.dateNeeded({ day: formatDate(localToday(), 'dayMonth') })
      }
      return wrong
    },
    send: async (values) => {
      const mine = time
      const gone = () => time !== mine
      const from = accountOf(values.from)!
      const to = accountOf(values.to)!
      const amount = readAmount(values.amount)!
      const that = {
        amount: formatCurrency(amount, currencyOf(from)),
        from: options.nameOf(from.profile_id),
        to: options.nameOf(to.profile_id),
      }
      /** In the form that sent it; in a notice once that one is gone. `why` is '' when none was given. */
      const notRecorded = (why: () => string): ApiError => {
        if (gone()) {
          showToast(`${PROFILE_TRANSFER.thatNotRecorded(that)} ${why()}`.trim(), 'error', LONG)
        }
        return new ApiError(0, () => why() || PROFILE_TRANSFER.notRecorded)
      }
      /**
       * It may have gone through. The same press again counts once (core/onceKeys.ts), so the form says
       * `why`; a form that is gone can't be pressed again, and one typed anew counts anew.
       */
      const unconfirmed = (why: () => string): ApiError => {
        if (gone()) showToast(PROFILE_TRANSFER.thatUnconfirmed(that), 'warning', LONG)
        return new ApiError(0, why)
      }

      let res: Response
      let said: { error?: string }
      try {
        res = await apiFetch(PATH, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from_profile_id: from.profile_id,
            from_account_id: from.id,
            to_profile_id: to.profile_id,
            to_account_id: to.id,
            amount,
            date: values.date,
            role: values.role,
            description: values.description.trim(),
          }),
        })
        said = (await res.json().catch(() => ({}))) as { error?: string }
      } catch (error) {
        options.onUnsure()
        const why = () => plainMessage(error, '')
        // No answer: it may have gone through (core/apiFetch.ts).
        throw error instanceof WriteUnconfirmedError ? unconfirmed(why) : notRecorded(why)
      }
      if (!res.ok) {
        // Neither says that nothing was saved. A 5xx can come after the save, from the gateway or from
        // the database; a 409 is about an earlier send of the same transfer, still on its way or lost
        // (worker/src/once.ts). What shows it is read again, as after no answer.
        if (getStorageMode() === 'self-hosted' && (res.status >= 500 || res.status === 409)) {
          invalidateForRequest(PATH, 'POST', true)
          throw unconfirmed(() => said.error || FAILURE.unconfirmedOnce)
        }
        throw notRecorded(() => said.error ?? '')
      }
      showToast(PROFILE_TRANSFER.thatRecorded(that), 'success', gone() ? LONG : undefined)
      options.onRecorded()
    },
    saved: () => {
      close()
    },
    failure: () => PROFILE_TRANSFER.notRecorded,
  })

  const open = () => {
    const from =
      options.accounts().find((account) => goesTo(account).length > 0) ?? options.accounts()[0]
    form.reset({
      amount: '',
      from: String(from?.id ?? ''),
      to: String(goesTo(from)[0]?.id ?? ''),
      role: 'borrowed',
      date: localToday(),
      description: '',
    })
    time += 1
    setIsOpen(true)
  }
  const close = () => {
    time += 1
    form.reset()
    setIsOpen(false)
  }
  const takeFrom = (id: string) => {
    const before = accountOf(form.values.from)
    const from = accountOf(id)
    form.set('from', id)
    const to = accountOf(form.values.to)
    if (from === undefined || (to && canGo(from, to))) return
    // The other way round, where that can be: the two change places.
    const next = before && canGo(from, before) ? before : goesTo(from)[0]
    form.set('to', String(next?.id ?? ''))
  }

  const { accounts } = options
  return Object.assign(form, { isOpen, open, close, accounts, accountOf, goesTo, takeFrom })
}
