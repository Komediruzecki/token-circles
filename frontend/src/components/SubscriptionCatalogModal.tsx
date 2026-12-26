/**
 * SubscriptionCatalogModal: the subscriptions most people have, to tick instead of filling in a form
 * for each. One row per service: a tick, its mark (`matchBrand`, so it looks here as it will in the
 * list), its name and what it costs. A ticked one has its price in a field, and its plans on one track
 * under the name; a plan is a price to start from, so the one lit is the one the price stands at. All
 * of them are added in one go.
 *
 * A price is held as raw text while it is typed (so "0", an empty field and trailing decimals all type
 * cleanly), and written as money when the field is left.
 *
 * The list is a form-kit form (components/form): each ticked subscription's price is a field, named by
 * the subscription, and checked by the rules both runtimes run for a bill (shared/billSchema.ts). A
 * price they refuse is said under its row, in their words, and focus goes to it; one the runtime
 * refuses is marked there too, and the rest are added. A refusal no price can fix (another profile's
 * category, being offline) is said in the notice, naming the subscription. Price mistakes used to be a
 * toast, "Fix the highlighted subscription prices", and a refusal from the runtime a toast too, after
 * the dialog had closed.
 */
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js'
import { checkBillCreate } from '../../../shared/billSchema'
import { apiPost, formatCurrency, getLocalCurrency, showToast } from '../core/api'
import { ApiError } from '../core/apiError'
import { typedAmount, writeAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import BrandGlyph from '../features/BrandGlyph'
import { matchBrand } from '../features/subscriptionBrands'
import { CATALOG_ITEMS, SUBSCRIPTION_CATALOG } from '../features/subscriptionCatalog'
import { dialogFocusWhile } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import { pressBeside } from '../utils/pressBeside'
import { createForm, FormNotice, SubmitButton } from './form'
import { refusedMessages } from './refusedSubscriptions'
import { CATALOG } from './SubscriptionCatalogModal.messages'
import styles from './SubscriptionCatalogModal.module.css'
import type { JSX } from 'solid-js'
import type { FieldErrors } from '../../../shared/refusal'
import type { CatalogItem, CatalogPlan } from '../features/subscriptionCatalog'
import type { RefusedSubscription } from './refusedSubscriptions'

/** Minimal category shape the catalog needs to resolve a category_id. */
export interface CatalogCategory {
  id: number
  name: string
  type: string
}

export interface SubscriptionCatalogModalProps {
  isOpen: () => boolean
  onClose: () => void
  categories: () => CatalogCategory[]
}

const todayIso = () => localToday()

/**
 * The amount a row's price text stands for: the catalog's price when it is blank, a number when it
 * reads as one, and the text itself when it does not, so the bill rules say what is wrong with it.
 */
function amountOf(item: CatalogItem, text: string | undefined): number | string {
  return typedAmount(text ?? '') ?? item.price
}

/** What the bill rules say about a row's price, or undefined when it can be added. */
function priceProblem(item: CatalogItem, text: string | undefined): string | undefined {
  const checked = checkBillCreate({
    name: item.name,
    amount: amountOf(item, text),
    dueDate: todayIso(),
    frequency: 'monthly',
    type: 'subscription',
  })
  return checked.ok ? undefined : checked.fields.amount
}

/** The plan an amount is the price of. */
const planAt = (item: CatalogItem, amount: number | string): CatalogPlan | undefined =>
  item.plans?.find((plan) => Math.abs(plan.price - Number(amount)) < 0.005)

const itemNamed = (name: string) => CATALOG_ITEMS.find((candidate) => candidate.name === name)

export function SubscriptionCatalogModal(props: SubscriptionCatalogModalProps) {
  const [search, setSearch] = createSignal('')
  /** The services ticked, in the order they were. The form holds what stands in each price field. */
  const [chosen, setChosen] = createSignal<readonly string[]>([])
  const isChosen = (name: string) => chosen().includes(name)
  const drop = (name: string) => {
    setChosen((names) => names.filter((other) => other !== name))
  }

  const groups = createMemo(() => {
    const q = search().trim().toLowerCase()
    if (!q) return SUBSCRIPTION_CATALOG
    return SUBSCRIPTION_CATALOG.map((g) => ({
      id: g.id,
      items: g.items.filter((i) => i.name.toLowerCase().includes(q)),
    })).filter((g) => g.items.length > 0)
  })

  /** A price to put right may stand on a row the search leaves out, where nobody sees what is said. */
  const bringBack = (names: readonly string[]) => {
    const listed = groups().flatMap((g) => g.items)
    if (names.some((name) => !listed.some((item) => item.name === name))) setSearch('')
  }

  /** Each ticked row's price that cannot be added as it stands, and why. */
  const wrongPrices = (values: Record<string, string>): FieldErrors => {
    const fields: FieldErrors = {}
    for (const name of chosen()) {
      const item = itemNamed(name)
      const problem = item ? priceProblem(item, values[name]) : undefined
      if (problem) fields[name] = problem
    }
    return fields
  }

  const form = createForm<Record<string, string>, number>({
    initial: {},
    check: wrongPrices,
    send: async (values) => {
      const due = todayIso()
      let ok = 0
      const refused: Array<RefusedSubscription & { fields: FieldErrors }> = []
      for (const name of chosen()) {
        const item = itemNamed(name)
        const amount = item ? amountOf(item, values[name]) : null
        if (!item || typeof amount !== 'number') continue
        try {
          await apiPost('/api/bills', {
            name,
            amount,
            dueDate: due,
            category_id: resolveCategoryId(item),
            frequency: 'monthly',
            type: 'subscription',
          })
          ok += 1
          drop(name)
        } catch (err) {
          console.error('Failed to add subscription', name, err)
          refused.push({ name, error: err, fields: err instanceof ApiError ? err.fields : {} })
        }
      }
      if (ok > 0) showToast(CATALOG.added(ok), 'success')
      if (refused.length === 0) return ok

      // A price the runtime refused is marked under its row; anything else goes in the notice,
      // under a name no field has, naming the subscriptions it is about.
      const marks: FieldErrors = {}
      const elsewhere: RefusedSubscription[] = []
      for (const { name, error, fields } of refused) {
        if (fields.amount) marks[name] = fields.amount
        else elsewhere.push({ name, error })
      }
      bringBack(Object.keys(marks))
      refusedMessages(elsewhere).forEach((message, index) => {
        marks[`refused:${String(index)}`] = message
      })
      throw new ApiError(400, Object.values(marks).join(' '), marks)
    },
    saved: () => {
      setChosen([])
      form.reset({})
      props.onClose()
    },
    failure: () => CATALOG.addFailed,
  })

  /** Ticked again, a service has the price that was typed for it. */
  const tick = (item: CatalogItem) => {
    if (isChosen(item.name)) {
      drop(item.name)
      form.mark(item.name, undefined)
      return
    }
    if (form.values[item.name] === undefined) form.set(item.name, writeAmount(item.price))
    setChosen((names) => [...names, item.name])
  }

  const takePlan = (item: CatalogItem, plan: CatalogPlan) => {
    form.set(item.name, writeAmount(plan.price))
    form.mark(item.name, undefined)
  }

  /**
   * Writes a typed price as money, "17,49" as 17.49 and a blank one as the catalog's own, or answers
   * what is wrong with it. Never while it is typed: that would rewrite the field under the caret.
   */
  const writePrice = (item: CatalogItem): string | undefined => {
    const text = form.values[item.name]
    const problem = priceProblem(item, text)
    if (!problem) form.set(item.name, writeAmount(Number(amountOf(item, text))))
    return problem
  }

  /**
   * A ticked row's price input, registered with the form while it is on the page, as a `Field`
   * registers its control: the form moves focus to it and keeps its words out of the notice. A
   * `Field` would put its own label and message inside the row.
   */
  const Registered = (p: { name: string; id: string; children: JSX.Element }) => {
    // A row's name and input are fixed while it is ticked, so it registers once.
    onCleanup(form.register(p.name, p.id))
    return p.children
  }

  /** What the ticked ones come to a month. A price that is no number yet adds nothing. */
  const total = createMemo(() =>
    chosen().reduce((sum, name) => {
      const item = itemNamed(name)
      const amount = item ? amountOf(item, form.values[name]) : 0
      return sum + (typeof amount === 'number' ? amount : 0)
    }, 0)
  )

  // Catalog prices are in the user's currency, and a bill added from here is saved in it.
  const money = (n: number) => formatCurrency(n)

  const resolveCategoryId = (item: CatalogItem): number | undefined => {
    const cats = props.categories().filter((c) => c.type === 'expense')
    const brandCat = matchBrand(item.name).defaultCategory
    const hints = [...item.categoryHints, brandCat]
    for (const hint of hints) {
      const hit = cats.find((c) => c.name.toLowerCase() === hint.toLowerCase())
      if (hit) return hit.id
    }
    return undefined
  }

  /** A row's plans, once it is ticked. A price of its own leaves none of them lit. */
  const plansOf = (item: CatalogItem, plans: readonly CatalogPlan[]) => {
    const now = () => planAt(item, amountOf(item, form.values[item.name]))
    return (
      <div class={styles.plans}>
        <div
          class={styles.track}
          role="group"
          aria-label={CATALOG.plans({ name: item.name })}
          data-test-id="catalog-plans"
        >
          <For each={plans}>
            {(plan) => {
              const said = () => CATALOG.planPrice({ plan: plan.label, price: money(plan.price) })
              return (
                <button
                  type="button"
                  class={styles.segment}
                  aria-label={said()}
                  title={said()}
                  aria-pressed={now() === plan}
                  aria-disabled={form.submitting() ? 'true' : undefined}
                  onClick={() => {
                    if (!form.submitting()) takePlan(item, plan)
                  }}
                >
                  {plan.label}
                </button>
              )
            }}
          </For>
        </div>
      </div>
    )
  }

  const row = (item: CatalogItem) => {
    const brand = matchBrand(item.name)
    const known = brand.displayName !== ''
    const priceId = `catalog-price-${createUniqueId()}`
    const errorId = `${priceId}-error`
    const problem = () => (isChosen(item.name) ? form.error(item.name) : undefined)
    /** What the catalog's price is for, "Standard" beside Netflix, until the track says it. */
    const listed = planAt(item, item.price)?.label ?? item.tier
    const tier = () => (isChosen(item.name) && item.plans ? undefined : listed)
    return (
      <div class={styles.row} data-test-id="catalog-row" data-name={item.name}>
        <label class={styles.main}>
          <input
            type="checkbox"
            class={styles.check}
            data-test-id="catalog-tick"
            checked={isChosen(item.name)}
            aria-disabled={form.submitting() ? 'true' : undefined}
            onClick={(e) => {
              // The add took the rows it was pressed on.
              if (form.submitting()) e.preventDefault()
            }}
            onKeyDown={(e) => {
              // Enter ticks, as Space does. On its own it would add the batch.
              if (e.key !== 'Enter') return
              e.preventDefault()
              e.currentTarget.click()
            }}
            onChange={() => {
              tick(item)
            }}
          />
          <span
            class={styles.badge}
            aria-hidden="true"
            style={{
              color: brand.color,
              background: `color-mix(in oklab, ${brand.color} 14%, transparent)`,
            }}
          >
            <Show when={known} fallback={<b>{item.name.charAt(0)}</b>}>
              <BrandGlyph brand={brand} />
            </Show>
          </span>{' '}
          <span class={styles.name}>{item.name}</span> <span class={styles.tier}>{tier()}</span>{' '}
          <Show when={!isChosen(item.name)}>
            <span class={styles.listed}>{money(item.price)}</span>
          </Show>
        </label>
        <Show when={isChosen(item.name)}>
          <Registered name={item.name} id={priceId}>
            <span
              class={styles.priceWrap}
              classList={{ [styles.priceWrapError]: Boolean(problem()) }}
            >
              <input
                id={priceId}
                class={styles.price}
                type="text"
                inputmode="decimal"
                data-test-id="catalog-price"
                value={form.values[item.name] ?? ''}
                onInput={(e) => {
                  form.set(item.name, e.currentTarget.value)
                }}
                onKeyDown={(e) => {
                  // Enter writes this price; it does not add the batch.
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  const wrong = writePrice(item)
                  form.mark(item.name, wrong)
                  if (!wrong) e.currentTarget.blur()
                }}
                onBlur={() => {
                  if (isChosen(item.name)) writePrice(item)
                }}
                aria-label={CATALOG.price({ name: item.name })}
                aria-invalid={problem() ? 'true' : undefined}
                aria-describedby={problem() ? errorId : undefined}
              />
              <span class={styles.cur}>{getLocalCurrency()}</span>
            </span>
          </Registered>
          <Show when={problem()}>
            <p id={errorId} class={styles.priceError}>
              {problem()}
            </p>
          </Show>
          <Show when={item.plans}>{(plans) => plansOf(item, plans())}</Show>
        </Show>
      </div>
    )
  }

  // Stays on the page while shut, faded out: focus goes in each time it opens and back each time
  // it shuts.
  let modalRef: HTMLDivElement | undefined
  let searchRef: HTMLInputElement | undefined
  useSheetViewport(props.isOpen)
  dialogFocusWhile(props.isOpen, () => modalRef, {
    onEscape: () => {
      props.onClose()
    },
  })

  return (
    <div
      class={styles.overlay}
      classList={{ [styles.open]: props.isOpen() }}
      // Faded out while shut but still on the page: inert then, out of the tab order and the
      // accessibility tree, as the Guided Orbit is.
      inert={!props.isOpen()}
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      {/* Modal only while open: it stays in the page when closed. */}
      <div
        ref={modalRef}
        class={styles.modal}
        role="dialog"
        aria-modal={props.isOpen() ? 'true' : undefined}
        aria-label={CATALOG.title}
      >
        <div class={styles.head}>
          <h2 class={styles.title}>{CATALOG.title}</h2>
          <button
            class={styles.close}
            onClick={props.onClose}
            aria-label={WORDS.close}
            type="button"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path stroke-linecap="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form
          class={styles.form}
          {...form.attrs}
          onSubmit={(e) => {
            bringBack(Object.keys(wrongPrices(form.values)))
            return form.submit(e)
          }}
          data-test-id="catalog-form"
        >
          <div class={styles.search}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m20 20-4.8-4.8" />
            </svg>
            <input
              ref={searchRef}
              class={styles.searchInput}
              type="text"
              placeholder={CATALOG.search}
              value={search()}
              onInput={(e) => setSearch(e.currentTarget.value)}
              onKeyDown={(e) => {
                // Enter searches; it does not add the batch.
                if (e.key === 'Enter') e.preventDefault()
              }}
              aria-label={CATALOG.searchLabel}
            />
            <Show when={search() !== ''}>
              <button
                type="button"
                class={styles.searchClear}
                aria-label={CATALOG.clearSearch}
                onClick={() => {
                  setSearch('')
                  searchRef?.focus()
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </Show>
          </div>

          <div class={styles.scroll}>
            <For each={groups()}>
              {(g) => (
                <section>
                  <h3 class={styles.groupLabel}>{CATALOG.group(g.id)}</h3>
                  <For each={g.items}>{row}</For>
                </section>
              )}
            </For>
            <Show when={groups().length === 0}>
              <p class={styles.empty}>{CATALOG.noMatch({ search: search() })}</p>
            </Show>
          </div>

          <div class={styles.footer}>
            <FormNotice form={form} testId="catalog-notice" class={styles.footerNotice} />
            <div class={styles.footerRow}>
              <span class={styles.total} data-test-id="catalog-total">
                <Show when={chosen().length > 0} fallback={CATALOG.noneSelected}>
                  <b>{CATALOG.aMonth({ amount: money(total()) })}</b>
                  <span>{CATALOG.selected(chosen().length)}</span>
                </Show>
              </span>
              <SubmitButton
                class={styles.add}
                data-test-id="catalog-add"
                busy={form.submitting()}
                savingLabel={CATALOG.adding}
                unchanged={chosen().length === 0}
              >
                {chosen().length > 0 ? CATALOG.addSome({ n: chosen().length }) : CATALOG.add}
              </SubmitButton>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function SubscriptionCatalogModalDefault(props: SubscriptionCatalogModalProps) {
  return <SubscriptionCatalogModal {...props} />
}
