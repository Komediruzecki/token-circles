/**
 * What the app tells the drawn ground (components/Ground), which comes in a chunk of its own once
 * the first screen is painted. Until it is there, and where it cannot be drawn, everything here does
 * nothing, and the stylesheet's picture of the same place stands (styles/ground.css).
 */
import { holdPrefetchReload } from './bootRecovery'
import type { ThemeId } from './themes'

/** The line the ground's picture is composed on: the Dashboard's month (MonthLine.tsx). */
export interface StageLine {
  line: HTMLElement
  /** The block the line is in. The picture keeps to the height between its top and the line. */
  box: HTMLElement
  /** Where today is along the line, 0 to 1. */
  today: () => number
}

export interface DrawnGround {
  /** Draws a theme's picture behind the one on screen, and resolves once it is there. */
  prepare: (theme: ThemeId) => Promise<void>
  /** Puts the picture made ready in front. */
  swap: () => void
  /** The stage line came, went or may have moved. */
  look: () => void
  /**
   * The dialog on top, or null once none is open: the light narrows toward it. `opening` is false for
   * one that is on top again because the one over it shut.
   */
  dialog: (dialog: HTMLElement | null, opening: boolean) => void
}

/** A theme change waits this long for its ground, and goes ahead without it after that. */
const PREPARE_MS = 160

let drawn: DrawnGround | null = null
let stage: StageLine | null = null
let holds = 0

/** For the ground itself: it takes what the app says from here on, until the answer is called. */
export function groundIsDrawn(ground: DrawnGround): () => void {
  drawn = ground
  return () => {
    if (drawn === ground) drawn = null
  }
}

export const stageLine = (): StageLine | null => stage

/** Whether a page change or a theme change holds a picture of the page: nothing moves meanwhile. */
export const groundHeld = (): boolean => holds > 0

/**
 * Loads the ground and draws it. Without its code (offline, a deploy in between) the still picture
 * stands, with its light on. Answers what takes the ground away again.
 */
export function loadGround(): () => void {
  let wanted = true
  let remove: (() => void) | undefined
  const code = import('../components/Ground/drawGround')
  // Nobody waits for it, so its failure never reloads the page.
  holdPrefetchReload(code)
  code.then(
    ({ drawGround }) => {
      if (wanted) remove = drawGround()
    },
    () => {
      document.documentElement.setAttribute('data-lit', '')
    }
  )
  return () => {
    wanted = false
    remove?.()
  }
}

/** Composes the ground on this line until the answer is called. */
export function composeOn(line: StageLine): () => void {
  stage = line
  drawn?.look()
  return () => {
    if (stage !== line) return
    stage = null
    drawn?.look()
  }
}

/** Keeps the ground as it is while a view transition runs. Call the answer when it has ended. */
export function holdGround(): () => void {
  holds += 1
  let held = true
  return () => {
    if (!held) return
    held = false
    holds -= 1
    if (holds === 0) drawn?.look()
  }
}

/** Has a theme's ground drawn behind the one on screen, for `swapGround` to put in front. */
export async function prepareGround(theme: ThemeId): Promise<void> {
  if (!drawn) return
  await Promise.race([
    drawn.prepare(theme),
    new Promise<void>((resolve) => setTimeout(resolve, PREPARE_MS)),
  ])
}

export function swapGround(): void {
  drawn?.swap()
}

export function lightDialog(dialog: HTMLElement | null, opening: boolean): void {
  drawn?.dialog(dialog, opening)
}
