/**
 * The fields of an edit's body that differ from the body the same form would have sent for the
 * values it opened with.
 *
 * An editor fills from the page's list as its tab loaded it. Sending every field let a second,
 * older tab write its old values back over newer ones: a bill whose amount was changed there also
 * got its old due date back. Sending only what the person changed leaves the rest to whoever
 * changed it last. Both runtimes write only the fields a body carries.
 *
 * Values are compared as sent (`Object.is`), so build both bodies with the same function: 12.5
 * typed as "12,50" is then no change. An array or object value counts as changed unless it is the
 * same object, so compare those before calling this when that matters.
 */
export function changedFields(
  opened: Readonly<Record<string, unknown>>,
  current: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const changed: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(current)) {
    if (!Object.is(value, opened[key])) changed[key] = value
  }
  return changed
}
