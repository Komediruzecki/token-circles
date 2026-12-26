/**
 * The Costs tab's two forms: an insurance policy and a one-off fee, each added or changed in a dialog of its
 * own (LoanCostDialogs.tsx). Their values, the body each sends, the check each runs before sending (the one
 * both runtimes run, shared/loanCostSchema.ts) and the toast that says it worked. A change checks only what
 * it changes, as the runtimes do.
 */
import { createSignal } from 'solid-js'
import {
  checkFeeCreate,
  checkFeeEdit,
  checkInsuranceCreate,
  checkInsuranceEdit,
} from '../../../../shared/loanCostSchema'
import { fieldErrorsOf } from '../../../../shared/refusal'
import { createForm } from '../../components/form'
import { apiPost, apiPut, showToast } from '../../core/api'
import { sentAmount, typedAmount, writeAmount } from '../../core/typedNumber'
import { LOAN_COSTS_TAB } from './loanCostsTab.messages'
import type { Checked } from '../../../../shared/refusal'
import type { Form } from '../../components/form'

/** A policy as the page holds a saved one. */
export interface SavedPolicy {
  id: number
  name: string
  yearly_amount: number
  renewal_date: string
  until_loan_end: number
}

/** A fee as the page holds a saved one. */
export interface SavedFee {
  id: number
  date: string
  amount: number
  note: string
}

export interface PolicyValues {
  name: string
  yearly_amount: string
  /** YYYY-MM-DD. */
  renewal_date: string
  until_loan_end: boolean
}

export interface FeeValues {
  date: string
  amount: string
  note: string
}

export const BLANK_POLICY: PolicyValues = {
  name: '',
  yearly_amount: '',
  renewal_date: '',
  until_loan_end: true,
}

export const BLANK_FEE: FeeValues = { date: '', amount: '', note: '' }

export function policyBody(
  values: PolicyValues,
  saved: { yearly_amount: number } | null = null
): Record<string, unknown> {
  return {
    name: values.name,
    yearly_amount: sentAmount(values.yearly_amount, saved?.yearly_amount),
    renewal_date: values.renewal_date,
    until_loan_end: values.until_loan_end ? 1 : 0,
  }
}

export function feeBody(
  values: FeeValues,
  saved: { amount: number } | null = null
): Record<string, unknown> {
  return { date: values.date, amount: sentAmount(values.amount, saved?.amount), note: values.note }
}

export type CostForm<V extends object, S> = Form<V> & {
  isOpen: () => boolean
  /** Opens on a new one, holding what is known of it already. */
  start: (known?: Partial<V>) => void
  /** Opens on `saved`, to change it. */
  open: (saved: S) => void
  close: () => void
  /** The saved one being changed, or null while adding. */
  editing: () => S | null
}

interface Options {
  loanId: () => number
  loanName: () => string
  money: (amount: number) => string
}

/** Shared by both forms: add, or change the one opened. A save closes it. */
function costForm<V extends object, S extends { id: number }>(
  options: Options & {
    path: string
    blank: V
    valuesOf: (saved: S) => V
    body: (values: V, saved: S | null) => Record<string, unknown>
    checkCreate: (body: unknown) => Checked<object>
    checkEdit: (body: unknown, stored: object) => Checked<object>
    added: (values: V) => string
    changed: (values: V) => string
    failure: () => string
  }
): CostForm<V, S> {
  const [editing, setEditing] = createSignal<S | null>(null)
  const [isOpen, setOpen] = createSignal(false)
  const form = createForm<V>({
    initial: options.blank,
    check: (values) => {
      const saved = editing()
      const body = options.body(values, saved)
      return fieldErrorsOf(saved ? options.checkEdit(body, saved) : options.checkCreate(body))
    },
    send: async (values) => {
      const base = `/api/loans/${options.loanId()}/${options.path}`
      const saved = editing()
      const body = options.body(values, saved)
      if (saved) {
        await apiPut(`${base}/${saved.id}`, body)
        showToast(options.changed(values), 'success')
        return
      }
      await apiPost(base, body)
      showToast(options.added(values), 'success')
    },
    saved: () => {
      close()
    },
    failure: options.failure,
  })
  const close = () => {
    setOpen(false)
    setEditing(null)
    form.reset(options.blank)
  }
  return Object.assign(form, {
    isOpen,
    start: (known: Partial<V> = {}) => {
      setEditing(null)
      form.reset({ ...options.blank, ...known })
      setOpen(true)
    },
    open: (saved: S) => {
      setEditing(() => saved)
      form.reset(options.valuesOf(saved))
      setOpen(true)
    },
    close,
    editing,
  })
}

export function createPolicyForm(options: Options): CostForm<PolicyValues, SavedPolicy> {
  return costForm<PolicyValues, SavedPolicy>({
    ...options,
    path: 'insurances',
    blank: BLANK_POLICY,
    valuesOf: (saved) => ({
      name: saved.name,
      yearly_amount: writeAmount(saved.yearly_amount),
      renewal_date: saved.renewal_date,
      until_loan_end: saved.until_loan_end === 1,
    }),
    body: policyBody,
    checkCreate: checkInsuranceCreate,
    checkEdit: checkInsuranceEdit,
    added: (values) =>
      LOAN_COSTS_TAB.policyAdded({ name: values.name.trim(), loan: options.loanName() }),
    changed: (values) => LOAN_COSTS_TAB.policyChanged({ name: values.name.trim() }),
    failure: () => LOAN_COSTS_TAB.policyNotSaved,
  })
}

export function createFeeForm(options: Options): CostForm<FeeValues, SavedFee> {
  return costForm<FeeValues, SavedFee>({
    ...options,
    path: 'fees',
    blank: BLANK_FEE,
    valuesOf: (saved) => ({
      date: saved.date,
      amount: writeAmount(saved.amount),
      note: saved.note ?? '',
    }),
    body: feeBody,
    checkCreate: checkFeeCreate,
    checkEdit: checkFeeEdit,
    added: (values) =>
      LOAN_COSTS_TAB.feeAdded({
        amount: options.money(Number(typedAmount(values.amount))),
        loan: options.loanName(),
      }),
    changed: () => LOAN_COSTS_TAB.feeChanged,
    failure: () => LOAN_COSTS_TAB.feeNotSaved,
  })
}
