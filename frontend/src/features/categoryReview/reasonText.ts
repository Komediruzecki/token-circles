/** Why a category is offered or a row was filed (shared/filing/decide.ts), in a few words. */
import { foldText } from '../../../../shared/filing/words'
import type { FilingReason } from '../../../../shared/filing/decide'

const rowsOf = (count: number): string => `${count} earlier ${count === 1 ? 'row' : 'rows'}`

const share = (agreeing: number, of: number): string =>
  agreeing === of ? rowsOf(of) : `${agreeing} of ${rowsOf(of)}`

/** The words as the row itself spells them: the reader drops their marks and capitals. */
export function spelled(words: string, text: string): string {
  const written = text.split(/[^\p{L}\p{N}&+'’]+/u)
  return words
    .split(' ')
    .map((word) => written.find((one) => foldText(one).replace(/[&+'’]/g, '') === word) ?? word)
    .join(' ')
    .toLocaleLowerCase()
}

export function reasonText(reason: FilingReason, text = ''): string {
  switch (reason.by) {
    case 'history': {
      const said = share(reason.agreeing, reason.of)
      return reason.words ? `“${spelled(reason.words, text)}”: ${said}` : said
    }
    case 'keyword': {
      const keyword = reason.keyword.replace(/^\[|\]$/g, '')
      if (!keyword) return 'Your import rules'
      if (reason.own) return `Your word “${keyword}”`
      return reason.rows === 0
        ? `“${keyword}” in the text`
        : `“${keyword}”: ${share(reason.right, reason.rows)}`
    }
    case 'words':
      return `“${spelled(reason.word, text)}” in earlier rows`
    case 'remembered':
      return reason.match === 'word' ? `Your word “${reason.text}”` : 'Your choice for this payee'
    case 'refund':
      return `Refund: ${reason.rows} ${reason.rows === 1 ? 'purchase' : 'purchases'} there`
  }
}
