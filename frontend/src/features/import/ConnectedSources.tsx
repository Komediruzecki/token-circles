/**
 * Connected Sources — saved, re-runnable import origins on the Import page. v1 covers a saved
 * Google-Sheet link with two actions per row:
 *   • Sync         — headless fetch → apply the saved (by-header) mapping → import only new rows
 *                    (execute-side dedup skips anything already imported, so it's safe to re-run).
 *   • Fetch & preview — fetch → Map columns, filled in, then the existing ImportPreviewStep, in a
 *                    modal, to confirm or skip rows.
 * A sheet whose choices a delete marked to check (shared/importChoices.ts check_reason) takes its
 * Sync through Map columns too, and says so at its row until an import clears the mark. So does the
 * Sync of a sheet remembered without a column, with none filled in, until an import remembers one.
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
import { WORDS } from '../../core/words.messages'
import importStyles from '../Import.module.css'
import { DidNotLoad } from '../redesignShell/DidNotLoad'
import { SOURCES } from './connectedSources.messages'
import styles from './ConnectedSources.module.css'
import { createImportFlow } from './importFlow'
import { ImportPreviewModal } from './ImportPreviewModal'
import { createSheetSourceForm } from './sheetSourceForm'
import type { ReadState } from '../../components/Figure'
import type { ImportSource } from '../../core/importSources'
import type { ImportSummary } from './importFlow'

/** Said of a sheet the flow could not read, when it said nothing itself. */
const notRead = () => SOURCES.notRead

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
  const [failed, setFailed] = createSignal<{ id: number; says: () => string } | null>(null)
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
          ? summary.duplicatesSkipped
            ? SOURCES.importedSkipped(summary.imported, { skipped: summary.duplicatesSkipped })
            : SOURCES.imported(summary.imported)
          : summary.duplicatesSkipped
            ? SOURCES.nothingNew(summary.duplicatesSkipped)
            : SOURCES.nothing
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

  /** Map columns in the dialog, with the choices kept for the sheet: the person checks them, then the rows. */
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
      const says = flow.failure() ?? notRead
      setFailed({ id: src.id, says })
      // The row that says it went with its profile.
      if (flow.leftBehind() !== null) addToast(flow.headed(says()), 'error')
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
      if (flow.leftBehind() !== null) addToast(flow.headed(SOURCES.check(reason)), 'warning')
      openMapping()
      return
    }
    // With no column remembered, Sync would bring in nothing and say "Nothing new to import", every
    // time. The person picks the columns instead, until an import has remembered their names. They
    // are not found by name here: a row that came in before takes the amount a Sync reads, so a
    // wrong guess would change it without asking.
    if (flow.remembersNoColumn() && flow.leftBehind() === null) {
      openMapping()
      return
    }
    // 'all' → send every row; the execute-side dedup skips anything already imported, so a
    // re-sync of a growing ledger only lands genuinely new rows and never duplicates.
    await flow.handleImport('all')
    // handleImport swallows failures into flow.error() and never calls onImported. A Sync has
    // no preview or result screen, so without this a rejected import ends in silence — the
    // spinner stops and the button just looks like it did nothing.
    const says = flow.failure()
    if (says) setFailed({ id: src.id, says })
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
      setFailed({ id: src.id, says: flow.failure() ?? notRead })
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
    const ok = await showConfirm(SOURCES.removeAsk({ name: src.label }), {
      danger: true,
      confirmText: SOURCES.remove,
    })
    if (!ok) return
    if (!(await deleteImportSource(src.id))) {
      addToast(SOURCES.notRemoved, 'error')
      return
    }
    setSources((list) => list.filter((s) => s.id !== src.id))
    addToast(SOURCES.removed, 'success')
  }

  async function toggleSchedule(src: ImportSource) {
    const next: ImportSource['schedule'] = src.schedule === 'daily' ? 'manual' : 'daily'
    const updated = await updateImportSource(src.id, { schedule: next })
    if (!updated) {
      addToast(SOURCES.dailyNotSet, 'error')
      return
    }
    setSources((list) => list.map((s) => (s.id === src.id ? { ...s, schedule: next } : s)))
    addToast(next === 'daily' ? SOURCES.dailyOn : SOURCES.dailyOff, 'success')
  }

  const relTime = (iso?: string | null): string => {
    if (!iso) return SOURCES.neverSynced
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return SOURCES.neverSynced
    const s = Math.max(0, Math.round((Date.now() - then) / 1000))
    if (s < 60) return SOURCES.syncedNow
    const m = Math.round(s / 60)
    if (m < 60) return SOURCES.syncedMinutes(m)
    const h = Math.round(m / 60)
    if (h < 24) return SOURCES.syncedHours(h)
    return SOURCES.syncedDays(Math.round(h / 24))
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
            {SOURCES.title}
          </h2>
          <InfoTip overhang label={SOURCES.about} testId="sources-info" text={SOURCES.info} />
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
            {SOURCES.add}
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
              label={SOURCES.link}
              class={styles.addField}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={styles.input}
                  type="url"
                  inputmode="url"
                  placeholder={SOURCES.link}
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
              label={SOURCES.name}
              class={`${styles.addField} ${styles.addLabelField}`}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={styles.input}
                  placeholder={SOURCES.nameHint}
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
              {WORDS.cancel}
            </button>
            <SubmitButton
              class={`${importStyles.btn} ${importStyles.btnPrimary} ${importStyles.btnSm}`}
              busy={addForm.submitting()}
              data-test-id="source-save"
            >
              {SOURCES.save}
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
                  {SOURCES.unread}
                </DidNotLoad>
              }
            >
              <div class={styles.list}>
                <div class={styles.empty}>
                  <Show when={sourcesRead() === 'ready'} fallback={<FigureBar chars={40} />}>
                    {SOURCES.none}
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
                      <span class={styles.live} title={SOURCES.synced} aria-hidden="true" />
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
                    title={SOURCES.dailyAbout}
                    onClick={() => void toggleSchedule(src)}
                  >
                    <span class={styles.dot} aria-hidden="true" />
                    {SOURCES.daily}
                  </button>
                </Show>

                <div
                  class={styles.actions}
                  role="group"
                  aria-label={SOURCES.actions({ name: src.label })}
                >
                  <button
                    class={`${styles.btn} ${styles.sync}`}
                    classList={{ [styles.spin]: isSyncing(src.id) }}
                    type="button"
                    disabled={busy() !== null}
                    aria-label={SOURCES.syncNamed({ name: src.label })}
                    onClick={() => void autoSync(src)}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                    </svg>
                    {isSyncing(src.id) ? SOURCES.syncing : SOURCES.sync}
                  </button>
                  <button
                    class={`${styles.btn} ${styles.preview}`}
                    type="button"
                    disabled={busy() !== null}
                    aria-label={SOURCES.previewNamed({ name: src.label })}
                    onClick={() => void preview(src)}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M1.5 12S5 5 12 5s10.5 7 10.5 7-3.5 7-10.5 7S1.5 12 1.5 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                    {SOURCES.preview}
                  </button>
                </div>

                <button
                  class={styles.rowDelete}
                  type="button"
                  aria-label={SOURCES.removeNamed({ name: src.label })}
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
                      {SOURCES.check(reason())}
                      {src.schedule === 'daily' && canSchedule ? ` ${SOURCES.dailyWaits}` : ''}
                    </p>
                  )}
                </Show>

                <Show when={failed()?.id === src.id ? failed() : null}>
                  {(failure) => (
                    <p class={styles.rowError} role="alert" data-test-id="source-error">
                      {failure().says()}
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
        title={flow.activeStep() === 'mapping' ? SOURCES.checkChoices : SOURCES.previewImport}
        subtitle={activeSource()?.label}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  )
}
