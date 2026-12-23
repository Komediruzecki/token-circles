/**
 * What part of a page does not come from the texts' layer (shared/i18n/copy.ts). Draw it in the test
 * language, which puts every text of the layer in ⟦brackets⟧, and hand it here: whatever still has
 * letters outside them is written into the page, and would stay English in every language.
 *
 * What a person wrote, like the name of an account, is theirs and stays as it is: hand those in
 * `theirs`.
 */
const SPOKEN = ['aria-label', 'title', 'placeholder', 'alt'] as const

export function unmovedTexts(root: Element, theirs: readonly string[] = []): string[] {
  const texts: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    if (walker.currentNode.parentElement?.closest('script, style')) continue
    texts.push(walker.currentNode.textContent ?? '')
  }
  for (const element of [root, ...root.querySelectorAll('*')]) {
    texts.push(...SPOKEN.map((name) => element.getAttribute(name) ?? ''))
  }
  return texts
    .map((text) => theirs.reduce((left, own) => left.replaceAll(own, ''), text))
    .map((text) => text.replace(/⟦[^⟧]*⟧/gu, '').trim())
    .filter((text) => /\p{L}/u.test(text))
}
