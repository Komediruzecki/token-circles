/**
 * Modal shell around the shared ImportPreviewStep, used by Connected Sources' "Fetch & preview".
 * The step is rendered `embedded` (its in-body execute buttons hidden) so this footer owns the
 * single set of import actions. Everything else — the selection table, dedup flags, dry-run
 * verdict, date filter — is the exact same component the Import page uses.
 *
 * Before the preview it shows Map columns, filled in, while the flow is on that step (Fetch &
 * preview, and a Sync of a sheet a delete marked to check): the step's own Cancel closes the
 * dialog, and its Continue to preview moves on to the rows and this footer.
 */
import { Show } from 'solid-js'
import { dialogFocus } from '../../utils/dialogFocus'
import importStyles from '../Import.module.css'
import { ImportMappingStep } from './ImportMappingStep'
import styles from './ImportPreviewModal.module.css'
import { ImportPreviewStep } from './ImportPreviewStep'
import type { ImportFlow } from './importFlow'

export function ImportPreviewModal(props: {
  flow: ImportFlow
  isOpen: () => boolean
  title: string
  subtitle?: string
  onClose: () => void
}) {
  const selected = () => props.flow.selectedRows().size
  const duplicates = () => props.flow.duplicateIndices().length
  const mapping = () => props.flow.activeStep() === 'mapping'

  return (
    <Show when={props.isOpen()}>
      <div
        class={styles.overlay}
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose()
        }}
      >
        <div
          ref={(el) => {
            dialogFocus(el, {
              onEscape: () => {
                props.onClose()
              },
            })
          }}
          class={styles.modal}
          role="dialog"
          aria-modal="true"
          aria-label={props.title}
        >
          <div class={styles.header}>
            <h2 class={styles.title}>
              {props.title}
              <Show when={props.subtitle}>
                <span class={styles.subtitle}>{props.subtitle}</span>
              </Show>
            </h2>
            <button
              class={styles.close}
              type="button"
              aria-label="Close preview"
              onClick={props.onClose}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class={styles.content}>
            <Show when={mapping()} fallback={<ImportPreviewStep flow={props.flow} embedded />}>
              <ImportMappingStep flow={props.flow} onCancel={props.onClose} />
            </Show>
          </div>

          <Show when={!mapping()}>
            <div class={styles.footer}>
              {/* A failed import, above the buttons that ran it: the modal said nothing before. */}
              <Show when={props.flow.error()}>
                {(message) => (
                  <p class={styles.error} role="alert" data-test-id="import-preview-error">
                    {message()}
                  </p>
                )}
              </Show>
              <button
                class={`${importStyles.btn} ${importStyles.btnGhost}`}
                type="button"
                onClick={props.onClose}
                disabled={props.flow.loading()}
              >
                Cancel
              </button>
              <Show when={duplicates() > 0 && props.flow.repeatsAreCopies()}>
                <button
                  class={`${importStyles.btn} ${importStyles.btnSecondary}`}
                  type="button"
                  disabled={props.flow.loading()}
                  onClick={() => void props.flow.handleImport('new')}
                >
                  Import only new
                </button>
              </Show>
              <button
                class={`${importStyles.btn} ${importStyles.btnOutline}`}
                type="button"
                disabled={props.flow.loading()}
                onClick={() => void props.flow.handleImport('all')}
              >
                Import all
              </button>
              <button
                class={`${importStyles.btn} ${importStyles.btnPrimary}`}
                type="button"
                disabled={props.flow.loading() || selected() === 0}
                onClick={() => void props.flow.handleImport('selected')}
              >
                Import selected ({selected()})
              </button>
            </div>
          </Show>
        </div>
      </div>
    </Show>
  )
}
