/**
 * Open a bill or subscription in the Bills page's editor from anywhere outside the Bills page: the
 * Dashboard's Upcoming card (#825) and its subscriptions line and list. Each place makes its own
 * launcher and draws its `Dialog`; the launcher keeps the form, the category form, and the
 * editor's Category options, as the Bills page keeps them.
 *
 * The rules are Upcoming's: a bill opens unless the active profile is shared View only or Totals
 * only, it has a numeric id, and it is a bill or a subscription. A save goes to the active profile
 * (billForm.ts), and the bills write it makes refreshes every reader of the bills version.
 */
import { createMemo, createResource, createSignal } from 'solid-js'
import { apiHouseholdGet } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { activeIsReadOnly } from '../../core/profileAccess'
import { createBillForm } from '../billForm'
import { createCategoryForm } from '../categoryForm'
import BillEditorDialog from './BillEditorDialog'
import type * as Models from '../../types/models'
import type { BillKind } from '../billForm'
import type { BillEditorCategory } from './BillEditorDialog'

/** A bill as a launcher needs it to fill the editor. */
export type OpenableBill = Pick<
  Models.Bill,
  'id' | 'name' | 'amount' | 'due_date' | 'category_id' | 'frequency' | 'type' | 'autopay'
>

export interface BillEditorLauncher {
  /** Whether `bill` opens in the editor here. */
  opensBill: (bill: OpenableBill) => boolean
  /** Open `bill` in the editor; does nothing for one that does not open. */
  openBill: (bill: OpenableBill) => void
  /** The editor's dialogs, drawn once by the owner. */
  Dialog: () => ReturnType<typeof BillEditorDialog>
}

function billKindOf(bill: OpenableBill): BillKind | null {
  const type = bill.type || 'bill'
  return type === 'bill' || type === 'subscription' ? type : null
}

export function createBillEditorLauncher(): BillEditorLauncher {
  const state = useAppState()
  const [editingBill, setEditingBill] = createSignal<OpenableBill | null>(null)
  const [categoryDialogOpen, setCategoryDialogOpen] = createSignal(false)
  const closeBillEditor = () => setEditingBill(null)
  const billForm = createBillForm({ onSaved: closeBillEditor })
  const categoryForm = createCategoryForm({
    color: '#7182a8',
    onSaved: () => setCategoryDialogOpen(false),
  })

  const opensBill = (bill: OpenableBill) =>
    !activeIsReadOnly() && Number.isInteger(bill.id) && billKindOf(bill) !== null

  const openBill = (bill: OpenableBill) => {
    if (!opensBill(bill)) return
    billForm.open({
      id: bill.id,
      name: bill.name,
      amount: bill.amount,
      due_date: bill.due_date,
      category_id: bill.category_id,
      frequency: bill.frequency ?? 'monthly',
      type: billKindOf(bill) ?? 'bill',
      autopay: bill.autopay ?? false,
    })
    setEditingBill(bill)
  }

  // The editor's Category select, read when it opens, as the Bills page reads it.
  const [editorCategories] = createResource(
    () => editingBill() !== null && [state.profileVersion, entityVersion('categories')].join('|'),
    async () => {
      const list =
        await apiHouseholdGet<{ id: number; name: string; type: string }[]>('/api/categories')
      return Array.isArray(list) ? list.filter((c) => c.type === 'expense') : []
    }
  )
  const billCategoryOptions = createMemo<BillEditorCategory[]>(() => {
    const list = editorCategories.latest ?? []
    const id = editingBill()?.category_id
    if (!id || list.some((c) => c.id === id)) return list
    return [...list, { id, name: "This bill's category" }]
  })
  const openCategoryDialog = () => {
    if (activeIsReadOnly()) return
    categoryForm.open()
    setCategoryDialogOpen(true)
  }

  const Dialog = () => (
    <BillEditorDialog
      open={editingBill() !== null}
      form={billForm}
      editing
      billId={editingBill()?.id ?? null}
      categories={billCategoryOptions()}
      onClose={closeBillEditor}
      categoryForm={categoryForm}
      categoryOpen={categoryDialogOpen()}
      onAddCategory={openCategoryDialog}
      onCloseCategory={() => setCategoryDialogOpen(false)}
    />
  )

  return { opensBill, openBill, Dialog }
}
