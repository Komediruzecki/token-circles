/**
 * The Bank imports categorization + transfer rules editor. Rendered on the upload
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
import { slots, withSlots } from '../../core/richText'
import { getStorageMode } from '../../core/storage/storageFactory'
import { WORDS } from '../../core/words.messages'
import styles from '../Import.module.css'
import { BANK_RULES } from './bankRules.messages'
import type { BankImportRulesStrategy } from '../../core/bankImport'
import type { CategoryRuleDraft, CounterpartDraft } from '../../core/bankImport/rulesCheck'
import type { BankRulesImportPreview, ImportFlow, SyncedBankRulesMeta } from './importFlow'

type Says = () => string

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
 * What a rule file changes, in one line: keywords, categories and counterparts, and the sheet parts
 * the editor does not show (names given a type, account types, handling settings and sub-account
 * phrases), each only when it changes some.
 */
function changesOf(diff: BankRulesImportPreview['diff']): string {
  const names = diff.nameRolesChanged ?? 0
  const accounts = diff.accountTypesChanged ?? 0
  const settings = diff.handlingChanged ?? []
  const phrases = diff.subAccountPhrasesChanged ?? 0
  return [
    BANK_RULES.addsKeywords(diff.addedKeywords),
    diff.addedCategories.length > 0 &&
      BANK_RULES.addsCategories({ names: diff.addedCategories.join(', ') }),
    diff.updatedCategories.length > 0 &&
      BANK_RULES.updates({ names: diff.updatedCategories.join(', ') }),
    diff.addedCounterparts > 0 && BANK_RULES.addsCounterparts(diff.addedCounterparts),
    names > 0 && BANK_RULES.namesTyped(names),
    accounts > 0 && BANK_RULES.accountsTyped(accounts),
    settings.length > 0 && BANK_RULES.handling({ settings: settings.join(', ') }),
    phrases > 0 && BANK_RULES.phrases(phrases),
  ]
    .filter((part) => part !== false)
    .join(' · ')
}

/** What is stored, in one line: the group, the mode and how many rules and keywords. */
function storedLine(info: SyncedBankRulesMeta): string {
  return [
    BANK_RULES.group(info.baseGroup === 'worldwide' ? 'worldwide' : 'croatian'),
    BANK_RULES.mode(info.mode === 'extend' ? 'extend' : 'replace'),
    info.hasStoredRules
      ? BANK_RULES.custom(info.customCategoryRuleCount, {
          keywords: BANK_RULES.activeKeywords(info.effectiveKeywordCount),
        })
      : BANK_RULES.builtIn(info.effectiveKeywordCount),
  ].join(' · ')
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
  const [confirmation, setConfirmation] = createSignal<Says | null>(null)
  const [importBusy, setImportBusy] = createSignal(false)
  const [importError, setImportError] = createSignal<Says | null>(null)
  const [importStrategy, setImportStrategy] = createSignal<BankImportRulesStrategy>('merge')
  const [pendingImport, setPendingImport] = createSignal<{
    filename: string
    rawText: string
    preview: BankRulesImportPreview
  } | null>(null)
  let fileInputRef: HTMLInputElement | undefined
  let confirmationTimer: ReturnType<typeof setTimeout> | undefined
  const confirm = (says: Says) => {
    setConfirmation(() => says)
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
    confirm(() => BANK_RULES.saved)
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
        throw new Error(outcome.says())
      }
      return next
    },
    // Saving loads the rules back as the flow keeps them, without a rule left wholly empty and
    // with each list of keywords written out the same way: the form starts over from them.
    saved: (next) => {
      form.reset(drafts())
      next()
    },
    failure: () => BANK_RULES.notSaved,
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
        setImportError(() => outcome.says)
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
        setImportError(() => outcome.says)
        return
      }
      setPendingImport(null)
      confirm(() => BANK_RULES.applied)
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
      setImportError(() => outcome.says)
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
          {flow.showBankRules() ? BANK_RULES.hide : BANK_RULES.show}
        </button>
        <Show when={meta()}>
          {(info) => (
            <span data-test-id="bank-rules-sync-summary" class={styles.rulesSyncSummary}>
              {storedLine(info())}
            </span>
          )}
        </Show>
      </div>

      <Show when={conflict()}>
        {(info) => (
          <div data-test-id="bank-rules-conflict-banner" class={styles.rulesBanner} role="status">
            <span class={styles.rulesBannerText}>
              {isCloud()
                ? BANK_RULES.differAccount(info().localCategoryRuleCount)
                : BANK_RULES.differProfile(info().localCategoryRuleCount)}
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
                      setImportError(() => outcome.says)
                      return
                    }
                    confirm(() => BANK_RULES.merged)
                  })
                }}
              >
                {BANK_RULES.merge}
              </button>
              <button
                type="button"
                class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                data-test-id="bank-rules-conflict-server"
                onClick={() => {
                  flow.keepServerRules?.()
                  confirm(() => (isCloud() ? BANK_RULES.accountLoaded : BANK_RULES.profileLoaded))
                }}
              >
                {isCloud() ? BANK_RULES.useAccount : BANK_RULES.useProfile}
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={legacyLocal()}>
        <div data-test-id="bank-rules-legacy-banner" class={styles.rulesBanner}>
          <span class={styles.rulesBannerText}>
            {isCloud() ? BANK_RULES.olderAccount : BANK_RULES.olderProfile}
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
                    setImportError(() => outcome.says)
                    return
                  }
                  confirm(() =>
                    isCloud() ? BANK_RULES.syncedToAccount : BANK_RULES.savedToProfile
                  )
                })
              }}
            >
              {isCloud() ? BANK_RULES.syncToAccount : BANK_RULES.saveToProfile}
            </button>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
              onClick={() => {
                flow.dismissLegacyLocalRules?.()
              }}
            >
              {WORDS.dismiss}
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
                {isCloud() ? BANK_RULES.keptAccount : BANK_RULES.keptProfile}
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
                    {BANK_RULES.importFile}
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
                    {BANK_RULES.exportJson}
                  </button>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                    data-test-id="bank-rules-export-csv"
                    onClick={() => {
                      void handleExport('csv')
                    }}
                  >
                    {BANK_RULES.exportCsv}
                  </button>
                </Show>
              </div>
            </div>
            <details class={styles.rulesGuide} data-test-id="bank-rules-guide">
              <summary class={styles.rulesGuideSummary}>{BANK_RULES.guide}</summary>
              <div class={styles.rulesGuideBody}>
                <p>
                  {withSlots(BANK_RULES.guideModes(slots('title', 'extend', 'replace')), {
                    title: () => <strong>{BANK_RULES.guideModesTitle}</strong>,
                    extend: () => <em>{BANK_RULES.guideExtend}</em>,
                    replace: () => <em>{BANK_RULES.guideReplace}</em>,
                  })}
                </p>
                <p>
                  {withSlots(BANK_RULES.guideFiles(slots('title', 'columns')), {
                    title: () => <strong>{BANK_RULES.guideFilesTitle}</strong>,
                    columns: () => <code>category,keyword</code>,
                  })}
                </p>
                <p>
                  {withSlots(BANK_RULES.guidePreview(slots('title', 'merge', 'replace')), {
                    title: () => <strong>{BANK_RULES.guidePreviewTitle}</strong>,
                    merge: () => <em>{BANK_RULES.strategyMerge}</em>,
                    replace: () => <em>{BANK_RULES.strategyReplace}</em>,
                  })}
                </p>
              </div>
            </details>
          </Show>

          <Show when={importError() || syncError()}>
            <p data-test-id="bank-rules-import-error" role="alert" class={styles.rulesError}>
              {importError()?.() || syncError()}
            </p>
          </Show>

          <Show when={pendingImport()}>
            {(pending) => (
              <div data-test-id="bank-rules-import-preview" class={styles.rulesImportPreview}>
                <div class={styles.rulesImportHeader}>
                  <strong class={styles.rulesImportTitle}>
                    {BANK_RULES.previewOf({ file: pending().filename })}
                  </strong>
                  <label class={styles.rulesStrategyLabel}>
                    {BANK_RULES.strategy}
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
                      <option value="merge">{BANK_RULES.strategyMerge}</option>
                      <option value="replace">{BANK_RULES.strategyReplace}</option>
                    </select>
                  </label>
                </div>
                <p class={styles.rulesDiffSummary}>{changesOf(pending().preview.diff)}</p>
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
                    {BANK_RULES.apply}
                  </button>
                  <button
                    type="button"
                    class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
                    onClick={() => {
                      setPendingImport(null)
                      setImportError(null)
                    }}
                  >
                    {WORDS.cancel}
                  </button>
                </div>
              </div>
            )}
          </Show>
          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <label for={mappingSelectId}>{BANK_RULES.mapping}</label>
              <InfoTip text={BANK_RULES.mappingInfo} testId="bank-rules-mapping-info" onLabel />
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
                if (customized && !window.confirm(BANK_RULES.switchAsk)) {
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
              <For each={RULE_GROUPS}>
                {(g) => <option value={g.id}>{BANK_RULES.mappingChoice(g.id)}</option>}
              </For>
            </select>
          </div>
          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <span>{BANK_RULES.rules}</span>
              <InfoTip text={BANK_RULES.rulesInfo} testId="bank-rules-category-info" onLabel />
            </div>
            <div class={styles.rulesStack}>
              <Index each={form.values.categoryRules}>
                {(rule, i) => (
                  <div class={styles.ruleRow} data-test-id="bank-rule-row">
                    <Field
                      form={form}
                      name={`categoryRules.${i}.category`}
                      label={BANK_RULES.category}
                      class={styles.ruleCategoryField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          list={categoryListId}
                          placeholder={BANK_RULES.categoryHint}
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
                      label={BANK_RULES.keywords}
                      class={styles.ruleKeywordsField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          placeholder={BANK_RULES.keywordsHint}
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
                      {BANK_RULES.remove}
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
              {BANK_RULES.addRule}
            </button>
          </div>

          <div>
            <div class={`${styles.mappingLabel} ${styles.rulesSectionLabel}`}>
              <span>{BANK_RULES.transfers}</span>
              <InfoTip text={BANK_RULES.transfersInfo} testId="bank-rules-transfer-info" onLabel />
            </div>
            <Field
              form={form}
              name="transferKeywords"
              label={BANK_RULES.transferKeywords}
              class={styles.ruleTransferField}
              labelClass={styles.visuallyHidden}
            >
              {(control) => (
                <input
                  {...control}
                  class={`${styles.ruleField} ${styles.ruleTransferInput}`}
                  placeholder={BANK_RULES.transferKeywordsHint}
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
                      label={BANK_RULES.signature}
                      class={styles.ruleSignatureField}
                      labelClass={styles.visuallyHidden}
                    >
                      {(control) => (
                        <input
                          {...control}
                          class={styles.ruleField}
                          placeholder={BANK_RULES.signatureHint}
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
                      label={BANK_RULES.account}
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
                          <option value="">{BANK_RULES.accountHint}</option>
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
                      {BANK_RULES.remove}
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
              {BANK_RULES.addCounterpart}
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
                {BANK_RULES.recalculate}
              </button>
            </Show>
            <SubmitButton
              class={`${styles.btn} ${props.onRecalculate ? styles.btnOutline : styles.btnPrimary} ${styles.btnSm}`}
              busy={form.submitting()}
              data-test-id="bank-rules-save"
            >
              {BANK_RULES.save}
            </SubmitButton>
            <button
              type="button"
              class={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`}
              onClick={() => {
                setImportError(null)
                void Promise.resolve(flow.resetBankRules()).then((outcome) => {
                  if (outcome && typeof outcome === 'object' && 'ok' in outcome && !outcome.ok) {
                    setImportError(() => outcome.says)
                    return
                  }
                  confirm(() => BANK_RULES.wasReset)
                })
              }}
            >
              {BANK_RULES.reset}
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
                {confirmation()?.()}
              </span>
            </Show>
          </div>
        </form>
      </Show>
    </div>
  )
}
