/**
 * BulkBar: flat hairline inline bulk-action bar (zero neon glow) with flat hairline modals
 * for Change Category, Change Type, and Tag transactions.
 */
import { createEffect, createSignal, For, Show } from 'solid-js'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './TransactionsRedesign.module.css'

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

export interface BulkBarProps {
  selectedCount: number
  mobileSelectMode: boolean
  categories: SimpleCategory[]
  tags: SimpleTag[]
  onClearSelection: () => void
  onExitMobileSelectMode: () => void
  onDeleteSelected: () => void
  onReconcileSelected: () => void
  onChangeCategory: (categoryId: number | null) => void
  onChangeType: (type: string) => void
  onApplyTags: (tagIds: number[], mode: 'add' | 'remove') => void | Promise<void>
  onCreateTag: (name: string) => Promise<SimpleTag | null>
}

export default function BulkBar(props: BulkBarProps) {
  const [showCategoryModal, setShowCategoryModal] = createSignal(false)
  const [showTypeModal, setShowTypeModal] = createSignal(false)
  const [showTagModal, setShowTagModal] = createSignal(false)
  const [selectedCategoryId, setSelectedCategoryId] = createSignal('')
  const [selectedType, setSelectedType] = createSignal('')
  const [tagMode, setTagMode] = createSignal<'add' | 'remove'>('add')
  const [pickedTagIds, setPickedTagIds] = createSignal<number[]>([])
  const [newTagName, setNewTagName] = createSignal('')
  const [applyingTags, setApplyingTags] = createSignal(false)

  useSheetViewport(() => showCategoryModal() || showTypeModal() || showTagModal())

  createEffect(() => {
    if (props.selectedCount === 0) {
      setShowCategoryModal(false)
      setShowTypeModal(false)
      setShowTagModal(false)
    }
  })

  const handleApplyCategory = () => {
    const catId = selectedCategoryId()
    props.onChangeCategory(catId === '' ? null : parseInt(catId, 10))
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

  return (
    <Show when={props.selectedCount > 0 || props.mobileSelectMode}>
      <div class={styles.bulkBar} data-test-id="bulk-action-bar">
        <span class={styles.bulkCount}>
          <span class={styles.bulkDot} aria-hidden="true" />
          {props.selectedCount} selected
        </span>

        <div class={styles.bulkActions}>
          <Show when={props.selectedCount > 0}>
            <button
              type="button"
              class={styles.bulkBtn}
              onClick={() => {
                setShowCategoryModal(true)
              }}
            >
              Category
            </button>
            <button
              type="button"
              class={styles.bulkBtn}
              onClick={() => {
                setShowTypeModal(true)
              }}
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
                Apply to <strong>{props.selectedCount}</strong> selected entries.
              </span>
              <div class={styles.fieldGroup}>
                <label class={styles.fieldLabel} for="bulk-cat-select">
                  New category
                </label>
                <select
                  id="bulk-cat-select"
                  class={styles.fieldControl}
                  value={selectedCategoryId()}
                  onInput={(e) => setSelectedCategoryId(e.currentTarget.value)}
                >
                  <option value="">No category</option>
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
              <button type="button" class={shell.btnPrimary} onClick={handleApplyCategory}>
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
                Apply to <strong>{props.selectedCount}</strong> selected entries.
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
              <button type="button" class={shell.btnPrimary} onClick={handleApplyType}>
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

              <div class={styles.fieldGroup}>
                <span class={styles.fieldLabel}>Tags</span>
                <Show
                  when={props.tags.length > 0}
                  fallback={<span class={styles.inlineHint}>No tags yet. Create one below.</span>}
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
                            style={{ background: tag.color || 'var(--primary)' }}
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
    </Show>
  )
}
