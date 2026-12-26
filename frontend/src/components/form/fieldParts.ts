/**
 * What every look of a field has, whatever it is drawn as: its ids, its place in the form (which
 * finds it to put focus on what is wrong), its message, and what describes its control. `Field` is
 * the boxed look, `components/lineForm` the one on a line.
 */
import { createEffect, createUniqueId, onCleanup } from 'solid-js'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from './createForm'

export interface FieldPartsOptions<T extends FormValues> {
  form: Form<T>
  /** One of the form's values, or `<list>.<index>.<field>` for a field of a row in a list. */
  name: FieldName<T>
  /** The control's id, when something outside the form names it. Unique otherwise. */
  id?: string
  /** Help that stays in sight under the field: it is named after the message. */
  hint?: JSX.Element
  /**
   * Other fields that belong to it and are out of sight now: what is wrong with one is said here, and a
   * refused save finds this control for it.
   */
  speaksFor?: () => readonly FieldName<T>[]
}

export interface FieldParts {
  readonly controlId: string
  readonly labelId: string
  readonly errorId: string
  readonly hintId: string
  /** What is wrong with it, or undefined. */
  message: () => string | undefined
  /** The ids that describe the control: the message first, then the hint. */
  describedBy: () => string | undefined
  /** Its value in the form, by its name. */
  value: () => unknown
}

/** Call it once, as the field is made: a field's form and name are fixed for its life. */
export function fieldParts<T extends FormValues>(props: FieldPartsOptions<T>): FieldParts {
  const controlId = props.id ?? `field-${createUniqueId()}`
  const errorId = `${controlId}-error`
  const hintId = `${controlId}-hint`
  onCleanup(props.form.register(props.name, controlId))
  const others = () => props.speaksFor?.() ?? []
  createEffect(() => {
    for (const name of others()) onCleanup(props.form.register(name, controlId))
  })
  const message = () =>
    [props.name, ...others()].map((name) => props.form.error(name)).find((said) => said)
  return {
    controlId,
    labelId: `${controlId}-label`,
    errorId,
    hintId,
    message,
    describedBy: () =>
      [message() ? errorId : null, props.hint ? hintId : null].filter(Boolean).join(' ') ||
      undefined,
    value: () =>
      props.name
        .split('.')
        .reduce<unknown>(
          (at, key) =>
            at !== null && typeof at === 'object'
              ? (at as Record<string, unknown>)[key]
              : undefined,
          props.form.values
        ),
  }
}
