/** What the category list and Go through are both made of. */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { foldText } from '../../../../shared/filing/words'
import { compareText, formatNumber } from '../../../../shared/i18n/format'
import CategoryIcon from '../../components/CategoryIcon'
import { formatCurrency } from '../../core/api'
import styles from './CategoryReview.module.css'
import { choiceOf, keyOfCategory, totalsOf } from './review'
import type { Accessor } from 'solid-js'
import type {
  CategoryChoice,
  CategoryOffer,
  OfferedCategory,
} from '../../../../shared/filing/planFiling'
import type { Currency } from '../../types/models'
import type { PickableCategory, ReviewPayee } from './review'

const ICONS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M6 9l6 6 6-6',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  none: 'M12 21a9 9 0 100-18 9 9 0 000 18zM5.6 5.6l12.8 12.8',
} as const

export function Glyph(props: { name: keyof typeof ICONS; size?: number; class?: string }) {
  return (
    <svg
      class={props.class}
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[props.name]} />
    </svg>
  )
}

export const plural = (count: number, one: string): string =>
  `${formatNumber(count)} ${count === 1 ? one : `${one}s`}`

const signed = (amount: number, currency: string, type: ReviewPayee['type']): string =>
  `${type === 'income' ? '+' : '-'}${formatCurrency(Math.abs(amount), currency as Currency)}`

/**
 * Escape in a dialog of the review shuts that dialog. Setup's wizard is a modal of its own that
 * dialogFocus stands aside for, so there Escape went past the dialog and asked to leave setup.
 */
export const shutOnEscape = (shut: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  shut()
}

/** What the payee's rows add up to, each currency by itself. */
export const totalText = (payee: ReviewPayee): string =>
  totalsOf(payee)
    .map(({ amount, currency }) => signed(amount, currency, payee.type))
    .join(', ')

export const rowCount = (payees: readonly ReviewPayee[]): number =>
  payees.reduce((sum, payee) => sum + payee.rows.length, 0)

export const iconOf = (
  category: OfferedCategory | PickableCategory,
  categories: readonly PickableCategory[]
): string | null | undefined =>
  categories.find((one) => keyOfCategory(one) === keyOfCategory(category))?.icon

/** The rows behind a payee: when, from which account, how much. */
export function PayeeRows(props: { payee: ReviewPayee; most?: number }) {
  const most = () => props.most ?? 6
  const more = () => props.payee.rows.length - most()
  return (
    <ul class={styles.rows}>
      <For each={props.payee.rows.slice(0, most())}>
        {(row) => (
          <li>
            <span class={styles.day}>{formatDate(row.date)}</span>
            <span class={styles.account}>{row.account}</span>
            <span class={styles.money}>{signed(row.amount, row.currency, row.type)}</span>
          </li>
        )}
      </For>
      <Show when={more() > 0}>
        <li class={styles.moreRows}>{formatNumber(more())} more</li>
      </Show>
    </ul>
  )
}

/** The bank's own text, where the name alone leaves something out. */
export const rawText = (payee: ReviewPayee): string => {
  const text = payee.rows[0]!.description.trim()
  return text === payee.payee ? '' : text
}

export interface PickOption {
  key: string
  name: string
  /** What the button says; "Keep Other" for the sheet's own word. */
  label: string
  icon?: string | null
  choice: CategoryChoice
  offer: CategoryOffer | null
}

/** The offers of a payee, then the sheet's own word for it. */
export function offerOptions(
  payee: ReviewPayee,
  categories: readonly PickableCategory[]
): PickOption[] {
  const options: PickOption[] = payee.offers.map((offer) => ({
    ...optionOf(offer.category, categories),
    offer,
  }))
  const given = payee.given
  if (given !== null) {
    options.push({
      key: `given|${given}`,
      name: given,
      label: `Keep ${given}`,
      icon: null,
      choice: { name: given },
      offer: null,
    })
  }
  return options
}

/** A category as a button, with nothing said for it. */
export const optionOf = (
  category: OfferedCategory,
  categories: readonly PickableCategory[]
): PickOption => ({
  key: keyOfCategory(category),
  name: category.name,
  label: category.name,
  icon: iconOf(category, categories),
  choice: choiceOf(category),
  offer: null,
})

/** Every category a payee was not offered, its own type's first, the other type's apart. */
export function otherOptions(
  payee: ReviewPayee,
  categories: readonly PickableCategory[]
): { own: PickOption[]; others: PickOption[] } {
  const offered = new Set(payee.offers.map(({ category }) => keyOfCategory(category)))
  const options = (wanted: (type: string | null) => boolean): PickOption[] =>
    categories
      .filter((category) => wanted(category.type) && !offered.has(keyOfCategory(category)))
      .sort((a, b) => compareText(a.name, b.name))
      .map((category) => ({
        key: keyOfCategory(category),
        name: category.name,
        label: category.name,
        icon: category.icon,
        choice: choiceOf(category),
        offer: null,
      }))
  return {
    own: options((type) => type === payee.type),
    others: options((type) => type !== payee.type && (type === 'income' || type === 'expense')),
  }
}

export const otherTypeLabel = (payee: ReviewPayee): string =>
  payee.type === 'expense' ? 'Income categories' : 'Expense categories'

export function OptionIcon(props: { option: Pick<PickOption, 'name' | 'icon'>; size?: number }) {
  return <CategoryIcon name={props.option.name} icon={props.option.icon} size={props.size ?? 16} />
}

/**
 * Picking from every category: what is typed, and what it leaves. The panel draws it as chips,
 * Go through as tiles.
 */
export function createPicker(
  payee: Accessor<ReviewPayee>,
  categories: Accessor<readonly PickableCategory[]>
) {
  const [text, setText] = createSignal('')
  const [otherType, setOtherType] = createSignal(false)
  const offers = createMemo(() => offerOptions(payee(), categories()))
  const rest = createMemo(() => otherOptions(payee(), categories()))
  const query = createMemo(() => foldText(text()).trim())
  const matches = (option: PickOption) => foldText(option.name).includes(query())
  const shownOffers = createMemo(() => offers().filter(matches))
  const shownRest = createMemo(() => {
    const { own, others } = rest()
    // Typed for, the other type's are found too.
    return [...own, ...(otherType() || query() !== '' ? others : [])].filter(matches)
  })
  return {
    text,
    setText,
    offers: shownOffers,
    rest: shownRest,
    /** The other type's categories stay behind a button until they are asked for. */
    canShowOthers: () => query() === '' && !otherType() && rest().others.length > 0,
    showOthers: () => setOtherType(true),
    /** What was typed, when no category of the payee's type has that name yet. */
    newName: createMemo((): string | null => {
      const name = text().trim()
      const taken = [...offers(), ...rest().own].some((option) => foldText(option.name) === query())
      return name === '' || taken ? null : name
    }),
  }
}

export type Picker = ReturnType<typeof createPicker>

/** Finds a category, or names a new one: the same field, with the button for it always in view. */
export function PickField(props: {
  picker: Picker
  onPick: (choice: CategoryChoice) => void
  fieldRef?: (el: HTMLInputElement) => void
}) {
  const [naming, setNaming] = createSignal(false)
  let field!: HTMLInputElement
  const label = () => (naming() ? 'Name of the new category' : 'Find a category')
  const add = () => {
    const name = props.picker.newName()
    if (name !== null) props.onPick({ name })
    else {
      setNaming(true)
      field.focus()
    }
  }
  return (
    <div class={styles.pickField}>
      <label class={styles.find}>
        <Glyph name={naming() ? 'plus' : 'search'} />
        <span class={styles.srOnly}>{label()}</span>
        <input
          ref={(el) => {
            field = el
            props.fieldRef?.(el)
          }}
          type="text"
          placeholder={label()}
          autocomplete="off"
          enterkeyhint="done"
          maxlength={100}
          data-test-id="category-find"
          value={props.picker.text()}
          onInput={(e) => props.picker.setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.isComposing) return
            e.preventDefault()
            const first = naming()
              ? undefined
              : [...props.picker.offers(), ...props.picker.rest()][0]
            if (props.picker.text().trim() === '') return
            if (first) props.onPick(first.choice)
            else add()
          }}
        />
      </label>
      <button type="button" class={styles.btn} data-test-id="category-new" onClick={add}>
        <Show when={props.picker.newName()} fallback="New category">
          {(name) => <span class={styles.newName}>Add “{name()}”</span>}
        </Show>
      </button>
    </div>
  )
}
