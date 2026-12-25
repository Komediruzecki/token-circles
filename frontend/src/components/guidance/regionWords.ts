/**
 * The space questions and the region a profile is compared with: the questions as guidance.md
 * section 5.5 writes them, how the region was set (shared/guidance/region.ts), and the lines around
 * them that only the benchmarks need (setup's About this space, How you compare). The words are in
 * regionWords.messages.ts.
 */
import { SPACE } from './aboutSpace.messages'
import { REGION_WORDS } from './regionWords.messages'
import type { RegionAnswer } from '../../../../shared/guidance/answers'
import type { RegionChoice } from '../../../../shared/guidance/region'

/**
 * Every word of REGION_WORDS waits behind the benchmarks gate (core/guidanceGate.ts), and a build
 * with the gate closed compiles it out: vite.config.ts defines __BENCHMARKS_SHOWN__ by the gate's
 * own test. Where nothing defines it (tests), the copy is there.
 */
declare const __BENCHMARKS_SHOWN__: boolean | undefined
const HELD_BACK_COPY = typeof __BENCHMARKS_SHOWN__ === 'undefined' || __BENCHMARKS_SHOWN__

export const regionQuestion = (): string => (HELD_BACK_COPY ? REGION_WORDS.region : '')
export const regionWhy = (): string => (HELD_BACK_COPY ? REGION_WORDS.regionWhy : '')
export const householdQuestion = (): string => (HELD_BACK_COPY ? REGION_WORDS.household : '')

/** Setup's About this space, over the two questions: what they are for. */
export const spaceQuestionsLead = (): string => (HELD_BACK_COPY ? REGION_WORDS.lead : '')

/** The heading over a circle's benchmark cards on Progress. */
export const compareTitle = (): string => (HELD_BACK_COPY ? REGION_WORDS.compare : '')

/** The answers to "Where do you live?", in the question's order. */
const REGION_ANSWERS = [
  'DE',
  'HR',
  'EU27',
  'UK',
  'US',
  'elsewhere',
] as const satisfies readonly Exclude<RegionAnswer, 'skipped'>[]
export const REGION_CHOICES = !HELD_BACK_COPY
  ? []
  : REGION_ANSWERS.map((value) => ({
      value,
      get label() {
        return REGION_WORDS.lives(value)
      },
    }))

/** An answer to "Who does this space cover?" as a chip: a number, or "3 or more". */
export interface CountChoice {
  readonly value: number
  readonly label: string
  /**
   * The chip's text where a row has no room for the label (setup's About this space on a phone);
   * the label stays its accessible name.
   */
  readonly short?: string
}
const THREE_OR_MORE: CountChoice = {
  value: 3,
  get label() {
    return SPACE.threeOrMore
  },
  short: '3+',
}
export const ADULT_CHOICES: readonly CountChoice[] = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  THREE_OR_MORE,
]
export const CHILD_CHOICES: readonly CountChoice[] = [{ value: 0, label: '0' }, ...ADULT_CHOICES]

/** The choice a stored count falls under: three and more are "3 or more". */
export function countChoice(count: number | undefined): number | undefined {
  return count === undefined ? undefined : Math.min(count, 3)
}

/** The same as the case of a text: 1 to 3 for the adults, 0 to 3 for the children. */
const adultsCase = (count: number) => (count >= 3 ? '3' : count === 2 ? '2' : '1')
const childrenCase = (count: number) => (count === 0 ? '0' : adultsCase(count))

/**
 * The household answers as a status line, in the chips' words: "1 adult, no children.", "2
 * adults. Children not answered yet.", or "Not answered yet." with neither.
 */
export function householdText(adults: number | undefined, children: number | undefined): string {
  if (!HELD_BACK_COPY) return ''
  if (adults === undefined) {
    return children === undefined
      ? REGION_WORDS.neither
      : REGION_WORDS.adultsOpen(childrenCase(children))
  }
  const covered = REGION_WORDS.adults(adultsCase(adults))
  return children === undefined
    ? REGION_WORDS.childrenOpen({ adults: covered })
    : REGION_WORDS.covers({
        adults: covered,
        children: REGION_WORDS.children(childrenCase(children)),
      })
}

/** The banks whose statements say where a person lives, as their statements name them. */
const BANK_NAMES: Readonly<Record<string, string>> = {
  dkb: 'DKB',
  sparkasse: 'Sparkasse',
  erste: 'Erste',
  pbz: 'PBZ',
  ing: 'ING',
}

/** How the region was set, in one sentence. */
export function regionReasonText(choice: RegionChoice): string {
  if (!HELD_BACK_COPY) return ''
  const place = REGION_WORDS.figuresOf(choice.region)
  switch (choice.reason) {
    case 'answer':
      return REGION_WORDS.fromAnswer({ place })
    case 'elsewhere':
      return REGION_WORDS.elsewhere
    case 'bank':
      return REGION_WORDS.fromBank({
        place,
        bank: BANK_NAMES[choice.via ?? ''] ?? String(choice.via),
      })
    case 'currency':
      return REGION_WORDS.fromCurrency({ place, currency: String(choice.via) })
    case 'fallback':
      return REGION_WORDS.unknown
  }
}
