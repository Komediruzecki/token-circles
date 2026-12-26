/**
 * What part of a page does not come from the texts' layer (shared/i18n/copy.ts). Draw it in the test
 * language, which writes every letter of the layer with an accent, and hand it here: a plain letter that
 * is left was written into the page, or handed to a sentence as a word of English, and would stay so in
 * every language.
 *
 * What a person wrote, like the name of an account, is theirs and stays as it is: hand those in
 * `theirs`.
 */
const SPOKEN = ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt'] as const

/** The words of an element itself: a sentence with a bold word in it is one text, and the word another. */
const ownWords = (element: Element): string =>
  [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')

/** The stretches of a text without one accented letter or bracket in them. */
const plainPieces = (text: string): string[] => text.split(/[^\0-\x7F]+/u)

export function unmovedTexts(root: Element, theirs: readonly string[] = []): string[] {
  const texts: string[] = []
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (!element.closest('script, style')) texts.push(ownWords(element))
    texts.push(...SPOKEN.map((name) => element.getAttribute(name) ?? ''))
  }
  return texts
    .map((text) => theirs.reduce((left, own) => left.replaceAll(own, ''), text))
    .flatMap(plainPieces)
    .map((piece) => piece.trim())
    .filter((piece) => /[a-z]/iu.test(piece))
}
