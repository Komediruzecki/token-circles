/**
 * A sentence with an element in it: a bold address, a link, a button.
 *
 * It is one text, with a place for the element like for any other value, so that a language which
 * puts the address first moves the bold with it:
 *
 *   <p>
 *     {withSlots(ACCOUNT.linkSent(slots('email')), {
 *       email: () => <strong>{props.email}</strong>,
 *     })}
 *   </p>
 *
 * What a person typed goes in through a slot or as a value, never into the text itself: a brace in it
 * is not read as a place, as a slot has a mark before its brace that nobody types.
 * From MercuryPitch (src/lib/i18n/rich-text.ts there).
 */
import type { JSX } from 'solid-js'

/** A word joiner: no width, and on no keyboard. */
const MARK = '\u2060'

/** Values that leave their places in the text, marked, for withSlots to fill: `slots('email')`. */
export function slots<const Name extends string>(
  ...names: readonly Name[]
): Readonly<Record<Name, string>> {
  return Object.fromEntries(names.map((name) => [name, `${MARK}{${name}}`])) as Record<Name, string>
}

const PLACE = /\u2060\{(\w+)\}/gu

/**
 * The text, with what `draw` has for a slot put in it, in the order the text has them. A slot it has
 * nothing for is left as written.
 */
export function withSlots(
  text: string,
  draw: Readonly<Record<string, () => JSX.Element>>
): JSX.Element[] {
  const parts: JSX.Element[] = []
  let from = 0
  for (const place of text.matchAll(PLACE)) {
    const make = draw[place[1]]
    if (make === undefined) continue
    if (place.index > from) parts.push(text.slice(from, place.index))
    parts.push(make())
    from = place.index + place[0].length
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}
