/**
 * The category form, written once: its values, the check it runs before sending, the create or
 * update call, and the toast that says it worked.
 *
 * Two places create categories: the Categories page and the inline "+ Add category" dialog in
 * Bills. Each keeps its own markup and look and builds it from `Field` and `FormNotice`; what
 * happens on submit is this file, so the two cannot drift apart. When four places each had their
 * own form, two sent an icon and two did not, and each said something different when a save
 * failed, none of it the reason.
 *
 * The check is the one the local-first router and the Worker run (shared/categorySchema.ts), so a
 * blank name is caught here, in the same words, before anything is sent. A name that is already
 * taken needs the list, so the server answers it, and the kit puts its words under the name.
 *
 * An edit checks only what it changes, as the server does: a category saved under older rules (a
 * 3-digit color, a name over 100 characters) can still have its icon changed without its name
 * being refused.
 *
 * The Categories page also shows what an expense category holds: its kind, and whether it is
 * needed every month (`kinds`, shared/guidance/kinds.ts). The form shows what is stored, and what
 * the app makes of it. The Kind field's empty choice is "no kind stored", which the app reads as
 * the kind the name (or the parent) suggests: the page labels it with that guess (`guessed`), and
 * the guess follows the name as it is typed. "Needed every month" shows what the kind shown, or
 * the guess, makes of it until the person changes the box; from then on it is their choice, and is
 * sent as one, even with no kind.
 *
 * An edit sends a kind or a choice only when the person changed it. What it leaves out the server
 * keeps, so a kind only a later build knows (which this build shows as the guess) survives a change
 * of colour.
 *
 * An edit, and the count it asks for, go to the profile that owns the category (`profile_id`), not
 * the active one: with several profiles selected, the Categories page lists every selected
 * profile's categories, and a change to another profile's one sent as the active one answered 404.
 *
 * Turning off "Holds money lent or borrowed" clears the person and loan role on the category's rows,
 * in both runtimes. Before that save the form counts the rows that name a person
 * (GET /api/categories/:id/person-rows) and, when there are any, asks first. Declining sends
 * nothing and leaves the dialog open.
 */
import { createSignal } from 'solid-js'
import { checkCategoryCreate, checkCategoryEdit } from '../../../shared/categorySchema'
import {
  kindForName,
  kindIsEssential,
  readEssential,
  readKind,
} from '../../../shared/guidance/kinds'
import { fieldErrorsOf } from '../../../shared/refusal'
import { createForm, NOT_SENT } from '../components/form'
import { apiGet, apiPost, apiPut, showToast } from '../core/api'
import { showConfirm } from '../core/confirmStore'
import type { Kind } from '../../../shared/guidance/kinds'
import type { Form } from '../components/form'

export interface CategoryFormValues {
  name: string
  type: 'expense' | 'income'
  color: string
  icon: string
  /** The kind the Kind field shows, or '' for none. Sent only by a form that shows it. */
  kind: string
  /** What "Needed every month" shows. Sent only by a form that shows it. */
  essential: boolean
  /** Exclude transactions in this category from income/expense totals and charts. */
  exclude_from_totals: boolean
  /** Holds money lent or borrowed; keeps exclude_from_totals on and feeds Who owes whom. */
  holds_loans: boolean
}

/** A category as a page holds one, to open it for editing. */
export interface EditableCategory {
  id: number
  /** The profile that owns the category, where an edit goes. */
  profile_id?: number | null
  name: string
  type: string
  color: string
  icon?: string | null
  kind?: string | null
  essential?: boolean | number | null
  exclude_from_totals?: boolean | number | null
  holds_loans?: boolean | number | null
  parent_id?: number | null
}

export interface CategoryFormOptions {
  /** The color a new category starts with: each page has its own. */
  color: string
  /** The category being edited, or null for a new one. Read when the form is sent. */
  editing?: () => EditableCategory | null
  /** After a save: close the dialog. The form itself is reset by `open`. */
  onSaved: () => void
  /** The dialog shows Kind and "Needed every month", so it sends them. */
  kinds?: boolean
  /**
   * The kind a category with none stored goes by: its parent's, or the one a name suggests
   * (`effectiveKind`). Without it, the one its name suggests.
   */
  guessKind?: (category: { name: string; parent_id: number | null }) => Kind | null
  /**
   * The profile a new category goes to, read when the form is sent: the bill's own when the bill
   * editor adds one while editing a bill of a profile other than the active one, so the bill can
   * take it. Left out, or answering nothing, the active profile.
   */
  profileId?: () => number | null | undefined
}

export type CategoryForm = Form<CategoryFormValues> & {
  /** Fill the form for a new category, or with `category` to edit it. */
  open: (category?: EditableCategory | null) => void
  /** Sets the name, and the kind and "Needed every month" with it while they are guesses. */
  setName: (name: string) => void
  /** Picks a kind; "Needed every month" follows it until it is chosen too. */
  chooseKind: (kind: string) => void
  /** Ticks or clears "Needed every month". */
  chooseEssential: (essential: boolean) => void
  /** Ticks or clears "Holds money lent or borrowed", keeping exclude_from_totals on when ticked. */
  chooseHoldsLoans: (holdsLoans: boolean) => void
  /** The kind the app goes by while none is stored: the empty choice of the Kind field. */
  guessed: () => Kind | null
  /**
   * Whether "Needed every month" still follows the kind: no choice is stored and the person has not
   * changed the box in this dialog. The page says so under the box while it does.
   */
  essentialFollows: () => boolean
}

/** The kind and the choice stored for the category being edited: null where nothing is chosen. */
interface Stored {
  kind: Kind | null
  essential: boolean | null
  excludeFromTotals: boolean
  holdsLoans: boolean
}

/**
 * The question before a save turns off "Holds money lent or borrowed" on a category with `count`
 * rows that name a person. Whether the rows then count in totals depends on "Exclude from totals",
 * which the switch leaves as it was: `countsInTotals` is whether this save turns it off too.
 */
export function loanSwitchOffQuestion(count: number, countsInTotals: boolean): string {
  const rows = count === 1 ? '1 loan row' : `${count} loan rows`
  const after = countsInTotals
    ? 'They count in your totals again.'
    : 'They leave Who owes whom and stay out of your totals.'
  return `Turning this off clears the person on ${rows}. ${after}`
}

export function createCategoryForm(options: CategoryFormOptions): CategoryForm {
  const blank: CategoryFormValues = {
    name: '',
    type: 'expense',
    color: options.color,
    icon: '',
    kind: '',
    essential: kindIsEssential(null),
    exclude_from_totals: false,
    holds_loans: false,
  }
  /** What an edit opened with: a value still the same is not checked. Null for a new category. */
  let opened: CategoryFormValues | null = null
  /** What the category being edited has stored. Nothing, for a new one. */
  let stored: Stored = { kind: null, essential: null, excludeFromTotals: false, holdsLoans: false }
  /** The parent of the category being edited, which the kind's guess can go by. */
  let parentId: number | null = null
  /** Whether the person changed "Needed every month" in this dialog. */
  const [essentialPicked, setEssentialPicked] = createSignal(false)
  /** Whether the category being edited has a choice stored: a signal, so the page can follow it. */
  const [choiceStored, setChoiceStored] = createSignal(false)
  const essentialFollows = () => !essentialPicked() && !choiceStored()

  const guess = (name: string): Kind | null =>
    options.guessKind ? options.guessKind({ name, parent_id: parentId }) : kindForName(name)

  /** Whether "Needed every month" counts the category as essential with no choice stored. */
  const essentialByKind = (values: CategoryFormValues): boolean =>
    kindIsEssential(readKind(values.kind) ?? guess(values.name))

  /**
   * The body a save sends. Only the fields this form shows: an edit must not clear a parent or a
   * tax flag it never offered. A blank icon is sent as null and stored as the default.
   */
  const bodyOf = (values: CategoryFormValues, name: string): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      name,
      type: values.type,
      color: values.color,
      icon: values.icon.trim() || null,
    }
    if (!options.kinds) return body
    body.holds_loans = values.holds_loans
    body.exclude_from_totals = values.holds_loans ? true : values.exclude_from_totals
    // Another type takes neither, and an edit that changes the type clears both on the server.
    if (values.type !== 'expense') return opened ? body : { ...body, kind: null, essential: null }
    const kind = readKind(values.kind)
    const essential = values.essential ? 1 : 0
    if (!opened) {
      // A new category stores the kind shown (none: the app goes by the guess), and the box only
      // once the person changed it.
      return { ...body, kind, essential: essentialPicked() ? essential : null }
    }
    const edit: Record<string, unknown> = { ...body }
    if (values.kind !== opened.kind) edit.kind = kind
    // The box is sent when the person changed it, unless leaving it out keeps it as shown: when
    // it differs from what the dialog opened with, or from what the stored choice or the kind
    // makes of it after this save.
    const afterSave = stored.essential ?? essentialByKind(values)
    if (
      essentialPicked() &&
      (values.essential !== opened.essential || values.essential !== afterSave)
    ) {
      edit.essential = essential
    }
    return edit
  }

  /** The category being edited as stored, for the check: a field still the same is not checked. */
  const storedRow = (values: CategoryFormValues): Record<string, unknown> => ({
    name: values.name,
    type: values.type,
    color: values.color,
    icon: values.icon.trim() || null,
    kind: stored.kind,
    essential: stored.essential === null ? null : stored.essential ? 1 : 0,
    exclude_from_totals: stored.excludeFromTotals,
    holds_loans: stored.holdsLoans,
  })

  const form = createForm<CategoryFormValues>({
    initial: blank,
    check: (values) => {
      const body = bodyOf(values, values.name)
      return fieldErrorsOf(
        opened ? checkCategoryEdit(body, storedRow(opened)) : checkCategoryCreate(body)
      )
    },
    send: async (values) => {
      // A name the edit left alone goes back as it came, stray spaces and all. Trimmed, it is a
      // change, and checked as one: a long name with a trailing space would be refused for its
      // length on a color-only edit, the very edit the check against `opened` let through.
      const untouched = opened !== null && values.name === opened.name
      const name = untouched ? values.name : values.name.trim()
      const shown = name.trim()
      const body = bodyOf(values, name)
      const editing = options.editing?.()
      if (editing) {
        if (stored.holdsLoans && body.holds_loans === false) {
          const { count } = await apiGet<{ count: number }>(
            `/api/categories/${editing.id}/person-rows`,
            'active',
            { profileId: editing.profile_id }
          )
          if (count > 0) {
            const question = loanSwitchOffQuestion(count, body.exclude_from_totals === false)
            const turnOff = await showConfirm(question, { confirmText: 'Turn off', danger: true })
            if (!turnOff) throw NOT_SENT
          }
        }
        await apiPut(`/api/categories/${editing.id}`, body, { profileId: editing.profile_id })
        showToast(shown ? `Saved your changes to "${shown}".` : 'Saved your changes.', 'success')
        return
      }
      const profileId = options.profileId?.()
      if (profileId === undefined || profileId === null) await apiPost('/api/categories', body)
      else await apiPost('/api/categories', body, { profileId })
      showToast(`Added "${shown}" to your categories.`, 'success')
    },
    // The toast above says the save happened even when it lands after the dialog was cancelled and
    // opened again: cancelling did not undo it. Closing waits for `saved`, which runs only while
    // this is still the dialog that sent: closing another category's dialog would throw away what
    // is typed in it.
    saved: () => {
      options.onSaved()
    },
    failure: "Couldn't save the category. Try again.",
  })

  /** The box, while neither the person nor a stored choice says: what the kind or guess makes. */
  const follow = () => {
    if (essentialFollows()) {
      form.set('essential', essentialByKind(form.values))
    }
  }

  const open = (category?: EditableCategory | null) => {
    parentId = category?.parent_id ?? null
    const holdsLoans = Boolean(category?.holds_loans)
    stored = {
      kind: category && category.type === 'expense' ? readKind(category.kind) : null,
      essential: category && category.type === 'expense' ? readEssential(category.essential) : null,
      excludeFromTotals: holdsLoans ? true : Boolean(category?.exclude_from_totals),
      holdsLoans,
    }
    setEssentialPicked(false)
    setChoiceStored(stored.essential !== null)
    opened = category
      ? {
          name: category.name,
          type: category.type as CategoryFormValues['type'],
          color: category.color,
          icon: category.icon ?? '',
          kind: stored.kind ?? '',
          essential: stored.essential ?? kindIsEssential(stored.kind ?? guess(category.name)),
          exclude_from_totals: stored.excludeFromTotals,
          holds_loans: stored.holdsLoans,
        }
      : null
    form.reset(opened ?? blank)
  }

  const setName = (name: string) => {
    form.set('name', name)
    follow()
  }

  const chooseKind = (kind: string) => {
    form.set('kind', kind)
    follow()
  }

  const chooseEssential = (essential: boolean) => {
    setEssentialPicked(true)
    form.set('essential', essential)
  }

  const chooseHoldsLoans = (holdsLoans: boolean) => {
    form.set('holds_loans', holdsLoans)
    if (holdsLoans) form.set('exclude_from_totals', true)
  }

  const guessed = () => guess(form.values.name)

  return Object.assign(form, {
    open,
    setName,
    chooseKind,
    chooseEssential,
    chooseHoldsLoans,
    guessed,
    essentialFollows,
  })
}
