/**
 * Modal shell around the shared ImportPreviewStep, used by Connected Sources' "Fetch & preview".
 * The step is rendered `embedded` (its in-body action hidden) so this footer owns the import's one
 * action, "Import N new rows", and Cancel. Everything else (the selection table, dedup flags, dry-run
 * verdict, date filter) is the exact same component the Import page uses.
 *
 * Before the preview it shows Map columns, filled in, while the flow is on that step (Fetch &
 * preview, and a Sync of a sheet a delete marked to check; with none filled in, a Sync of a sheet
 * remembered without a column): the step's own Cancel closes the dialog, and its Continue to preview
 * moves on to the rows and this footer.
 */
import { Show } from 'solid-js'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import shell from '../redesignShell/RedesignShell.module.css'
import { ImportMappingStep } from './ImportMappingStep'
import { IMPORT_PREVIEW } from './importPreview.messages'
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
  const mapping = () => props.flow.activeStep() === 'mapping'
  useSheetViewport(props.isOpen)

  return (
    <Show when={props.isOpen()}>
      <div
        class={styles.overlay}
        {...pressBeside(() => {
          props.onClose()
        })}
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
              aria-label={IMPORT_PREVIEW.close}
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
                class={shell.ctrlBtn}
                type="button"
                onClick={props.onClose}
                disabled={props.flow.loading()}
              >
                {WORDS.cancel}
              </button>
              <button
                class={shell.btnPrimary}
                type="button"
                data-test-id="import-execute"
                disabled={props.flow.importAction().disabled}
                onClick={() => void props.flow.handleImport('selected')}
              >
                {props.flow.importAction().label}
              </button>
            </div>
          </Show>
        </div>
      </div>
    </Show>
  )
}
