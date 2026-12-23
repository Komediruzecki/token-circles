/**
 * Connected Sources — saved, re-runnable import origins on the Import page. v1 covers a saved
 * Google-Sheet link with two actions per row:
 *   • Auto sync    — headless fetch → apply the saved (by-header) mapping → import only new rows
 *                    (execute-side dedup skips anything already imported, so it's safe to re-run).
 *   • Fetch & preview — fetch → Map columns, filled in, then the existing ImportPreviewStep, in a
 *                    modal, to confirm or skip rows.
 * A sheet whose choices a delete marked to check (shared/importChoices.ts check_reason) takes its
 * Sync through Map columns too, and says so at its row until an import clears the mark.
 *
 * It owns one hidden import flow (createImportFlow) and drives it; nothing is rebuilt — mapping,
 * preview, dedup and the execute path are the same code the Import page uses.
 */
import { createSignal, For, Show } from 'solid-js'
import { FigureBar } from '../../components/Figure'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { useAppState } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { entityVersion } from '../../core/dataVersions'
import { deleteImportSource, listImportSources, updateImportSource } from '../../core/importSources'
import { refetchOnActive } from '../../core/pageVisibility'
import { getStorageMode } from '../../core/storage/storageFactory'
import { addToast } from '../../core/toastStore'
import importStyles from '../Import.module.css'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import styles from './ConnectedSources.module.css'
import { createImportFlow } from './importFlow'
import { ImportPreviewModal } from './ImportPreviewModal'
import { createSheetSourceForm } from './sheetSourceForm'
import type { ImportCheckReason } from '../../../../shared/importChoices'
import type { ReadState } from '../../components/Figure'
import type { ImportSource } from '../../core/importSources'
import type { ImportSummary } from './importFlow'

/** A sheet the flow could not read, when it said nothing itself. */
const SHEET_NOT_READ = "Couldn't read the sheet. Try again."

/**
 * Why a saved sheet's Sync opens Map columns before it imports, said at its row while the mark is
 * set (F4): its rows were deleted, or a saved copy of it was removed.
 */
export const CHECK_REASON_ROWS: Record<ImportCheckReason, string> = {
  deleted:
    'Rows from this sheet were deleted. Sync opens Map columns first, so you can check its choices before the rows come back.',
  removed:
    'This sheet was removed from your saved sheets. Sync opens Map columns first, so you can check its choices.',
}

/** Said after the reason on a sheet that syncs daily: the Worker's sync waits (import-sync.ts). */
export const CHECK_DAILY_WAITS = 'The daily sync skips it until you import it.'

export function ConnectedSources(props: {
  /** Before a Sync's or a preview's import runs: the page's card goes (Import.tsx). */
  beforeImport?: () => Promise<void>
  /** Its import landed: the page's card takes its result. */
  onImported?: (summary: ImportSummary) => void
  /** The saved sheets were read: how many there are. */
  onRead?: (count: number) => void
}) {
  const [sources, setSources] = createSignal<ImportSource[]>([])
  /** The saved sheets' read: "No saved sheets yet" waits for an answer that says so. */
  const [sourcesRead, setSourcesRead] = createSignal<ReadState>('waiting')
  const [showAdd, setShowAdd] = createSignal(false)
  const [busy, setBusy] = createSignal<{ id: number; action: 'sync' | 'preview' } | null>(null)
  const [previewOpen, setPreviewOpen] = createSignal(false)
  const [activeSource, setActiveSource] = createSignal<ImportSource | null>(null)
  // What went wrong with a source's last Sync or Fetch & preview, said at its row until the next
  // try (review of 19 Nov): a toast was gone in six seconds, from the corner of the screen.
  const [failed, setFailed] = createSignal<{ id: number; message: string } | null>(null)
  // The daily auto-sync runs on the Worker cron, so only offer it in self-hosted / cloud mode.
  const canSchedule = getStorageMode() !== 'serverless'

  // A hidden flow this section drives. autoResetAfterImport off so we control the modal lifecycle.
  const flow = createImportFlow({
    autoResetAfterImport: false,
    beforeImport: () => props.beforeImport?.() ?? Promise.resolve(),
    onImported: (summary) => {
      props.onImported?.(summary)
      const src = activeSource()
      if (src) {
        const now = new Date().toISOString()
        void updateImportSource(src.id, { last_synced_at: now }, src.profile_id)
        // The import cleared the mark with the choices it kept (importFlow.ts rememberChoices).
        setSources((list) =>
          list.map((s) => (s.id === src.id ? { ...s, last_synced_at: now, check_reason: null } : s))
        )
      }
      setPreviewOpen(false)
      // Another profile is open by now: the flow has said how this one's import went.
      if (flow.leftBehind() !== null) return
      const text =
        summary.imported > 0
          ? `${summary.imported} imported${summary.duplicatesSkipped ? ` · ${summary.duplicatesSkipped} skipped` : ''}`
          : summary.duplicatesSkipped
            ? `Nothing new: ${summary.duplicatesSkipped} already imported`
            : 'Nothing new to import'
      addToast(text, summary.imported > 0 ? 'success' : 'info')
    },
  })

  // The Import page mounts once per session, so the list follows the profile and the writes that
  // change it, and resume picks up what another device or the Worker's daily sync changed.
  const state = useAppState()
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('import-sources')],
    () => {
      void refresh()
    }
  )

  async function refresh() {
    let list: ImportSource[]
    try {
      list = await listImportSources()
    } catch {
      // The list from before stays; without one, neither rows nor "No saved sheets yet".
      if (sourcesRead() !== 'ready') setSourcesRead('failed')
      return
    }
    setSources(list)
    setSourcesRead('ready')
    props.onRead?.(list.length)
  }

  // The values a Category column holds are typed with the profile's accounts, its categories and
  // the roles its rule set gives names (importFlow.ts typeHints), as Map columns and the daily sync
  // type them. This flow is not the Import page's (Import.tsx loads its own), so Sync, Fetch &
  // preview and Add a sheet read them here, and follow the writes that change them.
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('accounts')],
    () => {
      void flow.loadBankAccounts()
    }
  )
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('categories')],
    () => {
      void flow.loadBankCategories()
    }
  )
  refetchOnActive(
    'import',
    () => [state.profileVersion, entityVersion('import-rules')],
    () => {
      void flow.loadRuleParts()
    }
  )

  /** Map columns, filled in, in the dialog: the person checks the choices, then the rows. */
  function openMapping() {
    flow.setActiveStep('mapping')
    setBusy(null)
    setPreviewOpen(true)
  }

  function prime(src: ImportSource) {
    flow.resetForm()
    flow.setConnectionRef(String(src.id))
    flow.setActiveImportTab('google-sheets')
    flow.setSheetUrl(src.config?.url ?? '')
    flow.setSelectedSheet(src.config?.sheetName ?? '')
  }

  /** Reads the sheet and imports it, both for the profile Sync was pressed on. */
  const autoSync = (src: ImportSource) => flow.forThisProfile(() => syncNow(src))

  async function syncNow(src: ImportSource) {
    if (busy()) return
    setBusy({ id: src.id, action: 'sync' })
    setFailed(null)
    setActiveSource(src)
    prime(src)
    const ok = await flow.fetchGoogleSheet({ navigate: false })
    if (!ok) {
      const message = flow.error() ?? SHEET_NOT_READ
      setFailed({ id: src.id, message })
      // The row that says it went with its profile.
      if (flow.leftBehind() !== null) addToast(flow.headed(message), 'error')
      setBusy(null)
      return
    }
    // Every choice the last import of this sheet made, or the sheet's own mapping and types when no
    // import has remembered any (importFlow.ts applySheetChoices).
    flow.applySheetChoices(src.mapping ?? undefined, src.category_types ?? undefined)
    // A delete marked the sheet's choices to check: Sync opens them in Map columns rather than
    // bring the rows back unchecked, and the import run from there clears the mark.
    const reason = flow.rememberedChoices()?.check_reason
    if (reason) {
      // The profile it is another's by now cannot check them: that one's row says it too.
      if (flow.leftBehind() !== null) addToast(flow.headed(CHECK_REASON_ROWS[reason]), 'warning')
      openMapping()
      return
    }
    // 'all' → send every row; the execute-side dedup skips anything already imported, so a
    // re-sync of a growing ledger only lands genuinely new rows and never duplicates.
    await flow.handleImport('all')
    // handleImport swallows failures into flow.error() and never calls onImported. Auto sync has
    // no preview or result screen, so without this a rejected import ends in silence — the
    // spinner stops and the button just looks like it did nothing.
    const importError = flow.error()
    if (importError) setFailed({ id: src.id, message: importError })
    setBusy(null)
  }

  async function preview(src: ImportSource) {
    if (busy()) return
    setBusy({ id: src.id, action: 'preview' })
    setFailed(null)
    setActiveSource(src)
    prime(src)
    const ok = await flow.fetchGoogleSheet({ navigate: false })
    if (!ok) {
      setFailed({ id: src.id, message: flow.error() ?? SHEET_NOT_READ })
      setBusy(null)
      return
    }
    // Map columns first, filled in, mark or not: the preview follows Continue to preview.
    flow.applySheetChoices(src.mapping ?? undefined, src.category_types ?? undefined)
    openMapping()
  }

  // "Add a sheet": the link and a name, checked before anything is sent, and a sheet that cannot
  // be read or saved marked at its field (sheetSourceForm.ts).
  const addForm = createSheetSourceForm({
    flow,
    onSaved: (created) => {
      setSources((list) => [created, ...list])
      closeAdd()
    },
  })

  function closeAdd() {
    addForm.reset()
    setShowAdd(false)
  }

  async function removeSource(src: ImportSource) {
    const ok = await showConfirm(
      `Remove "${src.label}"? This deletes only the saved link. Your imported transactions stay.`,
      { danger: true, confirmText: 'Remove' }
    )
    if (!ok) return
    if (!(await deleteImportSource(src.id))) {
      addToast('Could not remove the source', 'error')
      return
    }
    setSources((list) => list.filter((s) => s.id !== src.id))
    addToast('Source removed', 'success')
  }

  async function toggleSchedule(src: ImportSource) {
    const next: ImportSource['schedule'] = src.schedule === 'daily' ? 'manual' : 'daily'
    const updated = await updateImportSource(src.id, { schedule: next })
    if (!updated) {
      addToast('Could not change the schedule', 'error')
      return
    }
    setSources((list) => list.map((s) => (s.id === src.id ? { ...s, schedule: next } : s)))
    addToast(
      next === 'daily' ? 'This sheet will auto-sync daily' : 'Daily auto-sync turned off',
      'success'
    )
  }

  const relTime = (iso?: string | null): string => {
    if (!iso) return 'never synced'
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return 'never synced'
    const s = Math.max(0, Math.round((Date.now() - then) / 1000))
    if (s < 60) return 'synced just now'
    const m = Math.round(s / 60)
    if (m < 60) return `synced ${m}m ago`
    const h = Math.round(m / 60)
    if (h < 24) return `synced ${h}h ago`
    return `synced ${Math.round(h / 24)}d ago`
  }

  // When it last synced. It led with six characters of the sheet's id and its tab's gid, which
  // say nothing to a person: the label names the sheet.
  const sheetMeta = (src: ImportSource): string => relTime(src.last_synced_at)

  const isSyncing = (id: number) => busy()?.id === id && busy()?.action === 'sync'

  return (
    <div class={styles.section} data-test-id="connected-sources">
      <div class={styles.head}>
        {/* Not "or Publish": neither runtime can fetch a published link (importSourceSchema). */}
        <InfoTipRow>
          <h2 class={styles.title}>
            <span class={styles.kickerDot} aria-hidden="true" />
            Connected sources
          </h2>
          <InfoTip
            overhang
            label="About connected sources"
            testId="sources-info"
            text="Share the sheet so anyone with the link can view it. We fetch it once to remember its columns."
          />
        </InfoTipRow>
        <Show when={!showAdd()}>
          <button class={styles.addBtn} type="button" onClick={() => setShowAdd(true)}>
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path stroke-linecap="round" d="M12 5v14M5 12h14" />
            </svg>
            Add a sheet
          </button>
        </Show>
      </div>

      <Show when={showAdd()}>
        <form class={styles.addForm} {...addForm.attrs} data-test-id="source-add-form">
          <FormNotice form={addForm} />
          <div class={styles.addRow}>
            <Field
              form={addForm}
              name="url"
              label="Google Sheets link"
              class={styles.addField}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={styles.input}
                  type="url"
                  inputmode="url"
                  placeholder="Google Sheets link"
                  required
                  data-test-id="source-url-input"
                  value={addForm.values.url}
                  onInput={(e) => addForm.set('url', e.currentTarget.value)}
                />
              )}
            </Field>
            <Field
              form={addForm}
              name="label"
              label="Name"
              class={`${styles.addField} ${styles.addLabelField}`}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={styles.input}
                  placeholder="Name (optional)"
                  data-test-id="source-label-input"
                  value={addForm.values.label}
                  onInput={(e) => addForm.set('label', e.currentTarget.value)}
                />
              )}
            </Field>
          </div>
          <div class={styles.addActions}>
            <button
              class={`${importStyles.btn} ${importStyles.btnGhost} ${importStyles.btnSm}`}
              type="button"
              disabled={addForm.submitting()}
              onClick={closeAdd}
            >
              Cancel
            </button>
            <SubmitButton
              class={`${importStyles.btn} ${importStyles.btnPrimary} ${importStyles.btnSm}`}
              busy={addForm.submitting()}
              data-test-id="source-save"
            >
              Save sheet
            </SubmitButton>
          </div>
        </form>
      </Show>

      <Show
        when={sources().length > 0}
        fallback={
          <Show when={!showAdd()}>
            <Show
              when={sourcesRead() !== 'failed'}
              fallback={
                <DidNotLoad testId="connected-sources" onRetry={() => void refresh()}>
                  Your saved sheets didn't load.
                </DidNotLoad>
              }
            >
              <div class={styles.list}>
                <div class={styles.empty}>
                  <Show when={sourcesRead() === 'ready'} fallback={<FigureBar chars={40} />}>
                    No saved sheets yet. Add a Google Sheets link to sync it with one click.
                  </Show>
                </div>
              </div>
            </Show>
          </Show>
        }
      >
        <div class={styles.list}>
          <For each={sources()}>
            {(src) => (
              <div class={styles.row}>
                <div class={styles.glyph} aria-hidden="true">
                  <svg
                    width="21"
                    height="21"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <rect x="4" y="3" width="16" height="18" rx="2.5" />
                    <path d="M4 9h16M4 15h16M10 3v18" />
                  </svg>
                </div>
                <div class={styles.meta}>
                  <div class={styles.name}>
                    {src.label}
                    <Show when={src.last_synced_at}>
                      <span class={styles.live} title="synced" aria-hidden="true" />
                    </Show>
                  </div>
                  <div class={styles.sub}>{sheetMeta(src)}</div>
                </div>

                <Show when={canSchedule}>
                  <button
                    class={styles.schedulePill}
                    classList={{ [styles.on]: src.schedule === 'daily' }}
                    type="button"
                    disabled={busy() !== null}
                    aria-pressed={src.schedule === 'daily' ? 'true' : 'false'}
                    title="Auto-sync this sheet once a day on the server"
                    onClick={() => void toggleSchedule(src)}
                  >
                    <span class={styles.dot} aria-hidden="true" />
                    Daily
                  </button>
                </Show>

                <div class={styles.capsule} role="group" aria-label={`Actions for ${src.label}`}>
                  <button
                    class={`${styles.btn} ${styles.sync}`}
                    classList={{ [styles.spin]: isSyncing(src.id) }}
                    type="button"
                    disabled={busy() !== null}
                    aria-label={`Auto sync ${src.label}`}
                    onClick={() => void autoSync(src)}
                  >
                    <svg
                      class={styles.ring}
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="12"
                        cy="12"
                        r="8.5"
                        stroke="rgba(238,244,255,.35)"
                        stroke-width="1.6"
                      />
                      <path
                        d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5"
                        stroke="#eef4ff"
                        stroke-width="1.9"
                        stroke-linecap="round"
                      />
                      <path
                        d="M20.5 12l2.2-2.6M20.5 12l-2.7-2"
                        stroke="#eef4ff"
                        stroke-width="1.9"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <circle cx="12" cy="12" r="1.7" fill="#eef4ff" />
                    </svg>
                    {isSyncing(src.id) ? 'Syncing…' : 'Auto sync'}
                  </button>
                  <span class={styles.divide} />
                  <button
                    class={`${styles.btn} ${styles.prev}`}
                    type="button"
                    disabled={busy() !== null}
                    aria-label={`Fetch and preview ${src.label}`}
                    onClick={() => void preview(src)}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <rect
                        x="3.5"
                        y="4"
                        width="17"
                        height="16"
                        rx="2.5"
                        stroke="currentColor"
                        stroke-width="1.5"
                      />
                      <path d="M3.5 9.2h17" stroke="currentColor" stroke-width="1.3" />
                      <path
                        class={styles.scan}
                        d="M6 13h9M6 16h6"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                      />
                    </svg>
                    Preview
                  </button>
                </div>

                <button
                  class={styles.rowDelete}
                  type="button"
                  aria-label={`Remove ${src.label}`}
                  disabled={busy() !== null}
                  onClick={() => void removeSource(src)}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M4 7h16M10 11v6M14 11v6M5 7l1 13a2 2 0 002 2h8a2 2 0 002-2l1-13M9 7V4h6v3" />
                  </svg>
                </button>

                <Show when={src.check_reason}>
                  {(reason) => (
                    <p class={styles.rowCheck} data-test-id="source-check">
                      {CHECK_REASON_ROWS[reason()]}
                      {src.schedule === 'daily' && canSchedule ? ` ${CHECK_DAILY_WAITS}` : ''}
                    </p>
                  )}
                </Show>

                <Show when={failed()?.id === src.id ? failed() : null}>
                  {(failure) => (
                    <p class={styles.rowError} role="alert" data-test-id="source-error">
                      {failure().message}
                    </p>
                  )}
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>

      <ImportPreviewModal
        flow={flow}
        isOpen={previewOpen}
        title={flow.activeStep() === 'mapping' ? 'Check the choices' : 'Preview import'}
        subtitle={activeSource()?.label}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  )
}
