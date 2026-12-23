/**
 * The Bank Imports categorization + transfer rules editor. Rendered on the upload
 * tab, and on the preview step with a Recalculate button that re-runs the transform.
 * Shared by the Import page and the onboarding wizard via the ImportFlow controller.
 *
 * The rules are a form on the kit (components/form), written through to the flow's drafts as they
 * are typed, so an edit made on the upload tab is still there on the preview step. A rule half
 * filled in, a category with no keyword or a signature with no account, is marked at the part
 * that is missing and nothing is saved (core/bankImport/rulesCheck.ts). It used to be dropped on
 * save, beside a "Rules saved." that said otherwise.
 */
import {
  batch,
  createEffect,
  createSignal,
  createUniqueId,
  For,
  Index,
  on,
  onCleanup,
  Show,
} from 'solid-js'
import { reconcile } from 'solid-js/store'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import { createForm } from '../../components/form'
import InfoTip from '../../components/InfoTip'
import {
  loadCategoryRules,
  RULE_GROUPS,
  rulesForGroup,
  saveCategoryRules,
  saveRuleGroup,
} from '../../core/bankImport'
import { checkBankRuleDrafts } from '../../core/bankImport/rulesCheck'
import { getStorageMode } from '../../core/storage/storageFactory'
import styles from '../Import.module.css'
import type { BankImportRulesStrategy } from '../../core/bankImport'
import type { CategoryRuleDraft, CounterpartDraft } from '../../core/bankImport/rulesCheck'
import type { BankRulesImportPreview, ImportFlow } from './importFlow'

interface BankRuleValues {
  categoryRules: CategoryRuleDraft[]
  transferKeywords: string
  counterparts: CounterpartDraft[]
}

/** A rule the form and the flow can each own: its former names copied, not shared. */
const copyRule = (rule: CategoryRuleDraft): CategoryRuleDraft => ({
  category: rule.category,
  keywords: rule.keywords,
  ...(rule.formerly ? { formerly: [...rule.formerly] } : {}),
  ...(rule.loadedCategory !== undefined ? { loadedCategory: rule.loadedCategory } : {}),
})

/**
 * What a rule file changes in the sheet parts the editor does not show: names given a type,
 * account types, handling settings and sub-account phrases. Empty when it changes none, or the
 * answer has no counts.
 */
export function sheetPartsSummary(diff: BankRulesImportPreview['diff']): string {
  const names = diff.nameRolesChanged ?? 0
  const accounts = diff.accountTypesChanged ?? 0
  const settings = diff.handlingChanged ?? []
  const phrases = diff.subAccountPhrasesChanged ?? 0
  return [
    names > 0 ? ` · Types for ${names} ${names === 1 ? 'name' : 'names'}` : '',
    accounts > 0
      ? ` · Account types for ${accounts} ${accounts === 1 ? 'account' : 'accounts'}`
      : '',
    settings.length > 0 ? ` · Handling: ${settings.join(', ')}` : '',
    phrases > 0 ? ` · Sub-account phrases: ${phrases}` : '',
  ].join('')
}

export function BankRulesEditor(props: { flow: ImportFlow; onRecalculate?: () => void }) {
  const flow = props.flow
  const isCloud = () => getStorageMode() === 'self-hosted'
  // Unique per instance: the Import page and the onboarding wizard can both be
  // mounted (keep-alive), and a shared datalist id would cross-wire the combobox.
  const uid = createUniqueId()
  const categoryListId = `bank-category-list-${uid}`
  const mappingSelectId = `bank-mapping-select-${uid}`

  /*
   * Confirmation lives HERE, beside the buttons, not in the page-top banner. The editor sits far
   * down a scrolling step — in onboarding especially — and a message rendered above the fold is a
   * message nobody sees. Cleared after a few seconds; the timer dies with the component.
   */
  const [confirmation, setConfirmation] = createSignal<string | null>(null)
  const [importBusy, setImportBusy] = createSignal(false)
  const [importError, setImportError] = createSignal<string | null>(null)
  const [importStrategy, setImportStrategy] = createSignal<BankImportRulesStrategy>('merge')
  const [pendingImport, setPendingImport] = createSignal<{
    filename: string
    rawText: string
    preview: BankRulesImportPreview
  } | null>(null)
  let fileInputRef: HTMLInputElement | undefined
  let confirmationTimer: ReturnType<typeof setTimeout> | undefined
  const confirm = (text: string) => {
    setConfirmation(text)
    clearTimeout(confirmationTimer)
    confirmationTimer = setTimeout(() => setConfirmation(null), 4000)
  }
  onCleanup(() => {
    clearTimeout(confirmationTimer)
  })

  /** The flow's drafts, as the form holds them. */
  const drafts = (): BankRuleValues => ({
    categoryRules: flow.categoryRuleDraft.map(copyRule),
    transferKeywords: flow.transferKeywordDraft(),
    counterparts: flow.counterpartDraft.map((counterpart) => ({
      signature: counterpart.signature,
      account: counterpart.account,
    })),
  })
  // What a save that passes does next: confirm beside the buttons, or, from Recalculate, run the
  // preview again with the rules it saved.
  const confirmSaved = () => {
    confirm('Rules saved.')
  }
  const runRecalculate = () => {
    props.onRecalculate?.()
  }
  let afterSave = confirmSaved
  const form = createForm<BankRuleValues, () => void>({
    initial: drafts(),
    check: (values) => checkBankRuleDrafts(values),
    // The drafts are the form's values already: they are written through as they are typed.
    send: async () => {
      const next = afterSave
      const outcome = await flow.saveBankRules()
      if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
        throw new Error(outcome.error)
      }
      return next
    },
    // Saving loads the rules back as the flow keeps them, without a rule left wholly empty and
    // with each list of keywords written out the same way: the form starts over from them.
    saved: (next) => {
      form.reset(drafts())
      next()
    },
    failure: "Couldn't save the rules. Try again.",
  })
  // The flow loads its drafts again without the form: when it first reaches them (the onboarding
  // wizard mounts this before it does), on a reset to defaults, another mapping group, another
  // profile. The form starts over from them; an edit typed here is already in them. Not while the
  // form saves: the save loads them too, and a reset then would drop its answer.
  createEffect(
    on(
      () => JSON.stringify(drafts()),
      (now) => {
        if (!form.submitting() && now !== JSON.stringify(form.values)) form.reset(drafts())
      }
    )
  )

  const setRules = (rules: CategoryRuleDraft[]) => {
    batch(() => {
      form.set('categoryRules', rules)
      flow.setCategoryRuleDraft(reconcile(rules.map(copyRule)))
    })
  }
  const setRule = (index: number, field: 'category' | 'keywords', text: string) => {
    setRules(
      // The names a rule gave before stay through any typing: the save decides whether its
      // category is another one (savedFormerNames).
      form.values.categoryRules.map((rule, i) =>
        i === index ? { ...copyRule(rule), [field]: text } : rule
      )
    )
  }
  const setCounterparts = (counterparts: CounterpartDraft[]) => {
    batch(() => {
      form.set('counterparts', counterparts)
      flow.setCounterpartDraft(reconcile(counterparts.map((counterpart) => ({ ...counterpart }))))
    })
  }
  const setCounterpart = (index: number, field: keyof CounterpartDraft, text: string) => {
    setCounterparts(
      form.values.counterparts.map((counterpart, i) =>
        i === index ? { ...counterpart, [field]: text } : counterpart
      )
    )
  }
  const recalculate = () => {
    // The kit calls `send` before its first await, so the save it starts here is the one that
    // reads this.
    afterSave = runRecalculate
    void form.submit()
    afterSave = confirmSaved
  }

  const runImportPreview = async (
    rawText: string,
    filename: string,
    strategy: BankImportRulesStrategy
  ) => {
    if (!flow.previewBankRulesImport) return
    setImportBusy(true)
    setImportError(null)
    try {
      const outcome = await flow.previewBankRulesImport(rawText, filename, strategy)
      if (!outcome.ok) {
        setImportError(outcome.error)
        setPendingImport(null)
        return
      }
      setPendingImport({ filename, rawText, preview: outcome.data })
    } finally {
      setImportBusy(false)
    }
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    const rawText = await file.text()
    await runImportPreview(rawText, file.name, importStrategy())
  }

  const applyPendingImport = async () => {
    const pending = pendingImport()
    if (!pending || !flow.applyBankRulesImport) return
    setImportBusy(true)
    setImportError(null)
    try {
      const outcome = await flow.applyBankRulesImport(
        pending.rawText,
        pending.filename,
        importStrategy()
      )
      if (!outcome.ok) {
        setImportError(outcome.error)
        return
      }
      setPendingImport(null)
      confirm('Rules imported and synced.')
      props.onRecalculate?.()
    } finally {
      setImportBusy(false)
    }
  }

  const meta = () => flow.syncedRulesMeta?.() ?? null
  const legacyLocal = () => flow.hasLegacyLocalRules?.() ?? false
  const conflict = () => flow.rulesConflict?.() ?? null
  const syncError = () => flow.rulesSyncError?.() ?? null

  const handleExport = async (format: 'json' | 'csv') => {
    setImportError(null)
    const outcome = await flow.exportBankRules?.(format)
    if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
      setImportError(outcome.error)
    }
  }

  return (
    <div class={styles.rulesWrap}>
      <div class={styles.rulesToolbar}>
        <button
          type="button"
          class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
          data-test-id="bank-rules-toggle"
          onClick={() => flow.setShowBankRules(!flow.showBankRules())}
        >
          {flow.showBankRules() ? 'Hide' : 'Edit'} categorization &amp; transfer rules
        </button>
        <Show when={meta()}>
          {(info) => (
            <span data-test-id="bank-rules-sync-summary" class={styles.rulesSyncSummary}>
              {info().baseGroup === 'worldwide' ? 'Worldwide' : 'Croatian'}
              {' · '}
              {info().mode === 'extend' ? 'Extend built-in' : 'Custom full set'}
              {' · '}
              {info().hasStoredRules
                ? `${info().customCategoryRuleCount} custom ${info().customCategoryRuleCount === 1 ? 'rule' : 'rules'} (${info().effectiveKeywordCount} active keywords)`
                : `${info().effectiveKeywordCount} built-in keywords`}
            </span>
          )}
        </Show>
      </div>

      <Show when={conflict()}>
        {(info) => (
          <div data-test-id="bank-rules-conflict-banner" class={styles.rulesBanner} role="status">
            <span class={styles.rulesBannerText}>
              {isCloud()
                ? `This browser has custom rules (${info().localCategoryRuleCount} rules) that differ from your synced account rules. Merge them or switch to the account copy?`
                : `This browser has cached rules (${info().localCategoryRuleCount} rules) that differ from the stored profile rules. Merge them or use the stored copy?`}
            </span>
            <div class={styles.rulesBannerActions}>
              <button
                type="button"
                class={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                data-test-id="bank-rules-conflict-merge"
                onClick={() => {
                  setImportError(null)
                  void flow.mergeLocalRulesIntoServer?.().then((outcome) => {
                    if (outcome && !outcome.ok) {
                      setImportError(outcome.error)
                      return
                    }
                    confirm('Local rules merged.')
                  })
                }}
              >
                Merge local rules
              </button>
              <button
                type="button"
                class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                data-test-id="bank-rules-conflict-server"
                onClick={() => {
                  flow.keepServerRules?.()
                  confirm(isCloud() ? 'Loaded account rules.' : 'Loaded stored rules.')
                }}
              >
                {isCloud() ? 'Use account rules' : 'Use stored rules'}
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={legacyLocal()}>
        <div data-test-id="bank-rules-legacy-banner" class={styles.rulesBanner}>
          <span class={styles.rulesBannerText}>
            {isCloud()
              ? 'Local browser rules found for this profile. Sync them to your account so they follow every device and API import.'
              : 'Older browser-cached rules found for this profile. Save them to profile storage so export and import include them.'}
          </span>
          <div class={styles.rulesBannerActions}>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
              data-test-id="bank-rules-sync-legacy"
              onClick={() => {
                setImportError(null)
                void flow.syncLegacyLocalRules?.().then((outcome) => {
                  if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
                    setImportError(outcome.error)
                    return
                  }
                  confirm(
                    isCloud() ? 'Local rules synced to account.' : 'Local rules saved to profile.'
                  )
                })
              }}
            >
              {isCloud() ? 'Sync to account' : 'Save to profile'}
            </button>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
              onClick={() => {
                flow.dismissLegacyLocalRules?.()
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      </Show>

      <Show when={flow.showBankRules()}>
        <form {...form.attrs} data-test-id="bank-rules-form" class={styles.rulesForm}>
          <FormNotice form={form} />
          <Show when={flow.exportBankRules || flow.previewBankRulesImport}>
            <div data-test-id="bank-rules-io-bar" class={styles.rulesIoBar}>
              <span class={styles.rulesSyncSummary}>
                {isCloud()
                  ? 'Rules sync per profile and apply to browser, API, and MCP statement imports.'
                  : 'Rules are stored per profile in this browser and can be exported or imported as JSON or CSV.'}
              </span>
              <div class={styles.rulesIoActions}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  data-test-id="bank-rules-import-input"
                  class={styles.visuallyHidden}
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0]
                    e.currentTarget.value = ''
                    void handleImportFile(file)
                  }}
                />
                <Show when={flow.previewBankRulesImport}>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
                    data-test-id="bank-rules-import-btn"
                    disabled={importBusy()}
                    onClick={() => fileInputRef?.click()}
                  >
                    Import JSON / CSV
                  </button>
                </Show>
                <Show when={flow.exportBankRules}>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm}`}
                    data-test-id="bank-rules-export-json"
                    onClick={() => {
                      void handleExport('json')
                    }}
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                    data-test-id="bank-rules-export-csv"
                    onClick={() => {
                      void handleExport('csv')
                    }}
                  >
                    Export CSV
                  </button>
                </Show>
              </div>
            </div>
            <details class={styles.rulesGuide} data-test-id="bank-rules-guide">
              <summary class={styles.rulesGuideSummary}>How rules export &amp; import work</summary>
              <div class={styles.rulesGuideBody}>
                <p>
                  <strong>Extend vs. Replace:</strong> By default (<em>Extend built-in</em>), only
                  your added keywords and category overrides are saved on top of the selected
                  built-in group, so future merchant updates keep arriving automatically. Removing
                  built-in keywords switches to a standalone custom full set (<em>Replace</em>).
                </p>
                <p>
                  <strong>JSON vs. CSV:</strong> Export JSON backs up the full profile rule set
                  (mode, base group, category rules, transfer counterparts, and how a sheet import
                  reads names, account types and rows). Export CSV creates a two-column{' '}
                  <code>category,keyword</code> sheet for quick spreadsheet editing.
                </p>
                <p>
                  <strong>Import preview:</strong> Uploading a file always previews changes before
                  saving. <em>Merge with existing</em> adds new keywords and moves reassigned ones
                  without removing your other rules; <em>Replace stored rules</em> replaces the
                  entire saved set.
                </p>
              </div>
            </details>
          </Show>

          <Show when={importError() || syncError()}>
            <p data-test-id="bank-rules-import-error" role="alert" class={styles.rulesError}>
              {importError() || syncError()}
            </p>
          </Show>

          <Show when={pendingImport()}>
            {(pending) => (
              <div data-test-id="bank-rules-import-preview" class={styles.rulesImportPreview}>
                <div class={styles.rulesImportHeader}>
                  <strong class={styles.rulesImportTitle}>
                    Preview import: {pending().filename}
                  </strong>
                  <label class={styles.rulesStrategyLabel}>
                    Strategy
                    <select
                      class={styles.pageSize}
                      data-test-id="bank-rules-import-strategy"
                      value={importStrategy()}
                      onChange={(e) => {
                        const nextStrategy = e.currentTarget.value as BankImportRulesStrategy
                        setImportStrategy(nextStrategy)
                        void runImportPreview(pending().rawText, pending().filename, nextStrategy)
                      }}
                    >
                      <option value="merge">Merge with existing</option>
                      <option value="replace">Replace stored rules</option>
                    </select>
                  </label>
                </div>
                <p class={styles.rulesDiffSummary}>
                  +{pending().preview.diff.addedKeywords} keywords
                  {pending().preview.diff.addedCategories.length > 0
                    ? ` · New categories: ${pending().preview.diff.addedCategories.join(', ')}`
                    : ''}
                  {pending().preview.diff.updatedCategories.length > 0
                    ? ` · Updated: ${pending().preview.diff.updatedCategories.join(', ')}`
                    : ''}
                  {pending().preview.diff.addedCounterparts > 0
                    ? ` · +${pending().preview.diff.addedCounterparts} counterparts`
                    : ''}
                  {sheetPartsSummary(pending().preview.diff)}
                </p>
                <Show when={pending().preview.diff.warnings.length > 0}>
                  <ul class={styles.rulesWarnings}>
                    <For each={pending().preview.diff.warnings}>{(w) => <li>{w}</li>}</For>
                  </ul>
                </Show>
                <div class={styles.rulesFooterActions}>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                    data-test-id="bank-rules-import-apply"
                    disabled={importBusy()}
                    onClick={() => void applyPendingImport()}
                  >
                    Apply import
                  </button>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                    onClick={() => {
                      setPendingImport(null)
                      setImportError(null)
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </Show>
          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <label for={mappingSelectId}>Mapping</label>
              <InfoTip
                text="Choose the base rules: Croatian merchants, or a general Worldwide (English) set. Switching replaces the editable rules below with that set; refine them afterward."
                testId="bank-rules-mapping-info"
                onLabel
              />
            </div>
            <select
              id={mappingSelectId}
              class={styles.pageSize}
              value={flow.ruleGroup()}
              onChange={(e) => {
                const id = e.currentTarget.value
                // Switching re-seeds the rules to the group's defaults; warn first if the user
                // has edited their rules, so a stray dropdown change can't silently wipe them.
                const customized =
                  JSON.stringify(loadCategoryRules()) !==
                  JSON.stringify(rulesForGroup(flow.ruleGroup()))
                if (
                  customized &&
                  !window.confirm(
                    "Switching the mapping replaces your edited category rules with the selected group's defaults. Your edits will be lost. Continue?"
                  )
                ) {
                  e.currentTarget.value = flow.ruleGroup()
                  return
                }
                if (flow.switchRuleGroup) {
                  flow.switchRuleGroup(id)
                } else {
                  flow.setRuleGroup(id)
                  saveRuleGroup(id)
                  saveCategoryRules(rulesForGroup(id))
                  flow.loadBankRules()
                }
                props.onRecalculate?.()
              }}
            >
              <For each={RULE_GROUPS}>{(g) => <option value={g.id}>{g.label}</option>}</For>
            </select>
          </div>
          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <span>Category keyword rules</span>
              <InfoTip
                text="A transaction gets the category whose longest matching keyword appears in its description (most specific wins). Pick an existing category or type a new one; comma-separate keywords, and put one in [brackets] to match only the whole word."
                testId="bank-rules-category-info"
                onLabel
              />
            </div>
            <div class={styles.rulesStack}>
              <Index each={form.values.categoryRules}>
                {(rule, i) => (
                  <div class={styles.ruleRow} data-test-id="bank-rule-row">
                    <Field
                      form={form}
                      name={`categoryRules.${i}.category`}
                      label="Category"
                      class={styles.ruleCategoryField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          list={categoryListId}
                          placeholder="Category (pick or type)"
                          value={rule().category}
                          onInput={(e) => {
                            setRule(i, 'category', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <Field
                      form={form}
                      name={`categoryRules.${i}.keywords`}
                      label="Keywords"
                      class={styles.ruleKeywordsField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          placeholder="keyword1, keyword2, ..."
                          value={rule().keywords}
                          onInput={(e) => {
                            setRule(i, 'keywords', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <button
                      type="button"
                      class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                      onClick={() => {
                        setRules(form.values.categoryRules.filter((_, j) => j !== i))
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </Index>
              <datalist id={categoryListId}>
                <For each={flow.bankCategories()}>{(c) => <option value={c} />}</For>
              </datalist>
            </div>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm} ${styles.rulesAddBtn}`}
              onClick={() => {
                setRules([...form.values.categoryRules, { category: '', keywords: '' }])
              }}
            >
              Add category rule
            </button>
          </div>

          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <span>Transfer rules</span>
              <InfoTip
                text="A movement is treated as a transfer when its text contains one of these keywords or one of your account names. Map a counterpart signature (a keyword or a card's last 4 digits) to the account it represents so both sides are linked."
                testId="bank-rules-transfer-info"
                onLabel
              />
            </div>
            <Field
              form={form}
              name="transferKeywords"
              label="Transfer keywords"
              class={styles.ruleTransferField}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={`${styles.ruleField} ${styles.ruleTransferInput}`}
                  placeholder="Transfer keywords: top-up, transfer, ibkr, ..."
                  value={form.values.transferKeywords}
                  onInput={(e) => {
                    const text = e.currentTarget.value
                    batch(() => {
                      form.set('transferKeywords', text)
                      flow.setTransferKeywordDraft(text)
                    })
                  }}
                />
              )}
            </Field>
            <div class={styles.rulesStack}>
              <Index each={form.values.counterparts}>
                {(counterpart, i) => (
                  <div class={styles.ruleRow} data-test-id="bank-counterpart-row">
                    <Field
                      form={form}
                      name={`counterparts.${i}.signature`}
                      label="Signature"
                      class={styles.ruleSignatureField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          placeholder="Signature (e.g. 1111)"
                          value={counterpart().signature}
                          onInput={(e) => {
                            setCounterpart(i, 'signature', e.currentTarget.value)
                          }}
                        />
                      )}
                    </Field>
                    <span class={styles.ruleArrow} aria-hidden="true">
                      →
                    </span>
                    <Field
                      form={form}
                      name={`counterparts.${i}.account`}
                      label="Account"
                      class={styles.ruleAccountField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <select
                          {...control}
                          class={styles.mappingSelect}
                          value={counterpart().account}
                          onChange={(e) => {
                            setCounterpart(i, 'account', e.currentTarget.value)
                          }}
                        >
                          <option value="">Account…</option>
                          <For each={flow.bankAccounts()}>
                            {(a) => (
                              <option value={a.name} selected={a.name === counterpart().account}>
                                {a.name}
                              </option>
                            )}
                          </For>
                        </select>
                      )}
                    </Field>
                    <button
                      type="button"
                      class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                      onClick={() => {
                        setCounterparts(form.values.counterparts.filter((_, j) => j !== i))
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </Index>
            </div>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnOutline} ${styles.btnSm} ${styles.rulesAddBtn}`}
              onClick={() => {
                setCounterparts([...form.values.counterparts, { signature: '', account: '' }])
              }}
            >
              Add counterpart
            </button>
          </div>

          <div class={styles.rulesFooterActions}>
            <Show when={props.onRecalculate}>
              <button
                type="button"
                class={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`}
                disabled={flow.loading()}
                onClick={recalculate}
              >
                Recalculate preview
              </button>
            </Show>
            <SubmitButton
              class={`${styles.btn} ${props.onRecalculate ? styles.btnOutline : styles.btnPrimary} ${styles.btnSm}`}
              busy={form.submitting()}
              data-test-id="bank-rules-save"
            >
              Save rules
            </SubmitButton>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
              onClick={() => {
                setImportError(null)
                void Promise.resolve(flow.resetBankRules()).then((outcome) => {
                  if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
                    setImportError(outcome.error)
                    return
                  }
                  confirm('Rules reset to defaults.')
                })
              }}
            >
              Reset to defaults
            </button>
            <Show when={confirmation()}>
              <span
                class={styles.inlineConfirmation}
                data-test-id="bank-rules-confirmation"
                role="status"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  aria-hidden="true"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                {confirmation()}
              </span>
            </Show>
          </div>
        </form>
      </Show>
    </div>
  )
}
