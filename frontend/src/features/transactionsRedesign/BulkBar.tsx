/**
 * The bar under the list while entries are selected: how many, a cross that lets them go, Category and
 * Tag, and the rest in a menu, so it stays one line on a phone. Its dialogs are here too: change
 * category, change type, tag, and lent or borrowed.
 */
import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import { MENU_ICONS, menuIcon } from '../../components/menuIcon'
import OverflowMenu from '../../components/OverflowMenu'
import { tagColour } from '../../core/categoryColour'
import { slots, withSlots } from '../../core/richText'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { LoanPaymentPick } from '../loans/LoanPaymentAction'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import shell from '../redesignShell/RedesignShell.module.css'
import { BULK } from './bulkBar.messages'
import styles from './TransactionsRedesign.module.css'
import type { JSX } from 'solid-js'
import type { LoanRole } from '../../../../shared/peopleLedger'
import type { ReadState } from '../../components/Figure'
import type { OverflowMenuItem } from '../../components/OverflowMenu'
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

const ICONS = {
  type: menuIcon(<path d="M4 8h14l-4-4M20 16H6l4 4" />),
  reconcile: menuIcon(<path d="M20 6L9 17l-5-5" />),
  loanPayment: menuIcon(<path d="M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18" />),
  lent: menuIcon(
    <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM17 8h5M19.5 5.5L22 8l-2.5 2.5" />
  ),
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
  const [loanPick, setLoanPick] = createSignal<ChargesPick | null>(null)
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
      setLoanPick(null)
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

  /** What is done to a selection once in a while. The two about loans only where they can be done. */
  const rare = (): OverflowMenuItem[] => {
    const charges = props.loanPayment?.() ?? null
    return [
      { label: BULK.type, icon: ICONS.type, testId: 'bulk-type-btn', onSelect: openTypeModal },
      {
        label: BULK.reconcile,
        icon: ICONS.reconcile,
        testId: 'bulk-reconcile-btn',
        onSelect: () => {
          props.onReconcileSelected()
        },
      },
      ...(charges
        ? [
            {
              label: BULK.loanPayment,
              icon: ICONS.loanPayment,
              testId: 'bulk-loan-payment-btn',
              onSelect: () => setLoanPick(charges),
            },
          ]
        : []),
      ...(props.onMarkAsLoan
        ? [
            {
              label: BULK.lent,
              icon: ICONS.lent,
              testId: 'bulk-mark-loan-btn',
              onSelect: openLoanModal,
            },
          ]
        : []),
      {
        label: BULK.delete,
        icon: MENU_ICONS.delete,
        danger: true,
        testId: 'bulk-delete-btn',
        onSelect: () => {
          props.onDeleteSelected()
        },
      },
    ]
  }

  /** The number of selected entries, in bold inside a sentence. */
  const selected = () => <strong>{props.selectedCount}</strong>

  return (
    <Show when={props.selectedCount > 0 || props.mobileSelectMode}>
      <div
        ref={(el) => props.ref?.(el)}
        class={styles.bulkBar}
        style={props.style}
        data-test-id="bulk-action-bar"
        role="region"
        aria-label={BULK.region}
      >
        <button
          type="button"
          class={styles.bulkClear}
          aria-label={BULK.clear}
          title={BULK.clear}
          data-test-id="bulk-clear"
          onClick={() => {
            props.onClearSelection()
            if (props.mobileSelectMode) props.onExitMobileSelectMode()
          }}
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
        <span class={styles.bulkCount} data-n={formatNumber(props.selectedCount)}>
          <span class={styles.bulkCountWords}>{BULK.selected(props.selectedCount)}</span>
        </span>

        <Show when={props.selectedCount > 0}>
          <button
            type="button"
            class={styles.bulkBtn}
            data-test-id="bulk-category-btn"
            onClick={openCategoryModal}
          >
            {BULK.category}
          </button>
          <button
            type="button"
            class={styles.bulkBtn}
            data-test-id="bulk-tag-btn"
            onClick={openTagModal}
          >
            {BULK.tag}
          </button>
          <OverflowMenu
            label={BULK.more}
            testId="bulk-more"
            menuTestId="bulk-more-list"
            class={styles.bulkMore}
            items={rare()}
          />
        </Show>
      </div>

      <Show when={loanPick()} keyed>
        {(pick) => (
          <LoanPaymentPick
            pick={pick}
            onClose={() => setLoanPick(null)}
            onBound={() => props.onLoanPaymentBound?.()}
          />
        )}
      </Show>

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
                {BULK.changeCategory}
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label={WORDS.close}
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
                {withSlots(BULK.applyTo(props.selectedCount, slots('count')), { count: selected })}
              </span>
              <div ref={categoryGroup} class={styles.fieldGroup} tabindex="-1">
                <label class={styles.fieldLabel} for="bulk-cat-select">
                  {BULK.newCategory}
                </label>
                <Show
                  when={props.categories.length > 0 || props.categoriesRead === 'ready'}
                  fallback={
                    <Show
                      when={props.categoriesRead === 'failed'}
                      fallback={<span class={styles.inlineHint}>{BULK.loadingCategories}</span>}
                    >
                      <DidNotLoad
                        testId="bulk-categories"
                        onRetry={props.onRetryCategories}
                        focusTarget={() => categoryGroup}
                      >
                        {BULK.categoriesNotLoaded}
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
                    <option value="">{BULK.selectCategory}</option>
                    <option value={NO_CATEGORY}>{BULK.noCategory}</option>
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
                {WORDS.cancel}
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-category-apply"
                disabled={selectedCategoryId() === ''}
                onClick={handleApplyCategory}
              >
                {BULK.apply}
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
                {BULK.type}
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label={WORDS.close}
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
                {withSlots(BULK.applyTo(props.selectedCount, slots('count')), { count: selected })}
              </span>
              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-type-select">
                  {BULK.newType}
                </label>
                <select
                  id="bulk-type-select"
                  class={styles.fieldControl}
                  value={selectedType()}
                  onInput={(e) => setSelectedType(e.currentTarget.value)}
                >
                  <option value="">{BULK.selectType}</option>
                  <option value="income">{BULK.kind('income')}</option>
                  <option value="expense">{BULK.kind('expense')}</option>
                </select>
              </div>
            </div>
            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowTypeModal(false)}
              >
                {WORDS.cancel}
              </button>
              <button
                type="button"
                class={shell.btnPrimary}
                data-test-id="bulk-type-apply"
                disabled={selectedType() === ''}
                onClick={handleApplyType}
              >
                {BULK.apply}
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
                {BULK.tagTitle}
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label={WORDS.close}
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
                {withSlots(
                  tagMode() === 'add'
                    ? BULK.tagsTo(props.selectedCount, slots('count'))
                    : BULK.tagsFrom(props.selectedCount, slots('count')),
                  { count: selected }
                )}
              </span>

              <div class={styles.segType} role="group" aria-label={BULK.tagAction}>
                <button
                  type="button"
                  class={styles.segBtn}
                  classList={{ [styles.segBtnActive]: tagMode() === 'add' }}
                  onClick={() => setTagMode('add')}
                >
                  {BULK.add}
                </button>
                <button
                  type="button"
                  class={styles.segBtn}
                  classList={{ [styles.segBtnActive]: tagMode() === 'remove' }}
                  onClick={() => setTagMode('remove')}
                >
                  {BULK.remove}
                </button>
              </div>

              <div ref={tagsGroup} class={styles.fieldGroup} tabindex="-1">
                <span class={styles.fieldLabel}>{BULK.tags}</span>
                <Show
                  when={props.tags.length > 0}
                  fallback={
                    <Switch fallback={<span class={styles.inlineHint}>{BULK.noTags}</span>}>
                      <Match when={props.tagsRead === 'waiting'}>
                        <span class={styles.inlineHint}>{BULK.loadingTags}</span>
                      </Match>
                      <Match when={props.tagsRead === 'failed'}>
                        <DidNotLoad
                          testId="bulk-tags"
                          onRetry={props.onRetryTags}
                          focusTarget={() => tagsGroup}
                        >
                          {BULK.tagsNotLoaded}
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
                    placeholder={BULK.createTag}
                    aria-label={BULK.newTagName}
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
                    {BULK.create}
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
                {WORDS.cancel}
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
                {applyingTags()
                  ? BULK.applying
                  : tagMode() === 'add'
                    ? BULK.addTags
                    : BULK.removeTags}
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
                {BULK.lent}
              </h3>
              <button
                type="button"
                class={shell.modalClose}
                aria-label={WORDS.close}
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
                {withSlots(BULK.lentAbout(props.selectedCount, slots('count')), {
                  count: selected,
                })}
              </span>

              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-loan-person-select">
                  {BULK.person}
                </label>
                <select
                  id="bulk-loan-person-select"
                  class={styles.fieldControl}
                  data-test-id="bulk-loan-person-select"
                  value={loanPersonChoice()}
                  onChange={(e) => setLoanPersonChoice(e.currentTarget.value)}
                >
                  <option value="">{BULK.notNamed}</option>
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
                  <option value="__new__">{BULK.newPerson}</option>
                </select>
              </div>

              <Show when={loanPersonChoice() === '__new__' || (props.people ?? []).length === 0}>
                <div class={styles.fieldGroup}>
                  <label class={styles.fieldLabel} for="bulk-loan-person-new">
                    {loanPersonChoice() === '__new__' ? BULK.newPersonName : BULK.typePerson}
                  </label>
                  <input
                    id="bulk-loan-person-new"
                    type="text"
                    class={styles.fieldControl}
                    data-test-id="bulk-loan-person-input"
                    placeholder={BULK.personExample}
                    value={loanNewPersonName()}
                    onInput={(e) => setLoanNewPersonName(e.currentTarget.value)}
                  />
                </div>
              </Show>

              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-loan-role-select">
                  {BULK.role}
                </label>
                <select
                  id="bulk-loan-role-select"
                  class={styles.fieldControl}
                  data-test-id="bulk-loan-role-select"
                  value={loanRoleChoice()}
                  onChange={(e) => setLoanRoleChoice(e.currentTarget.value)}
                >
                  <option value="">{BULK.roleByDate}</option>
                  <option value="lent">{BULK.roleOf('lent')}</option>
                  <option value="borrowed">{BULK.roleOf('borrowed')}</option>
                  <option value="repaid">{BULK.roleOf('repaid')}</option>
                </select>
              </div>
            </div>

            <div class={shell.modalFooter}>
              <button
                type="button"
                class={shell.btnSecondary}
                onClick={() => setShowLoanModal(false)}
              >
                {WORDS.cancel}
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
                {markingLoan() ? BULK.saving : BULK.markAsLoan}
              </button>
            </div>
          </div>
        </div>
      </Show>
    </Show>
  )
}
