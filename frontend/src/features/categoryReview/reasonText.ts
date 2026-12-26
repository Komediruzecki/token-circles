/** Why a category is offered or a row was filed (shared/filing/decide.ts), in a few words. */
import { foldText } from '../../../../shared/filing/words'
import { formatNumber } from '../../../../shared/i18n/format'
import { REVIEW } from './categoryReview.messages'
import type { FilingReason } from '../../../../shared/filing/decide'

const share = (agreeing: number, of: number): string => {
  const n = formatNumber(of)
  return agreeing === of
    ? REVIEW.earlierRows(of, { n })
    : REVIEW.someEarlierRows(of, { some: formatNumber(agreeing), n })
}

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
      const rows = share(reason.agreeing, reason.of)
      return reason.words ? REVIEW.wordInRows({ word: spelled(reason.words, text), rows }) : rows
    }
    case 'keyword': {
      const word = reason.keyword.replace(/^\[|\]$/g, '')
      if (!word) return REVIEW.yourRules
      if (reason.own) return REVIEW.yourWord({ word })
      return reason.rows === 0
        ? REVIEW.inText({ word })
        : REVIEW.wordInRows({ word, rows: share(reason.right, reason.rows) })
    }
    case 'words':
      return REVIEW.inEarlierRows({ word: spelled(reason.word, text) })
    case 'remembered':
      return reason.match === 'word' ? REVIEW.yourWord({ word: reason.text }) : REVIEW.yourChoice
    case 'refund':
      return REVIEW.refund(reason.rows, { n: formatNumber(reason.rows) })
  }
}
