/**
 * A profile's two letters, for the disc that stands for it: the Orbit rail's household chip and
 * the owner badge on bills, subscriptions and Upcoming (components/ProfileOwnerBadge.tsx).
 *
 * Here and not in the rail: the rail loads on demand, in a chunk and a stylesheet of its own, and
 * a page that took this from RailHousehold.tsx would share that module with the rail, which moved
 * it and the rail's stylesheet into a chunk of their own (OrbitRail/__tests__/railChunkImports).
 */

/**
 * A word's letters. Where the browser segments text, a letter stays whole even when it is an emoji
 * or carries marks; elsewhere (Firefox before 125, Safari before 14.1) a letter is a code point.
 * The segmenter is made on first use: this module loads with every page, and one made at load
 * would stop the app from starting where Intl.Segmenter is missing.
 */
let graphemes: Intl.Segmenter | null | undefined

function lettersOf(word: string): string[] {
  if (graphemes === undefined) {
    const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
    graphemes =
      typeof Segmenter === 'function' ? new Segmenter(undefined, { granularity: 'grapheme' }) : null
  }
  return graphemes ? [...graphemes.segment(word)].map((g) => g.segment) : Array.from(word)
}

/**
 * Two letters for a profile: the first letters of its first two words, or the first two letters of
 * a single word ("Example Mid Income" EM, "Lena" Le), so profiles that share a first word still
 * read apart.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length > 1) return `${lettersOf(words[0])[0]}${lettersOf(words[1])[0]}`.toUpperCase()
  const [first, second = ''] = lettersOf(words[0])
  return first.toUpperCase() + second
}
