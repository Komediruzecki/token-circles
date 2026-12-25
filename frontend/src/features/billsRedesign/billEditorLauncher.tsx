/**
 * Open a bill or subscription in the Bills page's editor from anywhere outside the Bills page: the
 * Dashboard's Upcoming card (#825) and its subscriptions line and list. Each place makes its own
 * launcher and draws its `Dialog`; the launcher keeps the form, the category form, and the
 * editor's Category options, as the Bills page keeps them.
 *
 * The rules are Upcoming's: a bill opens unless the profile that owns it is shared View only or
 * Totals only (or is gone), it has a numeric id, and it is a bill or a subscription. With several
 * profiles selected, Upcoming lists each one's bills, so the owner need not be the active profile:
 * a save goes to the bill's own profile (billForm.ts), its Category select offers that profile's
 * categories, and the bills write it makes refreshes every reader of the bills version.
 */
import { createMemo, createResource, createSignal } from 'solid-js'
import { DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { answered } from '../../core/answered'
import { apiHouseholdGet } from '../../core/api'
import { activeProfileId, householdProfileIds } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { rowIsReadOnly } from '../../core/profileAccess'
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
> & {
  /** Off for a paused bill. */
  is_active?: Models.Bill['is_active']
  /** The profile that owns the bill: where it opens, and where its changes go. */
  profile_id?: number | null
}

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
    color: DEFAULT_CATEGORY_COLOR,
    onSaved: () => setCategoryDialogOpen(false),
    profileId: () => editingBill()?.profile_id,
  })

  const opensBill = (bill: OpenableBill) =>
    !rowIsReadOnly(bill.profile_id) && Number.isInteger(bill.id) && billKindOf(bill) !== null

  const openBill = (bill: OpenableBill) => {
    if (!opensBill(bill)) return
    billForm.open({
      id: bill.id,
      profile_id: bill.profile_id,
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

  // The editor's Category select, read when it opens, as the Bills page reads it: the bill's own
  // profile's categories, the only ones it can take.
  const [editorCategories] = createResource(
    () => editingBill() !== null && [state.profileVersion, entityVersion('categories')].join('|'),
    async () => {
      const list =
        await apiHouseholdGet<
          { id: number; name: string; type: string; profile_id?: number | null }[]
        >('/api/categories')
      return Array.isArray(list) ? list.filter((c) => c.type === 'expense') : []
    }
  )
  const billCategoryOptions = createMemo<BillEditorCategory[]>(() => {
    const profile = editingBill()?.profile_id ?? activeProfileId()
    const list = (answered(editorCategories) ?? []).filter(
      (c) => c.profile_id === undefined || c.profile_id === null || c.profile_id === profile
    )
    const id = editingBill()?.category_id
    if (!id || list.some((c) => c.id === id)) return list
    return [...list, { id, name: "This bill's category" }]
  })
  const openCategoryDialog = () => {
    if (rowIsReadOnly(editingBill()?.profile_id)) return
    categoryForm.open()
    setCategoryDialogOpen(true)
  }

  /** The open bill as saved, when it is a subscription: its free alternatives are for that. */
  const subscription = createMemo(() => {
    const bill = editingBill()
    if (!bill || billKindOf(bill) !== 'subscription') return null
    return {
      id: bill.id,
      name: bill.name,
      amount: bill.amount,
      frequency: bill.frequency,
      paused: bill.is_active === 0 || bill.is_active === false,
    }
  })

  const Dialog = () => (
    <BillEditorDialog
      open={editingBill() !== null}
      form={billForm}
      editing
      billId={editingBill()?.id ?? null}
      profileId={editingBill()?.profile_id ?? null}
      showOwner={householdProfileIds().length > 1}
      categories={billCategoryOptions()}
      onClose={closeBillEditor}
      categoryForm={categoryForm}
      categoryOpen={categoryDialogOpen()}
      onAddCategory={openCategoryDialog}
      onCloseCategory={() => setCategoryDialogOpen(false)}
      subscription={subscription()}
    />
  )

  return { opensBill, openBill, Dialog }
}
