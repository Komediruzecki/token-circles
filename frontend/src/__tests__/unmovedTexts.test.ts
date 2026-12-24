/** The helper that finds a page's loose texts sees one in every place a page can have it. */
import { describe, expect, it } from 'vitest'
import { unmovedTexts } from './unmovedTexts'

function page(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

describe('the texts outside the layer', () => {
  it.each([
    ['a line', '<p>⟦Ñéẋţ··⟧</p><p>Next</p>', ['Next']],
    ['what a screen reader says', '<button aria-label="Close">⟦Çļöšé··⟧</button>', ['Close']],
    ['what a pointer brings up', '<button title="Close">⟦Çļöšé··⟧</button>', ['Close']],
    ['the words in an empty field', '<input placeholder="A name">', ['A name']],
    ['what a picture shows', '<img alt="Two circles">', ['Two circles']],
    ['a word beside a text', '<p>⟦Ñéẋţ··⟧ of <b>⟦ţĥŕéé··⟧</b></p>', ['of']],
    ['a word in a sentence that moved', '<p>⟦Ĝö ţö <b>Settings</b>··⟧</p>', ['Settings']],
    ['a word handed to a sentence', '<p>⟦Ĵàñûàŕý to Ḿàŕçĥ···⟧</p>', ['to']],
    ['a place nothing was put in', '<p>⟦Ĝö ţö {page}··⟧</p>', ['{page}']],
    ['a page in English', '<p>Next <b>one of us</b></p>', ['Next', 'one of us']],
  ])('finds %s', (_where, html, loose) => {
    expect(unmovedTexts(page(html))).toEqual(loose)
  })

  it.each([
    ['a sentence with a button in it', '<p>⟦Ĝö ţö <button>⟦Šéţţîñĝš···⟧</button>····⟧</p>', []],
    ['a sentence with a text in it', '<p>⟦Ýöû ĥåṽé ţĥé ⟦Ƀåšîç··⟧ þļåñ.····⟧</p>', []],
    [
      "a person's own words",
      '<p>⟦Ḿåîļš ĝö ţö <b>ana@example.com</b>····⟧</p>',
      ['ana@example.com'],
    ],
    ['numbers and signs', '<p>⟦Þåĝé··⟧ 1 / 12</p>', []],
  ])('leaves %s alone', (_what, html, theirs) => {
    expect(unmovedTexts(page(html), theirs)).toEqual([])
  })
})
