/**
 * Tags Page
 *
 * Tags are the cross-cutting dimension categories can't express: one "Company" tag can span
 * Food, Travel and Utilities, and one category can hold both tagged and untagged rows. This page
 * is where a tag is created, given a *rule* (a saved filter), applied backwards over existing
 * transactions, and read as a chart.
 *
 * Three panes:
 *  - the tag list, with per-tag income / expense / net for the focus period;
 *  - the selected tag's analytics — monthly income-vs-expense bars plus a category breakdown;
 *  - the selected tag's rules, each with a live preview ("would match N, N new") before any
 *    bulk write happens.
 */
import { createEffect, createMemo, createResource, createSignal, For, on, Show } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { monthsSpanned } from '../../../shared/dateWindow'
import { formatNumber } from '../../../shared/i18n/format'
import {
  describeTagRuleCriteria,
  EMPTY_TAG_RULE_CRITERIA,
  isTagRuleCriteriaEmpty,
  normalizeTagRuleCriteria,
} from '../../../shared/tagRules'
import { defaultTagColor } from '../../../shared/tagSchema'
import CategoryDot from '../components/CategoryDot'
import { BarChart, IncomeExpenseChart } from '../components/charts'
import ConfirmButton from '../components/ConfirmButton'
import { Figure, readState } from '../components/Figure'
import { Field, FormNotice, SubmitButton } from '../components/form'
import NumberField from '../components/NumberField'
import OrbitalDivider from '../components/OrbitalDivider'
import PageTitle from '../components/PageTitle'
import PeriodBar from '../components/PeriodBar'
import { Writable } from '../components/WriteGate'
import { answered } from '../core/answered'
import { api, errorStatus, formatCurrency, showToast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { bumpTagsVersion, useAppState } from '../core/appStore'
import { CATEGORY_PALETTE } from '../core/brandPalette'
import { tagColour } from '../core/categoryColour'
import { entityVersion } from '../core/dataVersions'
import { headerAddsShown } from '../core/orbitAdd'
import { usePageAdds } from '../core/pageAddsRegistry'
import { gatedSource } from '../core/pageVisibility'
import { usePeriod } from '../core/periodStore'
import { activeIsReadOnly } from '../core/profileAccess'
import { isTouchPrimary } from '../utils/dialogFocus'
import { toRange } from '../utils/period'
import { createTagForm } from './tagForm'
import styles from './TagsPage.module.css'
import type { TagRuleCriteria } from '../../../shared/tagRules'
import type * as Models from '../types/models'

const TAG_COLORS = CATEGORY_PALETTE

const TEXT_MODES: { value: TagRuleCriteria['descriptionMode']; label: string }[] = [
  { value: 'contains', label: 'contains' },
  { value: 'equals', label: 'is exactly' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
]

const TX_TYPES: { value: Models.TransactionType; label: string }[] = [
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'deduction', label: 'Deduction' },
]

interface RuleDraft {
  /** Existing rule id, or null while composing a new one. */
  id: number | null
  /** The tag this draft is for. Carried on the draft rather than read from the live selection so
   *  a rule can never be saved against whichever tag happens to be selected when you hit Save. */
  tagId: number
  name: string
  autoApply: boolean
  criteria: TagRuleCriteria
}

function newDraft(tagId: number): RuleDraft {
  return { id: null, tagId, name: '', autoApply: true, criteria: { ...EMPTY_TAG_RULE_CRITERIA } }
}

/** What a tag's entries can be, and how each is drawn when it is the only one. */
const FLOWS = [
  { key: 'income', name: 'Income', tone: 'income' },
  { key: 'expense', name: 'Expenses', tone: 'expense' },
  { key: 'transfer', name: 'Transfers', tone: 'ink' },
] as const

export default function Tags() {
  const state = useAppState()
  const { period } = usePeriod()

  const range = createMemo(() => toRange(period()))

  const [selectedTagId, setSelectedTagId] = createSignal<number | null>(null)
  const [draft, setDraft] = createSignal<RuleDraft | null>(null)
  const [preview, setPreview] = createSignal<Models.TagRulePreview | null>(null)
  const [previewing, setPreviewing] = createSignal(false)
  const [applying, setApplying] = createSignal(false)
  // The name and colour form, for a new tag (at the top of the page) or an edit (in the card).
  const tagForm = createTagForm({
    onSaved: (tag) => {
      if (tag.created) setSelectedTagId(tag.id)
      // The Transactions page keeps its own tag list for the filter bar and bulk-tag modal.
      bumpTagsVersion()
      refreshOverview()
    },
  })

  // Overview: tags + their totals for the focus period, refetched on profile/period change.
  //
  // The fetcher never rejects. Its callers are fire-and-forget (`refreshOverview()` after a
  // save/delete), and a rejecting refetch there surfaces as an "Uncaught (in promise)" with no
  // user-visible explanation at all. Instead the tag list — the one call the page cannot work
  // without — records its failure, and the page renders a retry banner. The rules record theirs
  // too: "No rules yet for this tag." is only for an answer that says so.
  const [overview, { refetch: refetchOverview }] = createResource(
    // Categories and accounts ride along in this resource, so their counters belong in the
    // source too — otherwise a category created elsewhere never reaches the tag-rule editor.
    gatedSource(
      'tags',
      () =>
        `${state.profileVersion}|${range().from}|${range().to}|${entityVersion('categories')}|${entityVersion('accounts')}`
    ),
    async () => {
      const [summary, rules, categories, accounts] = await Promise.all([
        api
          .getTagsSummary({ startDate: range().from, endDate: range().to })
          .catch(() => null as Models.TagSummary[] | null),
        api.getTagRules().catch(() => null as Models.TagRule[] | null),
        api.getCategories().catch(() => [] as Models.Category[]),
        api.getAccounts().catch(() => [] as Models.Account[]),
      ])
      return {
        summary: summary ?? [],
        failed: summary === null,
        rules: rules ?? [],
        rulesFailed: rules === null,
        categories,
        accounts,
      }
    }
  )

  /** True when the tag list itself could not be loaded (network, auth, or a server error). */
  const loadFailed = () => answered(overview)?.failed === true
  /** The summary's figures: none after a list that failed. */
  const figures = () => readState({ answered: !loading() && !loadFailed(), failed: loadFailed() })
  /** True when the rules could not be loaded, the tags or not. */
  const rulesFailed = () => answered(overview)?.rulesFailed === true

  /** Refetch without letting a rejection escape as an unhandled promise rejection. */
  const refreshOverview = () => void Promise.resolve(refetchOverview()).catch(() => {})

  const tags = () => answered(overview)?.summary ?? []
  const rules = () => answered(overview)?.rules ?? []
  // Rule criteria apply against the ACTIVE profile only, so the editor's category/account chips
  // must show just that profile's rows — getCategories/getAccounts fetch at household scope, and
  // offering another profile's (often same-named) category would build a condition that silently
  // matches nothing.
  const categories = () => {
    const pid = state.currentProfile?.id
    const all = answered(overview)?.categories ?? []
    return pid === undefined ? all : all.filter((c) => c.profile_id === pid)
  }
  const accounts = () => {
    const pid = state.currentProfile?.id
    const all = answered(overview)?.accounts ?? []
    return pid === undefined ? all : all.filter((a) => a.profile_id === pid)
  }
  const loading = () => answered(overview) === undefined

  // With a single tag there is nothing to choose between, and leaving it unselected hides the
  // rules behind a click nobody knows to make. So select it for the user — but only when the LIST
  // becomes a single tag, never as a standing "if nothing is selected, select it" invariant.
  //
  // As an invariant it re-ran on every selection change and fought the user twice over. Clicking
  // the selected card to deselect it re-selected the tag immediately. Worse, deleting your only
  // tag clears the selection while `tags()` still holds the stale list — so it re-selected the tag
  // that had just been deleted, and the detail resource asked the API for the summary of a tag
  // that no longer existed ("Tag not found"). `on(tags, …)` reads the selection untracked, so
  // neither of those can happen.
  createEffect(
    on(tags, (all, prev) => {
      const becameLone = all.length === 1 && (prev === undefined || prev.length !== 1)
      if (becameLone && selectedTagId() === null) setSelectedTagId(all[0]!.id)
    })
  )

  const selectedTag = createMemo(() => tags().find((t) => t.id === selectedTagId()) ?? null)
  const selectedRules = createMemo(() => rules().filter((rule) => rule.tag_id === selectedTagId()))

  // Detail: monthly series + category breakdown for the selected tag.
  //
  // The fetcher never rejects, as the overview's. A rejected first load errors the resource, every
  // read of `detail.latest` then throws, and with no boundary around them that surfaced as an
  // unhandled rejection (CI on 4de8b166) or took the page down. A tag deleted in another tab or on
  // another device answers 404: it drops out of the list without a word, as gone is all it says.
  // Any other failure (the server failing, no connection) is recorded, and the panel says the
  // details didn't load and offers Try again, rather than claim nothing is tagged.
  const [detail, { refetch: refetchDetail }] = createResource(
    () => {
      const id = selectedTagId()
      return id === null ? null : { id, from: range().from, to: range().to }
    },
    (key) =>
      api.getTagSummary(key.id, { startDate: key.from, endDate: key.to }).then(
        (summary) => ({ id: key.id, summary, failed: false }),
        (
          err: unknown
        ): { id: number; summary: Models.TagDetailSummary | null; failed: boolean } => {
          if (errorStatus(err) !== 404) return { id: key.id, summary: null, failed: true }
          if (selectedTagId() === key.id) setSelectedTagId(null)
          refreshOverview()
          return { id: key.id, summary: null, failed: false }
        }
      )
  )

  /**
   * What is known of the selected tag's details: nothing until its own read answers. The resource
   * holds the last tag's until then, and those are not this one's.
   */
  const ownDetail = () => {
    const known = answered(detail)
    return known?.id === selectedTagId() ? known : undefined
  }
  /** The selected tag's details, once read. */
  const tagDetail = () => ownDetail()?.summary ?? null
  /** True when the details could not be read for a reason other than the tag being gone. */
  const detailFailed = () => ownDetail()?.failed === true

  /** As refreshOverview, for the selected tag's detail panel. Declared after its resource so it
   *  can't be called from setup code before `refetchDetail` is initialised. */
  const refreshDetail = () => void Promise.resolve(refetchDetail()).catch(() => {})

  // Close an open rule draft when the user switches to a different tag — the tag cards stay
  // clickable, and a draft left open across a switch reads as belonging to the tag now on screen.
  // (What gets SAVED was never at risk: save/preview/apply act on the draft's own tagId.)
  //
  // Only a draft for a different tag is dropped, so "Add rule" on an unselected card can select
  // the tag and open its editor in one click. That works today either way — Solid flushes this
  // effect between startNewRule's two setters — but the guard is what makes it true by intent
  // rather than by setter ordering, which a later `batch()` would quietly reverse.
  createEffect(
    on(
      selectedTagId,
      (id) => {
        if (draft()?.tagId === id) return
        setDraft(null)
        setPreview(null)
      },
      { defer: true }
    )
  )

  const totals = createMemo(() => {
    let income = 0
    let expense = 0
    let count = 0
    for (const tag of tags()) {
      income += tag.income
      expense += tag.expense
      count += tag.count
    }
    return { income, expense, count, net: income - expense }
  })

  // ── Tag CRUD ───────────────────────────────────────────────────────────────

  /** A new tag starts on the colour the runtimes give one sent without any: the palette's next. */
  const openNewTag = () => {
    tagForm.openNew(defaultTagColor(tags().length))
  }
  // The name field focuses itself as it mounts. When the form was open already it stays mounted,
  // so the add button's "Add tag" focuses it here.
  let tagNameInput: HTMLInputElement | undefined
  usePageAdds('tags', {
    tag: () => {
      openNewTag()
      if (!isTouchPrimary()) queueMicrotask(() => tagNameInput?.focus())
    },
  })

  const openEditTag = (tag: Models.TagSummary) => {
    tagForm.openEdit({ id: tag.id, name: tag.name, color: tag.color || TAG_COLORS[0] })
  }

  // A tag deleted in another tab or on another device first answers 404: gone is what was asked,
  // so the page says so and lets it go, as a delete here does. The list is the open profile's
  // tags only, so a tag it shows that answers 404 is gone.
  const deleteTag = async (tag: Models.TagSummary) => {
    try {
      await api.deleteTag(tag.id)
      showToast(`Tag "${tag.name}" deleted`, 'success')
    } catch (err) {
      if (errorStatus(err) !== 404) {
        showToast(plainMessage(err, "Couldn't delete the tag. Try again."), 'error')
        return
      }
      showToast('That tag was already deleted.', 'info')
    }
    if (selectedTagId() === tag.id) setSelectedTagId(null)
    // A tag deleted while its edit form is open takes the form with it.
    if (tagForm.editing()?.id === tag.id) tagForm.close()
    bumpTagsVersion()
    refreshOverview()
  }

  // ── Rule editing ───────────────────────────────────────────────────────────

  /** Open an empty rule editor for a tag, selecting it first if it isn't already. Every caller
   *  names the tag, so the editor can never open against a stale or absent selection. */
  const startNewRule = (tagId: number) => {
    setSelectedTagId(tagId)
    setPreview(null)
    setDraft(newDraft(tagId))
  }

  const startEditRule = (rule: Models.TagRule) => {
    setPreview(null)
    setDraft({
      id: rule.id,
      tagId: rule.tag_id,
      name: rule.name,
      autoApply: rule.auto_apply,
      criteria: normalizeTagRuleCriteria(rule.criteria),
    })
  }

  const patchCriteria = (patch: Partial<TagRuleCriteria>) => {
    const current = draft()
    if (!current) return
    setDraft({ ...current, criteria: { ...current.criteria, ...patch } })
    // Any edit invalidates the previous dry-run.
    setPreview(null)
  }

  const toggleInList = (list: number[], id: number): number[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id]

  const runPreview = async () => {
    const current = draft()
    const tagId = current?.tagId ?? null
    if (!current || tagId === null) return
    const criteria = current.criteria
    setPreviewing(true)
    try {
      const result = await api.previewTagRule({ tag_id: tagId, criteria })
      // patchCriteria replaces the criteria object on every edit, so a changed reference means the
      // user edited the rule mid-request — drop this now-stale dry-run instead of flashing it.
      if (draft()?.criteria === criteria) setPreview(result)
    } catch (err) {
      if (draft()?.criteria === criteria) {
        showToast(plainMessage(err, "Couldn't preview the rule. Try again."), 'error')
      }
    } finally {
      setPreviewing(false)
    }
  }

  const saveRule = async () => {
    const current = draft()
    const tagId = current?.tagId ?? null
    if (!current || tagId === null) return
    if (isTagRuleCriteriaEmpty(current.criteria)) {
      showToast('Add at least one condition before saving', 'warning')
      return
    }
    try {
      const payload = {
        name: current.name.trim(),
        criteria: current.criteria,
        auto_apply: current.autoApply,
      }
      if (current.id === null) {
        await api.createTagRule({ tag_id: tagId, ...payload })
        showToast('Rule created', 'success')
      } else {
        await api.updateTagRule(current.id, { tag_id: tagId, ...payload })
        showToast('Rule updated', 'success')
      }
      setDraft(null)
      setPreview(null)
      refreshOverview()
    } catch (err) {
      showToast(plainMessage(err, "Couldn't save the rule. Try again."), 'error')
    }
  }

  const deleteRule = async (rule: Models.TagRule) => {
    try {
      await api.deleteTagRule(rule.id)
      showToast('Rule deleted', 'success')
      if (draft()?.id === rule.id) setDraft(null)
      refreshOverview()
    } catch (err) {
      showToast(plainMessage(err, "Couldn't delete the rule. Try again."), 'error')
    }
  }

  /** Tag existing transactions. Uses the draft criteria when one is open, else the saved rules. */
  const applyRules = async (useDraft: boolean) => {
    const current = draft()
    const tagId = useDraft ? (current?.tagId ?? null) : selectedTagId()
    if (tagId === null) return
    if (useDraft && (!current || isTagRuleCriteriaEmpty(current.criteria))) {
      showToast('Add at least one condition first', 'warning')
      return
    }
    setApplying(true)
    try {
      const result = await api.applyTagRules(tagId, useDraft ? current?.criteria : undefined)
      showToast(
        result.tagged > 0
          ? `Tagged ${result.tagged} transaction${result.tagged === 1 ? '' : 's'} (${result.matched} matched)`
          : `No new transactions to tag (${result.matched} already matched)`,
        result.tagged > 0 ? 'success' : 'info'
      )
      if (result.truncated) {
        showToast('Only the most recent 20,000 transactions were scanned', 'warning')
      }
      // Refetch the detail panel too: applying tags N transactions but changes none of the
      // detail resource's keys, so its chart + category breakdown would otherwise keep showing the
      // pre-apply (often empty) state — exactly the view the user applied the rule to populate.
      refreshOverview()
      refreshDetail()
    } catch (err) {
      showToast(plainMessage(err, "Couldn't apply the rules. Try again."), 'error')
    } finally {
      setApplying(false)
    }
  }

  /**
   * Open the transactions list filtered to this tag.
   *
   * The list opens on the global focus period, and a tag with nothing in the current month would
   * land the user on an empty table — which reads as "the filter is broken", not "this month was
   * quiet". When the summary says there is nothing to see in this period, ask for all time and let
   * the list explain why it widened.
   */
  const viewTaggedTransactions = (tag: Models.TagSummary) => {
    const widen = tag.count === 0 ? '&period=all' : ''
    window.location.hash = `#transactions?tag=${tag.id}${widen}`
  }

  // ── Chart data ─────────────────────────────────────────────────────────────

  /**
   * Every month from the tag's first to its last: the answer leaves out those without an entry. Past
   * 20 years only those with one, as one mistyped year would fill the chart with thousands.
   */
  const flowMonths = createMemo(() => {
    const read = tagDetail()?.monthly ?? []
    const first = read[0]?.month
    const last = read[read.length - 1]?.month
    if (!first || !last) return []
    const byMonth = new Map(read.map((m) => [m.month, m]))
    const every = monthsSpanned(first, last)
    const shown = every.length > 240 ? read.map((m) => m.month) : every
    return shown.map((month) => ({
      label: formatDate(month, 'month'),
      name: formatDate(month, 'monthLong'),
      income: byMonth.get(month)?.income ?? 0,
      expense: byMonth.get(month)?.expense ?? 0,
      transfer: byMonth.get(month)?.transfer ?? 0,
    }))
  })

  /** Most tags hold money that goes one way: then there is nothing to compare, and it is one bar a month. */
  const onlyFlow = createMemo(() => {
    const used = FLOWS.filter(({ key }) => flowMonths().some((m) => m[key] !== 0))
    return used.length === 1 ? used[0] : undefined
  })

  const hasChartData = createMemo(() => (tagDetail()?.monthly.length ?? 0) > 0)

  /** A tag card's normal contents — split out so the card can host the edit form in its place. */
  const tagCardBody = (tag: Models.TagSummary) => (
    <>
      <button
        class={styles.tagCardMain}
        type="button"
        onClick={() => setSelectedTagId(selectedTagId() === tag.id ? null : tag.id)}
      >
        <span class={styles.tagHeader}>
          <span class={styles.tagDot} style={{ background: tagColour(tag.color) }} />
          <span class={styles.tagName}>{tag.name}</span>
          <Show when={tag.rule_count > 0}>
            <span class={styles.rulePill}>
              {tag.rule_count} rule{tag.rule_count === 1 ? '' : 's'}
            </span>
          </Show>
          <Show when={tag.count === 0}>
            {/* Zero here means "nothing in the focus period", not "nothing ever".
                          Without saying so the card reads as a broken tag. */}
            <span class={styles.quietPill}>none this period</span>
          </Show>
        </span>
        <span class={styles.tagStats}>
          <span class={styles.stat}>
            <span class={styles.statLabel}>In</span>
            <span class={`${styles.statValue} ${styles.positive}`}>
              {formatCurrency(tag.income)}
            </span>
          </span>
          <span class={styles.stat}>
            <span class={styles.statLabel}>Out</span>
            <span class={`${styles.statValue} ${styles.negative}`}>
              {formatCurrency(tag.expense)}
            </span>
          </span>
          <span class={styles.stat}>
            <span class={styles.statLabel}>Net</span>
            <span class={`${styles.statValue} ${tag.net >= 0 ? styles.positive : styles.negative}`}>
              {formatCurrency(tag.net)}
            </span>
          </span>
          <span class={styles.stat}>
            <span class={styles.statLabel}>Txs</span>
            <span class={styles.statValue}>{tag.count}</span>
          </span>
        </span>
      </button>
      <div class={styles.tagCardActions}>
        {/* The rule count used to be a pill inside the card's main button — it looked
                      like a badge, so nobody clicked it, and editing a rule meant discovering
                      that the whole card selects. This is the affordance. */}
        <Show when={tag.rule_count > 0 || !activeIsReadOnly()}>
          <button
            class={styles.rulesButton}
            type="button"
            data-test-id={`tag-rules-${tag.id}`}
            onClick={() => {
              // With rules, this is "go read them". With none, "Add rule" has to actually add one:
              // it used to only select and scroll, landing you on "No rules yet for this tag" and a
              // second Add rule button — which, on a tag you had just created and were already
              // looking at, was indistinguishable from the button doing nothing.
              if (tag.rule_count > 0) setSelectedTagId(tag.id)
              else startNewRule(tag.id)
              queueMicrotask(() => {
                document
                  .getElementById('tags-sec-rules')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              })
            }}
          >
            {tag.rule_count > 0
              ? `${tag.rule_count} rule${tag.rule_count === 1 ? '' : 's'}`
              : 'Add rule'}
            <span aria-hidden="true">→</span>
          </button>
        </Show>
        <button
          class={styles.ghostButton}
          type="button"
          onClick={() => {
            viewTaggedTransactions(tag)
          }}
        >
          View
        </button>
        <button
          class={styles.ghostButton}
          type="button"
          data-test-id={`tag-analytics-${tag.id}`}
          onClick={() => {
            window.location.hash = `#analytics?tag=${tag.id}`
          }}
        >
          Analytics
        </button>
        <Writable>
          <button
            class={styles.ghostButton}
            type="button"
            onClick={() => {
              openEditTag(tag)
            }}
          >
            Edit
          </button>
        </Writable>
        <Writable>
          <ConfirmButton
            class={styles.dangerButton}
            label="Delete"
            message={`Delete tag "${tag.name}"? It will be removed from ${tag.count} transaction(s); the transactions themselves are kept.`}
            onConfirm={() => void deleteTag(tag)}
          />
        </Writable>
      </div>
    </>
  )

  /**
   * The name + colour form, rendered either at the top (creating) or inside a card (editing). Its
   * labels are read, not shown: the placeholder and the swatches say what each is for.
   */
  const tagFormView = () => (
    <form class={styles.tagForm} {...tagForm.attrs} data-test-id="tag-form">
      <FormNotice form={tagForm} testId="tag-form-notice" />
      <div class={styles.tagFormRow}>
        <Field
          form={tagForm}
          name="name"
          label="Tag name"
          class={styles.tagNameField}
          labelClass={styles.visuallyHidden}
        >
          {(control) => (
            <input
              {...control}
              class={styles.input}
              type="text"
              required
              placeholder="Tag name (e.g. Company, Trip to Rome)"
              value={tagForm.values.name}
              onInput={(e) => tagForm.set('name', e.currentTarget.value)}
              // Focus explicitly on mount rather than with the `autofocus` attribute: the browser
              // refuses autofocus when something already holds focus (the button that opened this
              // form) and logs a console warning every time.
              ref={(el) => {
                tagNameInput = el
                if (!isTouchPrimary()) {
                  queueMicrotask(() => {
                    el.focus()
                  })
                }
              }}
              data-test-id="tag-name-input"
            />
          )}
        </Field>
        <Field form={tagForm} name="color" label="Color" group labelClass={styles.visuallyHidden}>
          {(control) => (
            <div {...control} class={styles.swatches}>
              <For each={TAG_COLORS}>
                {(color) => (
                  <button
                    type="button"
                    class={`${styles.swatch} ${tagForm.values.color === color ? styles.swatchActive : ''}`}
                    style={{ background: color }}
                    aria-label={`Use color ${color}`}
                    aria-pressed={tagForm.values.color === color}
                    onClick={() => tagForm.set('color', color)}
                  />
                )}
              </For>
            </div>
          )}
        </Field>
        <SubmitButton
          class={styles.primaryButton}
          busy={tagForm.submitting()}
          savingLabel={tagForm.editing() ? 'Saving…' : 'Creating…'}
        >
          {tagForm.editing() ? 'Save' : 'Create'}
        </SubmitButton>
        <button
          class={styles.ghostButton}
          type="button"
          onClick={() => {
            tagForm.close()
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  )

  return (
    <div class={`${styles.page} page page-tags page-enter`} data-test-id="page-tags">
      <div class={styles.pageHeader}>
        <div>
          <PageTitle data-tour="tags-header">Tags</PageTitle>
        </div>
        {/* The OrbitAdd button's "Add tag" takes its place; this stays as the fallback. */}
        <Show when={headerAddsShown() && !activeIsReadOnly()}>
          <button class={styles.primaryButton} onClick={openNewTag} type="button">
            + New tag
          </button>
        </Show>
      </div>

      <PeriodBar showPills />

      {/* Creating a tag shows the form here, next to the button that opened it. EDITING renders
          the same form inside the card being edited (see the grid below) — it used to appear up
          here too, detached from the tag it was changing and above every other card. */}
      <Show when={tagForm.isOpen() && !tagForm.editing()}>{tagFormView()}</Show>

      <div
        class={styles.summaryRow}
        data-test-id="tags-summary"
        aria-busy={figures() === 'waiting' ? 'true' : undefined}
      >
        <div class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Tags</div>
          <div class={styles.summaryValue}>
            <Figure state={figures()}>{tags().length}</Figure>
          </div>
        </div>
        <div class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Tagged income</div>
          <div class={`${styles.summaryValue} ${styles.positive}`}>
            <Figure state={figures()}>{formatCurrency(totals().income)}</Figure>
          </div>
        </div>
        <div class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Tagged expenses</div>
          <div class={`${styles.summaryValue} ${styles.negative}`}>
            <Figure state={figures()}>{formatCurrency(totals().expense)}</Figure>
          </div>
        </div>
        <div class={styles.summaryCard}>
          <div class={styles.summaryLabel}>Tagged transactions</div>
          <div class={styles.summaryValue}>
            <Figure state={figures()}>{totals().count}</Figure>
          </div>
        </div>
      </div>

      <OrbitalDivider
        id="tags-sec-list"
        label="Your tags"
        meta={
          figures() === 'ready'
            ? `${tags().length} ${tags().length === 1 ? 'tag' : 'tags'}`
            : undefined
        }
      />

      {/* A failed load used to be indistinguishable from having no tags. Say which it is, and
          offer the retry, instead of rendering a confident "No tags yet". */}
      <Show when={loadFailed()}>
        <div class={styles.loadError} data-test-id="tags-load-error">
          <span>Couldn't load your tags.</span>
          <button class={styles.secondaryButton} type="button" onClick={refreshOverview}>
            Retry
          </button>
        </div>
      </Show>

      <Show when={!loading()} fallback={<div class={styles.loadingState}>Loading tags...</div>}>
        <Show
          when={tags().length > 0}
          fallback={
            <Show when={!loadFailed()}>
              <div class={styles.emptyState}>
                <p>No tags yet</p>
                <p>
                  Create a tag, give it a rule (for example “account is Business” or “description
                  contains AWS”), then apply it to every transaction you already have.
                </p>
              </div>
            </Show>
          }
        >
          <div class={styles.tagGrid}>
            <For each={tags()}>
              {(tag) => (
                <div
                  class={`${styles.tagCard} ${selectedTagId() === tag.id ? styles.tagCardActive : ''}`}
                  data-test-id={`tag-card-${tag.id}`}
                >
                  <Show when={tagForm.editing()?.id === tag.id} fallback={<>{tagCardBody(tag)}</>}>
                    {/* Edit in place. The form used to open above the whole grid, so on a page
                        with several tags you were editing one thing while looking at another. */}
                    <div class={styles.tagCardEditing}>{tagFormView()}</div>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Show>

      <Show when={selectedTag()}>
        {(tag) => (
          <>
            <Show when={detailFailed()}>
              <div class={styles.loadError} data-test-id="tag-detail-error">
                <span>Couldn't load the details for {tag().name}.</span>
                <button class={styles.secondaryButton} type="button" onClick={refreshDetail}>
                  Try again
                </button>
              </div>
            </Show>
            <Show when={!detailFailed()}>
              <div class={styles.detailGrid}>
                <div class={styles.chartCard}>
                  <h3 class={styles.cardTitle}>Monthly flow</h3>
                  <Show
                    when={hasChartData()}
                    fallback={
                      <Show
                        when={ownDetail()}
                        fallback={<div class={styles.chartBox} aria-busy="true" />}
                      >
                        <div class={styles.emptyState}>
                          <p>Nothing tagged in this period yet</p>
                          <p>Add a rule below and apply it to your existing transactions.</p>
                        </div>
                      </Show>
                    }
                  >
                    <div class={styles.chartBox}>
                      <Show
                        when={onlyFlow()}
                        fallback={
                          <IncomeExpenseChart
                            sentence={`Income and expenses tagged ${tag().name}, by month`}
                            months={flowMonths()}
                            netName="Net"
                            testId="tag-flow-chart"
                          />
                        }
                      >
                        {(flow) => (
                          <BarChart
                            sentence={`${flow().name} tagged ${tag().name}, by month`}
                            seriesLabel={flow().name}
                            bars={flowMonths().map((m) => ({
                              label: m.label,
                              value: m[flow().key],
                              tooltipTitle: m.name,
                            }))}
                            tone={flow().tone}
                            testId="tag-flow-chart"
                          />
                        )}
                      </Show>
                    </div>
                  </Show>
                </div>

                <div class={styles.breakdownCard}>
                  <h3 class={styles.cardTitle}>By category</h3>
                  <Show
                    when={(tagDetail()?.categories.length ?? 0) > 0}
                    fallback={
                      <Show when={ownDetail()}>
                        <p class={styles.muted}>No tagged transactions in this period.</p>
                      </Show>
                    }
                  >
                    <ul class={styles.breakdownList}>
                      <For each={tagDetail()?.categories ?? []}>
                        {(row) => (
                          <li class={styles.breakdownRow}>
                            <span
                              class={styles.tagDot}
                              style={{ background: tagColour(row.color) }}
                            />
                            <span class={styles.breakdownName}>{row.name}</span>
                            <span class={styles.breakdownType}>{row.type}</span>
                            <span
                              class={`${styles.breakdownTotal} ${row.type === 'income' ? styles.positive : styles.negative}`}
                            >
                              {formatCurrency(row.total)}
                            </span>
                            <span class={styles.breakdownCount}>{row.count}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </div>
              </div>
            </Show>

            <OrbitalDivider
              id="tags-sec-rules"
              label="Rules"
              meta={
                rulesFailed()
                  ? undefined
                  : `${selectedRules().length} rule${selectedRules().length === 1 ? '' : 's'}`
              }
              // Rules are OR'd (transactionMatchesAnyTagRule). Nothing said so, which made "match
              // this AND either of those" look impossible rather than like two rules.
              info="A rule is a saved filter. Apply it to tag every matching transaction you already have, and leave auto-apply on to tag matching ones you add later. A transaction gets the tag if it matches any of its rules, so a condition that must always hold goes in every rule."
            />

            <div class={styles.rulesCard}>
              <h3 class={styles.rulesCardTitle}>
                <span class={styles.tagTitleDot} style={{ '--tag-color': tag().color }} />
                Rules for {tag().name}
              </h3>

              <Show
                when={selectedRules().length > 0}
                fallback={
                  <Show
                    when={!rulesFailed()}
                    fallback={
                      <div class={styles.loadError} data-test-id="tag-rules-error">
                        <span>Couldn't load the rules.</span>
                        <button
                          class={styles.secondaryButton}
                          type="button"
                          onClick={refreshOverview}
                        >
                          Try again
                        </button>
                      </div>
                    }
                  >
                    <p class={styles.muted}>No rules yet for this tag.</p>
                  </Show>
                }
              >
                <ul class={styles.ruleList}>
                  <For each={selectedRules()}>
                    {(rule) => (
                      <li class={styles.ruleRow}>
                        <div class={styles.ruleInfo}>
                          <span class={styles.ruleName}>{rule.name || 'Untitled rule'}</span>
                          <span class={styles.ruleDesc}>
                            {describeTagRuleCriteria(normalizeTagRuleCriteria(rule.criteria))}
                          </span>
                        </div>
                        <Show when={rule.auto_apply}>
                          <span class={styles.autoPill}>auto</span>
                        </Show>
                        <Writable>
                          <button
                            class={styles.ghostButton}
                            type="button"
                            onClick={() => {
                              startEditRule(rule)
                            }}
                          >
                            Edit
                          </button>
                        </Writable>
                        <Writable>
                          <ConfirmButton
                            class={styles.dangerButton}
                            label="Delete"
                            message="Delete this rule? Transactions it already tagged keep the tag."
                            onConfirm={() => void deleteRule(rule)}
                          />
                        </Writable>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <div class={styles.ruleActions}>
                <Show when={!draft()}>
                  <Writable>
                    <button
                      class={styles.primaryButton}
                      type="button"
                      onClick={() => {
                        startNewRule(tag().id)
                      }}
                    >
                      + Add rule
                    </button>
                  </Writable>
                </Show>
                <Show when={selectedRules().length > 0 && !draft()}>
                  <Writable>
                    <button
                      class={styles.secondaryButton}
                      type="button"
                      disabled={applying()}
                      onClick={() => void applyRules(false)}
                    >
                      {applying() ? 'Applying…' : 'Apply all rules to existing transactions'}
                    </button>
                  </Writable>
                </Show>
              </div>

              <Show when={draft()}>
                {(current) => (
                  <div class={styles.ruleEditor} data-test-id="tag-rule-editor">
                    <section class={styles.editorSection}>
                      <h4 class={styles.editorSectionTitle}>Name this rule</h4>
                      <div class={styles.editorRow}>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Rule name</span>
                          <input
                            class={styles.input}
                            type="text"
                            placeholder="e.g. Business card spend"
                            value={current().name}
                            onInput={(e) => {
                              const d = draft()
                              if (d) setDraft({ ...d, name: e.currentTarget.value })
                            }}
                          />
                        </label>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Match</span>
                          <select
                            class={styles.select}
                            value={current().criteria.match}
                            onChange={(e) => {
                              patchCriteria({
                                match: e.currentTarget.value as TagRuleCriteria['match'],
                              })
                            }}
                          >
                            <option value="all">All conditions (AND)</option>
                            <option value="any">Any condition (OR)</option>
                          </select>
                        </label>
                        <label class={styles.checkboxField}>
                          <input
                            type="checkbox"
                            checked={current().autoApply}
                            onChange={(e) => {
                              const d = draft()
                              if (d) setDraft({ ...d, autoApply: e.currentTarget.checked })
                            }}
                          />
                          <span>Auto-apply to new transactions</span>
                        </label>
                      </div>
                    </section>

                    <section class={styles.editorSection}>
                      <h4 class={styles.editorSectionTitle}>Match on text</h4>
                      <div class={styles.editorRow}>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Description</span>
                          <div class={styles.inlineGroup}>
                            <select
                              class={styles.selectSmall}
                              value={current().criteria.descriptionMode}
                              onChange={(e) => {
                                patchCriteria({
                                  descriptionMode: e.currentTarget
                                    .value as TagRuleCriteria['descriptionMode'],
                                })
                              }}
                            >
                              <For each={TEXT_MODES}>
                                {(mode) => <option value={mode.value}>{mode.label}</option>}
                              </For>
                            </select>
                            <input
                              class={styles.input}
                              type="text"
                              placeholder="any text"
                              value={current().criteria.description}
                              onInput={(e) => {
                                patchCriteria({ description: e.currentTarget.value })
                              }}
                            />
                          </div>
                        </label>

                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Counterparty (beneficiary or payor)</span>
                          <div class={styles.inlineGroup}>
                            <select
                              class={styles.selectSmall}
                              value={current().criteria.counterpartyMode}
                              onChange={(e) => {
                                patchCriteria({
                                  counterpartyMode: e.currentTarget
                                    .value as TagRuleCriteria['counterpartyMode'],
                                })
                              }}
                            >
                              <For each={TEXT_MODES}>
                                {(mode) => <option value={mode.value}>{mode.label}</option>}
                              </For>
                            </select>
                            <input
                              class={styles.input}
                              type="text"
                              placeholder="any name"
                              value={current().criteria.counterparty}
                              onInput={(e) => {
                                patchCriteria({ counterparty: e.currentTarget.value })
                              }}
                            />
                          </div>
                        </label>
                      </div>
                    </section>

                    <section class={styles.editorSection}>
                      <h4 class={styles.editorSectionTitle}>
                        Notes, payment method, amount and date
                      </h4>
                      <div class={styles.editorRow}>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Notes contain</span>
                          <input
                            class={styles.input}
                            type="text"
                            placeholder="any text"
                            value={current().criteria.notes}
                            onInput={(e) => {
                              patchCriteria({ notes: e.currentTarget.value })
                            }}
                          />
                        </label>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Payment method contains</span>
                          <input
                            class={styles.input}
                            type="text"
                            placeholder="e.g. card, SEPA"
                            value={current().criteria.meansOfPayment}
                            onInput={(e) => {
                              patchCriteria({ meansOfPayment: e.currentTarget.value })
                            }}
                          />
                        </label>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Amount between</span>
                          <div class={styles.inlineGroup}>
                            <NumberField<number | null>
                              class={styles.input}
                              amount
                              placeholder="min"
                              value={current().criteria.amountMin ?? null}
                              emptyValue={null}
                              onChange={(value) => {
                                patchCriteria({ amountMin: value })
                              }}
                            />
                            <NumberField<number | null>
                              class={styles.input}
                              amount
                              placeholder="max"
                              value={current().criteria.amountMax ?? null}
                              emptyValue={null}
                              onChange={(value) => {
                                patchCriteria({ amountMax: value })
                              }}
                            />
                          </div>
                        </label>
                        <label class={styles.field}>
                          <span class={styles.fieldLabel}>Date between</span>
                          <div class={styles.inlineGroup}>
                            <input
                              class={styles.input}
                              type="date"
                              value={current().criteria.dateFrom ?? ''}
                              onInput={(e) => {
                                patchCriteria({ dateFrom: e.currentTarget.value || null })
                              }}
                            />
                            <input
                              class={styles.input}
                              type="date"
                              value={current().criteria.dateTo ?? ''}
                              onInput={(e) => {
                                patchCriteria({ dateTo: e.currentTarget.value || null })
                              }}
                            />
                          </div>
                        </label>
                      </div>
                    </section>

                    <section class={styles.editorSection}>
                      <h4 class={styles.editorSectionTitle}>Narrow by type, category or account</h4>
                      <div class={styles.field}>
                        <span class={styles.fieldLabel}>Transaction types</span>
                        <div class={styles.chipRow}>
                          <For each={TX_TYPES}>
                            {(type) => (
                              <button
                                type="button"
                                class={`${styles.chip} ${current().criteria.types.includes(type.value) ? styles.chipActive : ''}`}
                                onClick={() => {
                                  patchCriteria({
                                    types: current().criteria.types.includes(type.value)
                                      ? current().criteria.types.filter((t) => t !== type.value)
                                      : [...current().criteria.types, type.value],
                                  })
                                }}
                              >
                                {type.label}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>

                      <div class={styles.field}>
                        <span class={styles.fieldLabel}>Categories</span>
                        <div class={styles.chipRow}>
                          <For each={categories()}>
                            {(cat) => (
                              <button
                                type="button"
                                class={`${styles.chip} ${current().criteria.categoryIds.includes(cat.id) ? styles.chipActive : ''}`}
                                onClick={() => {
                                  patchCriteria({
                                    categoryIds: toggleInList(
                                      current().criteria.categoryIds,
                                      cat.id
                                    ),
                                  })
                                }}
                              >
                                <CategoryDot color={cat.color} />
                                {cat.name}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>

                      <div class={styles.field}>
                        <span class={styles.fieldLabel}>Accounts</span>
                        <div class={styles.chipRow}>
                          <For each={accounts()}>
                            {(acct) => (
                              <button
                                type="button"
                                class={`${styles.chip} ${current().criteria.accountIds.includes(acct.id) ? styles.chipActive : ''}`}
                                onClick={() => {
                                  patchCriteria({
                                    accountIds: toggleInList(
                                      current().criteria.accountIds,
                                      acct.id
                                    ),
                                  })
                                }}
                              >
                                {acct.name}
                              </button>
                            )}
                          </For>
                        </div>
                      </div>
                    </section>

                    <p class={styles.ruleSummary}>{describeTagRuleCriteria(current().criteria)}</p>

                    <Show when={preview()}>
                      {(result) => (
                        <div class={styles.previewBox} data-test-id="tag-rule-preview">
                          <strong>
                            {result().matched} matching transaction
                            {result().matched === 1 ? '' : 's'}, {result().new_matches} would be
                            newly tagged
                          </strong>
                          <Show when={result().truncated}>
                            <span class={styles.warning}>
                              Only the most recent {formatNumber(result().scanned)} transactions
                              were scanned.
                            </span>
                          </Show>

                          {/* Under AND a single unsatisfied condition zeroes the whole result, and
                              nothing on screen says which one — most often a category or account
                              chip left selected from an earlier edit. Break the count down per
                              condition so the culprit is the row reading 0. */}
                          <Show
                            when={
                              result().matched === 0 &&
                              current().criteria.match === 'all' &&
                              (result().conditions?.length ?? 0) > 1
                            }
                          >
                            <div class={styles.conditionBreakdown} data-test-id="tag-rule-why">
                              <span class={styles.conditionHint}>
                                Every condition must match (AND). On its own, each matched:
                              </span>
                              <ul class={styles.conditionList}>
                                <For each={result().conditions}>
                                  {(condition) => (
                                    <li
                                      class={
                                        condition.matched === 0 ? styles.conditionZero : undefined
                                      }
                                    >
                                      <span class={styles.conditionLabel}>{condition.label}</span>
                                      <span class={styles.conditionCount}>
                                        {condition.matched}
                                        {condition.matched === 0 ? ' ← blocks the rule' : ''}
                                      </span>
                                    </li>
                                  )}
                                </For>
                              </ul>
                            </div>
                          </Show>

                          <Show when={result().sample.length > 0}>
                            <ul class={styles.sampleList}>
                              <For each={result().sample}>
                                {(row) => (
                                  <li>
                                    <span>{formatDate(row.date)}</span>
                                    <span class={styles.sampleDesc}>{row.description}</span>
                                    <span class={styles.sampleAmount}>
                                      {formatCurrency(row.amount)}
                                    </span>
                                  </li>
                                )}
                              </For>
                            </ul>
                          </Show>
                        </div>
                      )}
                    </Show>

                    <div class={styles.editorActions}>
                      <button
                        class={styles.secondaryButton}
                        type="button"
                        disabled={previewing()}
                        onClick={() => void runPreview()}
                      >
                        {previewing() ? 'Checking…' : 'Preview matches'}
                      </button>
                      <button
                        class={styles.secondaryButton}
                        type="button"
                        disabled={applying()}
                        onClick={() => void applyRules(true)}
                      >
                        {applying() ? 'Applying…' : 'Apply to existing transactions'}
                      </button>
                      <button
                        class={styles.primaryButton}
                        type="button"
                        onClick={() => void saveRule()}
                      >
                        {current().id === null ? 'Save rule' : 'Update rule'}
                      </button>
                      <button
                        class={styles.ghostButton}
                        type="button"
                        onClick={() => {
                          setDraft(null)
                          setPreview(null)
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </Show>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}
