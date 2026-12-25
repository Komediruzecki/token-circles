/**
 * BulkBar: flat hairline inline bulk-action bar (zero neon glow) with flat hairline modals
 * for Change Category, Change Type, and Tag transactions.
 */
import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js'
import { tagColour } from '../../core/categoryColour'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { LoanPaymentAction } from '../loans/LoanPaymentAction'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './TransactionsRedesign.module.css'
import type { JSX } from 'solid-js'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { ReadState } from '../../components/Figure'
import type { ChargesPick } from '../loans/loanPaymentCharges'

interface SimpleCategory {
  id: number
  name: string
  color?: string
}

interface SimpleTag {
  id: number
  name: string
  color?: string
}

interface SimplePerson {
  id: number
  name: string
}

export interface BulkBarProps {
  /** Where the floating bar stands across the screen: the list's column, measured by the page. */
  style?: JSX.CSSProperties
  /** The bar's element while it shows, so the page can make room for it. */
  ref?: (el: HTMLDivElement) => void
  selectedCount: number
  mobileSelectMode: boolean
  categories: SimpleCategory[]
  tags: SimpleTag[]
  /** Each list's read: with nothing in, only an answer says there is none. */
  categoriesRead: ReadState
  tagsRead: ReadState
  onRetryCategories: () => void
  onRetryTags: () => void
  people?: SimplePerson[]
  onClearSelection: () => void
  onExitMobileSelectMode: () => void
  onDeleteSelected: () => void
  onReconcileSelected: () => void
  onChangeCategory: (categoryId: number | null) => void
  onChangeType: (type: string) => void
  onApplyTags: (tagIds: number[], mode: 'add' | 'remove') => void | Promise<void>
  onCreateTag: (name: string) => Promise<SimpleTag | null>
  /**
   * "This is a loan payment" for the selection: offered when every selected row is an expense of
   * one profile (loanPaymentBinding.ts bulkCharges), null otherwise.
   */
  loanPayment?: () => ChargesPick | null
  /** The selection was bound to a loan. */
  onLoanPaymentBound?: () => void
  onMarkAsLoan?: (params: {
    person_id?: number | null
    person_name?: string | null
    loan_role?: LoanRole | null
  }) => void | Promise<void>
}

/** The pick that takes the category off. A category's own value is its id. */
const NO_CATEGORY = 'none'

export default function BulkBar(props: BulkBarProps) {
  const [showCategoryModal, setShowCategoryModal] = createSignal(false)
  const [showTypeModal, setShowTypeModal] = createSignal(false)
  const [showTagModal, setShowTagModal] = createSignal(false)
  const [showLoanModal, setShowLoanModal] = createSignal(false)
  const [selectedCategoryId, setSelectedCategoryId] = createSignal('')
  const [selectedType, setSelectedType] = createSignal('')
  const [tagMode, setTagMode] = createSignal<'add' | 'remove'>('add')
  const [pickedTagIds, setPickedTagIds] = createSignal<number[]>([])
  const [newTagName, setNewTagName] = createSignal('')
  const [applyingTags, setApplyingTags] = createSignal(false)
  const [loanPersonChoice, setLoanPersonChoice] = createSignal('')
  const [loanNewPersonName, setLoanNewPersonName] = createSignal('')
  const [loanRoleChoice, setLoanRoleChoice] = createSignal('')
  const [markingLoan, setMarkingLoan] = createSignal(false)
  let tagsGroup: HTMLDivElement | undefined
  let categoryGroup: HTMLDivElement | undefined

  useSheetViewport(
    () => showCategoryModal() || showTypeModal() || showTagModal() || showLoanModal()
  )

  createEffect(() => {
    if (props.selectedCount === 0) {
      setShowCategoryModal(false)
      setShowTypeModal(false)
      setShowTagModal(false)
      setShowLoanModal(false)
    }
  })

  /**
   * Both dialogs open with nothing picked, and Apply waits for a pick. "No category" is a pick of
   * its own: it stood there from the start, so Apply alone took the category off every row.
   */
  const openCategoryModal = () => {
    setSelectedCategoryId('')
    setShowCategoryModal(true)
  }

  const openTypeModal = () => {
    setSelectedType('')
    setShowTypeModal(true)
  }

  const handleApplyCategory = () => {
    const picked = selectedCategoryId()
    if (picked === '') return
    props.onChangeCategory(picked === NO_CATEGORY ? null : parseInt(picked, 10))
    setShowCategoryModal(false)
  }

  const handleApplyType = () => {
    const type = selectedType()
    if (!type) return
    props.onChangeType(type)
    setShowTypeModal(false)
  }

  const openTagModal = () => {
    setTagMode('add')
    setPickedTagIds([])
    setNewTagName('')
    setShowTagModal(true)
  }

  const toggleTag = (id: number) =>
    setPickedTagIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const handleCreateNewTag = async () => {
    const name = newTagName().trim()
    if (!name) return
    const existing = props.tags.find((t) => t.name.toLowerCase() === name.toLowerCase())
    const tag = existing ?? (await props.onCreateTag(name))
    if (tag) {
      setPickedTagIds((prev) => (prev.includes(tag.id) ? prev : [...prev, tag.id]))
      setNewTagName('')
    }
  }

  const handleApplyTags = async () => {
    const ids = pickedTagIds()
    if (!ids.length || applyingTags()) return
    setApplyingTags(true)
    try {
      await props.onApplyTags(ids, tagMode())
      setShowTagModal(false)
    } finally {
      setApplyingTags(false)
    }
  }

  const openLoanModal = () => {
    setLoanPersonChoice('')
    setLoanNewPersonName('')
    setLoanRoleChoice('')
    setShowLoanModal(true)
  }

  const handleApplyMarkLoan = async () => {
    if (!props.onMarkAsLoan || markingLoan()) return
    const choice = loanPersonChoice()
    const newName = loanNewPersonName().trim()
    const roleRaw = loanRoleChoice()
    const payload: {
      person_id?: number | null
      person_name?: string | null
      loan_role?: LoanRole | null
    } = {}
    if (choice === '__new__') {
      if (newName) payload.person_name = newName
    } else if (choice) {
      payload.person_id = parseInt(choice, 10)
    } else if (newName) {
      payload.person_name = newName
    }
    if (roleRaw) payload.loan_role = roleRaw as LoanRole
    setMarkingLoan(true)
    try {
      await props.onMarkAsLoan(payload)
      setShowLoanModal(false)
    } finally {
      setMarkingLoan(false)
    }
  }

  return (
    <Show when={props.selectedCount > 0 || props.mobileSelectMode}>
      <div
        ref={(el) => props.ref?.(el)}
        class={styles.bulkBar}
        style={props.style}
        data-test-id="bulk-action-bar"
        role="region"
        aria-label="Selected transactions"
      >
        <span class={styles.bulkCount}>
          <span class={styles.bulkDot} aria-hidden="true" />
          {props.selectedCount} selected
        </span>

        <div class={styles.bulkActions}>
          <Show when={props.selectedCount > 0}>
            <button
              type="button"
              class={styles.bulkBtn}
              data-test-id="bulk-category-btn"
              onClick={openCategoryModal}
            >
              Category
            </button>
            <button
              type="button"
              class={styles.bulkBtn}
              data-test-id="bulk-type-btn"
              onClick={openTypeModal}
            >
              Type
            </button>
            <button
              type="button"
              class={styles.bulkBtn}
              data-test-id="bulk-tag-btn"
              onClick={openTagModal}
            >
              Tag
            </button>
            <Show when={props.onMarkAsLoan}>
              <button
                type="button"
                class={styles.bulkBtn}
                data-test-id="bulk-mark-loan-btn"
                onClick={openLoanModal}
              >
                Mark as a loan
              </button>
            </Show>
            {/* On a bar too narrow for its words the icon stays alone (a container query on the
                bar), so the bar keeps to its line and leaves the list its room (--bulk-bar-room). */}
            <LoanPaymentAction
              class={styles.bulkBtn}
              labelClass={styles.bulkLoanPaymentLabel}
              testId="bulk-loan-payment-btn"
              pick={() => props.loanPayment?.() ?? null}
              onBound={() => props.onLoanPaymentBound?.()}
            />
            <button
              type="button"
              class={styles.bulkBtn}
              onClick={() => {
                props.onReconcileSelected()
              }}
            >
              Reconcile
            </button>
            <button
              type="button"
              class={`${styles.bulkBtn} ${styles.bulkBtnDanger}`}
              onClick={() => {
                props.onDeleteSelected()
              }}
            >
              Delete
            </button>
          </Show>
          <button
            type="button"
            class={`${styles.bulkBtn} ${styles.bulkBtnGhost}`}
            onClick={() => {
              props.onClearSelection()
              if (props.mobileSelectMode) props.onExitMobileSelectMode()
            }}
          >
            {props.mobileSelectMode && props.selectedCount === 0 ? 'Done' : 'Clear'}
          </button>
        </div>
      </div>

      {/* Change Category Modal */}
      <Show when={showCategoryModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCategoryModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowCategoryModal(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-category-heading"
            data-test-id="bulk-category-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h3 id="bulk-category-heading" class={shell.modalTitle}>
                Change category
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => setShowCategoryModal(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
            <div class={styles.drawerForm}>
              <span class={styles.inlineHint}>
                Apply to <strong>{props.selectedCount}</strong> selected{' '}
                {props.selectedCount === 1 ? 'entry' : 'entries'}.
              </span>
              <div ref={categoryGroup} class={styles.fieldGroup} tabindex="-1">
                <label class={styles.fieldLabel} for="bulk-cat-select">
                  New category
                </label>
                <Show
                  when={props.categories.length > 0 || props.categoriesRead === 'ready'}
                  fallback={
                    <Show
                      when={props.categoriesRead === 'failed'}
                      fallback={<span class={styles.inlineHint}>Loading categories...</span>}
                    >
                      <DidNotLoad
                        testId="bulk-categories"
                        onRetry={props.onRetryCategories}
                        focusTarget={() => categoryGroup}
                      >
                        Your categories didn't load.
                      </DidNotLoad>
                    </Show>
                  }
                >
                  <select
                    id="bulk-cat-select"
                    class={styles.fieldControl}
                    value={selectedCategoryId()}
                    onInput={(e) => setSelectedCategoryId(e.currentTarget.value)}
                  >
                    <option value="">Select category...</option>
                    <option value={NO_CATEGORY}>No category</option>
                    <For each={props.categories}>
                      {(cat) => (
                        <option
                          value={String(cat.id)}
                          selected={String(cat.id) === selectedCategoryId()}
                        >
                          {cat.name}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>
              </div>
            </div>
            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowCategoryModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-category-apply"
                disabled={selectedCategoryId() === ''}
                onClick={handleApplyCategory}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      </Show>

      {/* Change Type Modal */}
      <Show when={showTypeModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTypeModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowTypeModal(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-type-heading"
            data-test-id="bulk-type-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h3 id="bulk-type-heading" class={shell.modalTitle}>
                Change type
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => setShowTypeModal(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
            <div class={styles.drawerForm}>
              <span class={styles.inlineHint}>
                Apply to <strong>{props.selectedCount}</strong> selected{' '}
                {props.selectedCount === 1 ? 'entry' : 'entries'}.
              </span>
              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-type-select">
                  New type
                </label>
                <select
                  id="bulk-type-select"
                  class={styles.fieldControl}
                  value={selectedType()}
                  onInput={(e) => setSelectedType(e.currentTarget.value)}
                >
                  <option value="">Select type...</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
            </div>
            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowTypeModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-type-apply"
                disabled={selectedType() === ''}
                onClick={handleApplyType}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      </Show>

      {/* Bulk Tag Modal */}
      <Show when={showTagModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTagModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowTagModal(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-tag-heading"
            data-test-id="bulk-tag-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h3 id="bulk-tag-heading" class={shell.modalTitle}>
                Tag transactions
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => setShowTagModal(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <div class={styles.drawerForm}>
              <span class={styles.inlineHint}>
                {tagMode() === 'add' ? 'Add' : 'Remove'} tags {tagMode() === 'add' ? 'to' : 'from'}{' '}
                <strong>{props.selectedCount}</strong> selected{' '}
                {props.selectedCount === 1 ? 'entry' : 'entries'}.
              </span>

              <div class={styles.segType} role="group" aria-label="Tag action">
                <button
                  type="button"
                  class={styles.segBtn}
                  classList={{ [styles.segBtnActive]: tagMode() === 'add' }}
                  onClick={() => setTagMode('add')}
                >
                  Add
                </button>
                <button
                  type="button"
                  class={styles.segBtn}
                  classList={{ [styles.segBtnActive]: tagMode() === 'remove' }}
                  onClick={() => setTagMode('remove')}
                >
                  Remove
                </button>
              </div>

              <div ref={tagsGroup} class={styles.fieldGroup} tabindex="-1">
                <span class={styles.fieldLabel}>Tags</span>
                <Show
                  when={props.tags.length > 0}
                  fallback={
                    <Switch
                      fallback={
                        <span class={styles.inlineHint}>No tags yet. Create one below.</span>
                      }
                    >
                      <Match when={props.tagsRead === 'waiting'}>
                        <span class={styles.inlineHint}>Loading tags...</span>
                      </Match>
                      <Match when={props.tagsRead === 'failed'}>
                        <DidNotLoad
                          testId="bulk-tags"
                          onRetry={props.onRetryTags}
                          focusTarget={() => tagsGroup}
                        >
                          Your tags didn't load.
                        </DidNotLoad>
                      </Match>
                    </Switch>
                  }
                >
                  <div class={styles.tagChipsWrap} data-test-id="bulk-tag-chips">
                    <For each={props.tags}>
                      {(tag) => (
                        <button
                          type="button"
                          class={styles.tagOptionBtn}
                          classList={{
                            [styles.tagOptionBtnActive]: pickedTagIds().includes(tag.id),
                          }}
                          onClick={() => toggleTag(tag.id)}
                        >
                          <span
                            class={styles.tagDotSm}
                            style={{ background: tagColour(tag.color) }}
                            aria-hidden="true"
                          />
                          {tag.name}
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              <Show when={tagMode() === 'add'}>
                <div class={styles.inlineActionRow}>
                  <input
                    class={styles.fieldControl}
                    type="text"
                    placeholder="Create a new tag..."
                    aria-label="New tag name"
                    data-test-id="bulk-tag-new-input"
                    value={newTagName()}
                    onInput={(e) => setNewTagName(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void handleCreateNewTag()
                      }
                    }}
                  />
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    disabled={!newTagName().trim()}
                    onClick={() => {
                      void handleCreateNewTag()
                    }}
                  >
                    Create
                  </button>
                </div>
              </Show>
            </div>

            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowTagModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-tag-apply"
                disabled={pickedTagIds().length === 0 || applyingTags()}
                onClick={() => {
                  void handleApplyTags()
                }}
              >
                {applyingTags() ? 'Applying...' : tagMode() === 'add' ? 'Add tags' : 'Remove tags'}
              </button>
            </div>
          </div>
        </div>
      </Show>

      {/* Bulk Mark as Loan Modal */}
      <Show when={showLoanModal()}>
        <div
          class={shell.modalOverlay}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowLoanModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowLoanModal(false) })
            }}
            class={shell.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-loan-heading"
            data-test-id="bulk-mark-loan-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={shell.modalHeader}>
              <h3 id="bulk-loan-heading" class={shell.modalTitle}>
                Mark as a loan
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label="Close"
                onClick={() => setShowLoanModal(false)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <div class={styles.drawerForm}>
              <span class={styles.inlineHint}>
                Move <strong>{props.selectedCount}</strong> selected{' '}
                {props.selectedCount === 1 ? 'entry' : 'entries'} into your loan category, keep them
                out of totals and charts, and track them in Who owes whom.
              </span>

              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-loan-person-select">
                  Person
                </label>
                <select
                  id="bulk-loan-person-select"
                  class={styles.fieldControl}
                  data-test-id="bulk-loan-person-select"
                  value={loanPersonChoice()}
                  onChange={(e) => setLoanPersonChoice(e.currentTarget.value)}
                >
                  <option value="">Not named yet</option>
                  <For each={props.people ?? []}>
                    {(person) => (
                      <option
                        value={String(person.id)}
                        selected={String(person.id) === loanPersonChoice()}
                      >
                        {person.name}
                      </option>
                    )}
                  </For>
                  <option value="__new__">+ New person...</option>
                </select>
              </div>

              <Show when={loanPersonChoice() === '__new__' || (props.people ?? []).length === 0}>
                <div class={styles.fieldGroup}>
                  <label class={styles.fieldLabel} for="bulk-loan-person-new">
                    {loanPersonChoice() === '__new__' ? 'New person name' : 'Or type a person name'}
                  </label>
                  <input
                    id="bulk-loan-person-new"
                    type="text"
                    class={styles.fieldControl}
                    data-test-id="bulk-loan-person-input"
                    placeholder="e.g. Ana"
                    value={loanNewPersonName()}
                    onInput={(e) => setLoanNewPersonName(e.currentTarget.value)}
                  />
                </div>
              </Show>

              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-loan-role-select">
                  Role
                </label>
                <select
                  id="bulk-loan-role-select"
                  class={styles.fieldControl}
                  data-test-id="bulk-loan-role-select"
                  value={loanRoleChoice()}
                  onChange={(e) => setLoanRoleChoice(e.currentTarget.value)}
                >
                  <option value="">Assign automatically by date</option>
                  <option value="lent">Lent</option>
                  <option value="borrowed">Borrowed</option>
                  <option value="repaid">Repaid</option>
                </select>
              </div>
            </div>

            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowLoanModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-loan-apply"
                disabled={markingLoan()}
                onClick={() => {
                  void handleApplyMarkLoan()
                }}
              >
                {markingLoan() ? 'Saving...' : 'Mark as a loan'}
              </button>
            </div>
          </div>
        </div>
      </Show>
    </Show>
  )
}
