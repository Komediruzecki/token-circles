/**
 * The state of a category review: the payees whose rows came without a category, what the app
 * offers for each, and what the person picks. The list (CategoryReview.tsx) and Go through
 * (CategoryDeck.tsx) both draw this one state, so a pick made in either shows in the other.
 *
 * It holds no idea of where the rows are: an import's preview gives it the dry run's answer and
 * sends the picks with the import (features/import/importFlow.ts).
 */
import { createMemo, createSignal } from 'solid-js'
import { teachesCategory, wordThatFiles } from '../../../../shared/filing/remembered'
import {
  changedFrom,
  directionOf,
  earlierElsewhere,
  listedWords,
  offeredWord,
  payeeEntries,
  wordCounts,
  wordKey,
} from '../../../../shared/filing/teach'
import { REVIEW } from './categoryReview.messages'
import type { Accessor } from 'solid-js'
import type { CategoryKey } from '../../../../shared/filing/history'
import type {
  CategoryChoice,
  CategoryOffer,
  OfferedCategory,
  RowFiling,
} from '../../../../shared/filing/planFiling'
import type { TeachFacts, TeachRequest, WrittenPayee } from '../../../../shared/filing/teach'

/** A category the person can pick: one the profile has, or one the import would make. */
export interface PickableCategory {
  id: number | null
  name: string
  type: string | null
  icon?: string | null
}

/** One payee's rows, picked for together. */
export interface ReviewPayee {
  /** Names it for as long as the preview shows it; what a pick is kept under. */
  key: string
  payee: string
  type: RowFiling['type']
  rows: RowFiling[]
  /** The sheet's own catch-all word ("Other"), where every row has it. */
  given: string | null
  /** What the app files the rows under by itself; null for a payee left open. */
  filed: CategoryOffer | null
  offers: CategoryOffer[]
  /** One press may file it, with others, under its first offer. */
  ready: boolean
}

const MAX_OFFERS = 3

/** One name for a category wherever it comes from: an offer, a pick or the profile's list. */
export const keyOfCategory = (category: OfferedCategory | PickableCategory): string =>
  'id' in category && category.id !== null
    ? `#${category.id}`
    : `=${category.name.trim().toLowerCase()}`

/** The name of a pick, as its category is named now. */
export function pickName(pick: CategoryChoice, categories: readonly PickableCategory[]): string {
  if ('none' in pick) return REVIEW.noCategory
  if ('name' in pick) return pick.name
  return categories.find((category) => category.id === pick.id)?.name ?? ''
}

/** The amounts of its rows by currency, the first row's first. */
export function totalsOf(payee: ReviewPayee): { currency: string; amount: number }[] {
  const totals = new Map<string, number>()
  for (const { currency, amount } of payee.rows) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount)
  }
  return [...totals].map(([currency, amount]) => ({ currency, amount }))
}

const spent = (payee: ReviewPayee): number =>
  payee.rows.reduce((sum, { amount }) => sum + Math.abs(amount), 0)

/** The rows by payee: the open ones, the likeliest to be done in one tap first, and the filed. */
export function payeesOf(rows: Iterable<RowFiling>): { open: ReviewPayee[]; filed: ReviewPayee[] } {
  const payees = new Map<string, ReviewPayee>()
  for (const row of rows) {
    // One payee's rows can be told apart by their amount alone, so those the app files are kept
    // from those it leaves open.
    const key = row.filed ? `${row.payeeKey}|${keyOfCategory(row.filed.category)}` : row.payeeKey
    const payee = payees.get(key)
    if (!payee) {
      payees.set(key, { ...row, key, rows: [row], offers: [...row.offers] })
      continue
    }
    payee.rows.push(row)
    if (payee.given !== row.given) payee.given = null
    const first = payee.offers[0]
    const same =
      first &&
      row.offers[0] &&
      keyOfCategory(first.category) === keyOfCategory(row.offers[0].category)
    if (!row.ready || !same) payee.ready = false
    for (const offer of row.offers) {
      if (payee.offers.length >= MAX_OFFERS) break
      const offered = keyOfCategory(offer.category)
      if (!payee.offers.some(({ category }) => keyOfCategory(category) === offered)) {
        payee.offers.push(offer)
      }
    }
  }
  const all = [...payees.values()]
  return {
    open: all
      .filter((payee) => payee.filed === null)
      .sort(
        (a, b) =>
          Number(b.ready) - Number(a.ready) ||
          Number(b.offers.length > 0) - Number(a.offers.length > 0) ||
          spent(b) - spent(a)
      ),
    // A keyword is the likelier to be wrong: a guess about everyone's shops.
    filed: all
      .filter((payee) => payee.filed !== null)
      .sort(
        (a, b) =>
          Number(b.filed!.reason.by === 'keyword') - Number(a.filed!.reason.by === 'keyword') ||
          b.rows.length - a.rows.length
      ),
  }
}

export type CategoryReviewState = ReturnType<typeof createCategoryReview>

/** A word the person taught on a payee: it goes where that payee's rows go, and leaves with them. */
export interface TaughtWord {
  word: string
  /** The payee it was taught on: its rows' key, and its key in the review. */
  payeeKey: string
  source: string
  /** Move the stored rows under the catch-all that hold it. */
  move: boolean
}

/** What a payee's next rows do: go to its category, wait for the person, or go by a word. */
export type NextTimeChoice = { kind: 'always' } | { kind: 'ask' } | { kind: 'word'; word: string }

/** A pick's category as the engine names it: `#12`, `=name`; null for none. */
const keyOfChoice = (choice: CategoryChoice): CategoryKey | null =>
  'none' in choice
    ? null
    : 'id' in choice
      ? `#${choice.id}`
      : `=${choice.name.trim().toLowerCase()}`

/**
 * How many payees one press files at most. Each with its category, they and the button under them
 * fit a small phone's screen: the button never files a row that is out of sight.
 */
export const PER_PRESS = 5

export function createCategoryReview(
  rows: Accessor<Iterable<RowFiling>>,
  /** What the dry run says about the words its payees can be taught by (shared/filing/teach.ts). */
  facts: Accessor<TeachFacts | undefined> = () => undefined
) {
  const [picks, setPicks] = createSignal<ReadonlyMap<string, CategoryChoice>>(new Map())
  const [taught, setTaught] = createSignal<ReadonlyMap<string, TaughtWord>>(new Map())
  /** Always and Ask me, by the payee's rows' key: one choice per payee, with its words. */
  const [always, setAlways] = createSignal<ReadonlySet<string>>(new Set())
  const [asks, setAsks] = createSignal<ReadonlySet<string>>(new Set())
  /** Payees a taught word filed that the person put back: the word leaves them alone. */
  const [unworded, setUnworded] = createSignal<ReadonlySet<string>>(new Set())
  /** A word taught again on another payee, by the payee it was first taught on. */
  const [replaced, setReplaced] = createSignal<ReadonlyMap<string, string>>(new Map())
  const [declined, setDeclined] = createSignal<ReadonlySet<string>>(new Set())
  const [presses, setPresses] = createSignal<readonly (readonly string[])[]>([])
  /**
   * Every row that has stood open in this review, by what it says: its place changes when another
   * file joins the import, and rows that say the same are filed the same.
   */
  const stoodOpen = new Set<string>()
  const said = ({ payeeKey, date, amount, description }: RowFiling) =>
    [payeeKey, date, amount, description].join('|')
  /**
   * The payees of the last answer. The preview is read again a moment after it shows and with every
   * tick, and the lists are keyed by these objects: one that reads the same keeps its own, so its
   * card stays where it is, with the finger and the focus on it.
   */
  let last = new Map<string, { payee: ReviewPayee; reads: string }>()
  const payees = createMemo(() => {
    const read = payeesOf(rows())
    const next: typeof last = new Map()
    const kept = (payee: ReviewPayee): ReviewPayee => {
      const reads = JSON.stringify(payee)
      const was = last.get(payee.key)
      const now = was?.reads === reads ? was : { payee, reads }
      next.set(payee.key, now)
      return now.payee
    }
    const now = { open: read.open.map(kept), filed: read.filed.map(kept) }
    last = next
    for (const payee of now.open) for (const row of payee.rows) stoodOpen.add(said(row))
    return now
  })
  const open = () => payees().open

  /**
   * The pick made for these rows while they were open, when the app files them now, after a rule
   * changed say: what the person said stands. Never for rows the app filed all along: one payee's
   * can be filed in part, by their amount, and the pick was for the rest.
   */
  const carried = (payee: ReviewPayee): CategoryChoice | undefined =>
    payee.filed && !declined().has(payee.key) && payee.rows.every((row) => stoodOpen.has(said(row)))
      ? picks().get(payee.rows[0]!.payeeKey)
      : undefined
  /** What the person picked for a payee themselves. */
  const ownPick = (payee: ReviewPayee): CategoryChoice | null =>
    picks().get(payee.key) ?? carried(payee) ?? null
  const payeeAt = (key: string): ReviewPayee | undefined =>
    payees().open.find((payee) => payee.key === key) ??
    payees().filed.find((payee) => payee.key === key)
  /** The category a payee's rows go under now: its pick, or what the app files them under. */
  const categoryOf = (payee: ReviewPayee): CategoryKey | null => {
    const pick = ownPick(payee)
    if (pick) return keyOfChoice(pick)
    return payee.filed ? keyOfCategory(payee.filed.category) : null
  }
  const keyOfPayee = (payee: ReviewPayee): string => payee.rows[0]!.payeeKey
  /** The category its rows are written under, as the plan reads it: null for none or Other. */
  const writtenAs = (payee: ReviewPayee): CategoryKey | null => {
    const key = categoryOf(payee)
    if (key === null || facts()?.silent.includes(key)) return null
    return key.startsWith('=') && !teachesCategory(key.slice(1)) ? null : key
  }
  /**
   * The same by payee key: `several` for a payee whose rows are apart, as those the app files by
   * their amount are from the ones it leaves open.
   */
  const written = createMemo(() => {
    const byKey = new Map<string, WrittenPayee['category']>()
    for (const payee of [...payees().open, ...payees().filed]) {
      const key = keyOfPayee(payee)
      const category = writtenAs(payee)
      byKey.set(key, byKey.has(key) && byKey.get(key) !== category ? 'several' : category)
    }
    return byKey
  })
  /**
   * Whether the payee has the one category a word or Always goes to. Without it the import stores
   * neither (shared/filing/teach.ts `planTeaching`), so the review offers and shows neither.
   */
  const teaches = (payeeKey: string): boolean => {
    const category = written().get(payeeKey) ?? null
    return category !== null && category !== 'several'
  }
  /** Where a taught word files: where the payee it was taught on goes now. */
  const choiceOfWord = (taughtWord: TaughtWord): CategoryChoice | null => {
    const source = payeeAt(taughtWord.source)
    if (!source || !teaches(taughtWord.payeeKey)) return null
    const pick = ownPick(source)
    if (pick) return 'none' in pick ? null : 'id' in pick ? { id: pick.id } : { name: pick.name }
    return source.filed ? choiceOf(source.filed.category) : null
  }
  const factsOf = (payee: ReviewPayee) => facts()?.payees[keyOfPayee(payee)]
  /**
   * The open payees nobody picked that a word taught on another one files, by their key: those whose
   * every row holds it, as the engine reads a row, and never one remembered itself. Two words that
   * name different categories file neither (`wordThatFiles`).
   */
  const byWord = createMemo(() => {
    const filed = new Map<string, { word: string; choice: CategoryChoice }>()
    const all = [...taught().values()]
    if (all.length === 0) return filed
    for (const payee of open()) {
      if (ownPick(payee) || unworded().has(payee.key)) continue
      const known = factsOf(payee)
      if (!known || known.own !== null || known.holds.length === 0) continue
      const held = all.flatMap((one) => {
        if (directionOf(one.payeeKey) !== payee.type || !known.holds.includes(one.word)) return []
        const choice = choiceOfWord(one)
        return choice ? [{ pattern: one.word, category: keyOfChoice(choice), choice }] : []
      })
      const word = wordThatFiles(held)
      if (word) filed.set(payee.key, { word: word.pattern, choice: word.choice })
    }
    return filed
  })
  /** The person's pick for a payee, or the one a word they taught gives it. */
  const pickOf = (payee: ReviewPayee): CategoryChoice | null =>
    ownPick(payee) ?? byWord().get(payee.key)?.choice ?? null
  const taughtOn = (payee: ReviewPayee): TaughtWord | null =>
    teaches(keyOfPayee(payee))
      ? ([...taught().values()].find((one) => one.source === payee.key) ?? null)
      : null
  const forget = (payee: ReviewPayee) => {
    const next = new Map(taught())
    for (const [key, one] of next) if (one.source === payee.key) next.delete(key)
    if (next.size !== taught().size) setTaught(next)
  }
  const without = (set: ReadonlySet<string>, key: string): ReadonlySet<string> => {
    if (!set.has(key)) return set
    const next = new Set(set)
    next.delete(key)
    return next
  }
  /** Clears what goes to the payee's category: Always and its word. */
  const clearAlways = (payee: ReviewPayee) => {
    forget(payee)
    setAlways(without(always(), keyOfPayee(payee)))
  }
  /** Clears the payee's Next time: Always, its word and Ask me. */
  const clearChoice = (payee: ReviewPayee) => {
    clearAlways(payee)
    setAsks(without(asks(), keyOfPayee(payee)))
  }

  const left = createMemo(() => open().filter((payee) => pickOf(payee) === null))

  /** The payees one press could file, picked or not. One alone needs no button of its own. */
  const ready = createMemo(() => {
    const all = open().filter((payee) => payee.ready && payee.offers.length > 0)
    return all.length > 1 ? all : []
  })
  const others = createMemo(() => {
    const apart = new Set(ready())
    return open().filter((payee) => !apart.has(payee))
  })
  /** Whether the button may still file it: not picked, and not taken back by the person. */
  const waits = (payee: ReviewPayee) => pickOf(payee) === null && !declined().has(payee.key)
  /**
   * The payees the button files: the first group with one left. Groups are fixed, so filing one of
   * its payees by hand never brings an unseen one under the finger.
   */
  const group = createMemo(() => {
    const all = ready()
    const first = all.findIndex(waits)
    if (first < 0) return []
    const start = first - (first % PER_PRESS)
    return all.slice(start, start + PER_PRESS).filter(waits)
  })
  /** The groups up to the last one the person got to. */
  const shown = createMemo(() => {
    const all = ready()
    const next = group()[0]
    const reached = Math.max(
      next ? all.indexOf(next) : 0,
      all.findLastIndex((payee) => !waits(payee))
    )
    return all.slice(0, reached - (reached % PER_PRESS) + PER_PRESS)
  })

  const change = (edit: (next: Map<string, CategoryChoice>) => void) => {
    const next = new Map(picks())
    edit(next)
    setPicks(next)
  }

  /**
   * The picks by row index, as an import sends them. A payee a taught word filed goes as one the
   * app filed with others on the person's word: `accepted`, so it never stands for the payee alone.
   */
  const byRow = createMemo((): ReadonlyMap<number, CategoryChoice> => {
    const choices = new Map<number, CategoryChoice>()
    const worded = byWord()
    if (picks().size === 0 && worded.size === 0) return choices
    for (const payee of [...payees().open, ...payees().filed]) {
      const own = ownPick(payee)
      const word = own ? undefined : worded.get(payee.key)
      const pick = own ?? (word ? { ...word.choice, accepted: true } : null)
      if (pick) for (const { index } of payee.rows) choices.set(index, pick)
    }
    return choices
  })

  /** The payees the person took back from a taught word and left open, or put under Other. */
  const takenBack = (): ReadonlySet<string> =>
    new Set(
      open()
        .filter((payee) => unworded().has(payee.key))
        .map(keyOfPayee)
        .filter((payeeKey) => written().get(payeeKey) === null)
    )
  /**
   * What the import will store for each payee, as the plan works it out (shared/filing/teach.ts
   * `payeeEntries`): Always, Ask me and the taught words' exceptions.
   */
  const entries = createMemo(() => {
    const words = [...taught().values()].flatMap((one) => {
      const choice = choiceOfWord(one)
      const category = choice ? keyOfChoice(choice) : null
      return category ? [{ word: one.word, direction: directionOf(one.payeeKey), category }] : []
    })
    if (words.length + always().size + asks().size === 0) return new Map()
    return payeeEntries({
      payees: [...written()].map(([payeeKey, category]) => {
        const known = facts()?.payees[payeeKey]
        return { payeeKey, holds: known?.holds ?? [], category, own: (known?.own ?? null) !== null }
      }),
      words,
      always: always(),
      asks: asks(),
      takenBack: takenBack(),
    })
  })

  /** What the import is sent beside the picks: the words with Move, Always, Ask me. */
  const teachRequest = createMemo((): TeachRequest | null => {
    const words = [...taught().values()]
      .filter((one) => choiceOfWord(one) !== null)
      .map(({ word, payeeKey, move }) => ({ word, payeeKey, move }))
    const pressed = [...always()].filter(teaches)
    const asked = [...asks()]
    if (words.length + pressed.length + asked.length === 0) return null
    return {
      words,
      always: pressed,
      asks: asked,
      takenBack: words.length > 0 ? [...takenBack()] : [],
    }
  })

  /** The payee's Next time as chosen here: at most one of Always, Ask me and a word. */
  const choiceAt = (payee: ReviewPayee): NextTimeChoice | null => {
    const payeeKey = keyOfPayee(payee)
    if (always().has(payeeKey) && teaches(payeeKey)) return { kind: 'always' }
    if (asks().has(payeeKey)) return { kind: 'ask' }
    const one = taughtOn(payee)
    return one ? { kind: 'word', word: one.word } : null
  }

  return {
    open,
    filed: () => payees().filed,
    /** The open payees with no pick yet. */
    left,
    /** The payees the button is for, as far as the list shows them, and the ones after them. */
    shown,
    hidden: () => ready().length - shown().length,
    /** The payees the button files now. */
    group,
    /** Every other open payee. */
    others,
    pickOf,
    /** The word that filed a payee nobody picked, or null. */
    filedByWord: (payee: ReviewPayee): string | null => byWord().get(payee.key)?.word ?? null,
    /** The category its rows go under now, as the engine names it. */
    categoryOf,
    /** "Every “konoba”" on a payee the person filed: the word the earlier rows back, or null. */
    offerOf: (payee: ReviewPayee): string | null => {
      if (ownPick(payee) === null || choiceAt(payee)) return null
      const payeeKey = keyOfPayee(payee)
      // Never two chips: a payee that changed category offers Always instead.
      if (!teaches(payeeKey) || changedFrom(facts(), payeeKey, categoryOf(payee))) return null
      const word = offeredWord(facts(), payeeKey, categoryOf(payee))
      const held = word === null ? undefined : taught().get(wordKey(payee.type, word))
      return held && choiceOfWord(held) ? null : word
    },
    /**
     * "Always Health" on a payee the person filed whose earlier rows are all under one other
     * category: that category, and how many rows.
     */
    alwaysOf: (payee: ReviewPayee): { category: CategoryKey; rows: number } | null =>
      ownPick(payee) === null || choiceAt(payee) || !teaches(keyOfPayee(payee))
        ? null
        : changedFrom(facts(), keyOfPayee(payee), categoryOf(payee)),
    /** Where the payee's earlier rows are, when all under one other category; else null. */
    changedFrom: (payee: ReviewPayee) => changedFrom(facts(), keyOfPayee(payee), categoryOf(payee)),
    /** Its earlier rows, by category. */
    earlierOf: (payee: ReviewPayee): Record<CategoryKey, number> => factsOf(payee)?.under ?? {},
    /**
     * Always is offered: some earlier row is under another category than now, or the payee is Ask me
     * and this is the way out of it.
     */
    offersAlways: (payee: ReviewPayee): boolean =>
      teaches(keyOfPayee(payee)) &&
      (factsOf(payee)?.own === 'ask' ||
        earlierElsewhere(facts(), keyOfPayee(payee), categoryOf(payee))),
    /**
     * Ask me is offered: some earlier row is under another category than now, or the app would file
     * the payee again that the person left without one.
     */
    offersAsk: (payee: ReviewPayee): boolean => {
      if (ownPick(payee) === null && payee.filed === null) return false
      const category = writtenAs(payee)
      return (
        (category === null && payee.filed !== null) ||
        earlierElsewhere(facts(), keyOfPayee(payee), category)
      )
    },
    choiceAt,
    /** The payee's Next time as the panel shows it: chosen here, or else what is remembered. */
    nextOf: (payee: ReviewPayee): NextTimeChoice | null => {
      const own = factsOf(payee)?.own ?? null
      return (
        choiceAt(payee) ??
        (own === 'ask' || (own === 'file' && payee.filed !== null && ownPick(payee) === null)
          ? { kind: own === 'ask' ? 'ask' : 'always' }
          : null)
      )
    },
    taughtOn,
    /** A word first taught on this payee and since on another one: that one's, and where it goes. */
    replacedOn: (payee: ReviewPayee): { word: string; by: ReviewPayee } | null => {
      const word = replaced().get(payee.key)
      const now = word ? taught().get(wordKey(payee.type, word)) : undefined
      const by = now && now.source !== payee.key ? payeeAt(now.source) : undefined
      return word && by ? { word, by } : null
    },
    /** The words the panel lists for the payee's category now, and its taught word. */
    wordsOf: (payee: ReviewPayee): string[] => {
      if (!teaches(keyOfPayee(payee))) return []
      const listed = listedWords(facts(), keyOfPayee(payee), categoryOf(payee))
      const one = taughtOn(payee)
      return one && !listed.includes(one.word) ? [...listed, one.word] : listed
    },
    /** A word's earlier rows under the payee's category now, elsewhere, and under the catch-all. */
    countsOf: (payee: ReviewPayee, word: string) => {
      const evidence = facts()?.words[wordKey(payee.type, word)]
      return { ...wordCounts(evidence, categoryOf(payee)), catchAll: evidence?.catchAll ?? [] }
    },
    /**
     * The rows "Move" takes for the word taught on a payee: those under the catch-all that hold it,
     * less those of a payee this import stores an entry for, as the plan leaves them.
     */
    moveOf: (payee: ReviewPayee): { rows: number; from: { name: string }[] } => {
      const one = taughtOn(payee)
      const held = one ? (facts()?.words[wordKey(payee.type, one.word)]?.catchAll ?? []) : []
      const kept = entries()
      const from = held.flatMap((under) => {
        let rows = under.rows
        for (const [payeeKey, count] of Object.entries(under.payees)) {
          if (kept.has(payeeKey)) rows -= count
        }
        return rows > 0 ? [{ name: under.name, rows }] : []
      })
      return { rows: from.reduce((sum, under) => sum + under.rows, 0), from }
    },
    /** What the import stores for each payee, by its rows' key. */
    entries,
    /** The open payees a word files: the one it was taught on, and the others it holds. */
    filedWith: (word: string): number =>
      [...byWord().values()].filter((one) => one.word === word).length,
    /**
     * Teaches a word on a payee: one word per payee, and the later payee wins one word. Its other
     * open payees are filed at once.
     */
    teach: (payee: ReviewPayee, word: string) => {
      const key = wordKey(payee.type, word)
      clearChoice(payee)
      const next = new Map(taught())
      const before = next.get(key)
      if (before && before.source !== payee.key) {
        setReplaced(new Map(replaced()).set(before.source, word))
      }
      next.set(key, { word, payeeKey: keyOfPayee(payee), source: payee.key, move: false })
      setTaught(next)
    },
    /** Takes back the word taught on a payee: the payees it filed are open again. */
    untaught: (payee: ReviewPayee) => {
      forget(payee)
    },
    setMove: (payee: ReviewPayee, move: boolean) => {
      const one = taughtOn(payee)
      if (!one) return
      setTaught(new Map(taught()).set(wordKey(payee.type, one.word), { ...one, move }))
    },
    /** Always: the payee goes to the category it has now, next time. */
    setAlways: (payee: ReviewPayee, on: boolean) => {
      clearChoice(payee)
      if (on) setAlways(new Set([...always(), keyOfPayee(payee)]))
    },
    /** Ask me next time: the payee's rows stay open. */
    setAsk: (payee: ReviewPayee, on: boolean) => {
      clearChoice(payee)
      if (on) setAsks(new Set([...asks(), keyOfPayee(payee)]))
    },
    teachRequest,
    pick: (payee: ReviewPayee, choice: CategoryChoice) => {
      change((next) => next.set(payee.key, choice))
      // Under none or Other there is no category to go to. Ask me still says something.
      if (writtenAs(payee) === null) clearAlways(payee)
    },
    /** Back to open, or to what the app files it under. The button leaves it alone from here. */
    unpick: (payee: ReviewPayee) => {
      const word = byWord().get(payee.key)
      if (!ownPick(payee) && word) {
        setUnworded(new Set([...unworded(), payee.key]))
        return
      }
      clearChoice(payee)
      const { payeeKey } = payee.rows[0]!
      change((next) => {
        next.delete(payee.key)
        // One carried over goes with it, unless it is still the pick for the payee's open rows.
        if (carried(payee) && !open().some(({ key }) => key === payeeKey)) next.delete(payeeKey)
      })
      setDeclined(new Set([...declined(), payee.key]))
    },
    /** Files the group, each under its first offer. */
    pickGroup: () => {
      const taken = group()
      if (taken.length === 0) return
      change((next) => {
        for (const { key, offers } of taken) {
          next.set(key, { ...choiceOf(offers[0]!.category), accepted: true })
        }
      })
      setPresses([...presses(), taken.map(({ key }) => key)])
    },
    /**
     * The press whose last payee this is, to be taken back whole: how many of its payees are still
     * filed by it. One picked again since is the person's own pick, and stays.
     */
    pressAt: (payee: ReviewPayee): { count: number; undo: () => void } | null => {
      const press = presses().find((keys) => keys[keys.length - 1] === payee.key)
      const filed = press?.filter((key) => picks().get(key)?.accepted) ?? []
      if (!press || filed.length === 0) return null
      return {
        count: filed.length,
        undo: () => {
          for (const key of filed) {
            const one = payeeAt(key)
            if (one) clearChoice(one)
          }
          change((next) => {
            for (const key of filed) next.delete(key)
          })
          setPresses(presses().filter((one) => one !== press))
        },
      }
    },
    byRow,
    reset: () => {
      stoodOpen.clear()
      setPicks(new Map())
      setTaught(new Map())
      setAlways(new Set<string>())
      setAsks(new Set<string>())
      setUnworded(new Set<string>())
      setReplaced(new Map())
      setDeclined(new Set<string>())
      setPresses([])
    },
  }
}

export const choiceOf = (category: OfferedCategory | PickableCategory): CategoryChoice =>
  'id' in category && category.id !== null ? { id: category.id } : { name: category.name }
