/**
 * A page with a palette of its own (styles/themes/patina.css).
 *
 * The page's root wears it: `data-palette={palette}`, with `usePagePalette` giving the value. While
 * that page is on screen, what lies around it wears it too: the document and the status bar take
 * its ground, and the phone's top strip and a dialog the app opens over it read `pagePalette()`.
 * The rail keeps its own colours.
 *
 * What a page draws at the end of the document (a Portal) has left its root, so it has to carry the
 * palette along: a sheet or a dialog wears `pagePalette()`, a tip or a menu wears the palette its
 * button sits in, `paletteOf(button)`.
 */
import { createEffect, createSignal, onCleanup } from 'solid-js'
import { useAppState } from './appStore'
import { syncStatusBarColor } from './theme'

export type Palette = 'patina'

const [shown, setShown] = createSignal<Palette | undefined>(undefined)

/** The palette the page on screen wears, for what is drawn around or over it. */
export const pagePalette = shown

/**
 * The pages on screen that wear one: every visited page stays mounted, and going from one such
 * page to another, the second can say it is here before the first says it has left.
 */
const wearing = new Set<symbol>()

/**
 * The status bar's colour is read off the document, which has its styles worked out there and
 * then. After the frame that shows the page they are worked out anyway, so it is read then.
 */
let syncing = 0

function syncAfterFrame(): void {
  cancelAnimationFrame(syncing)
  syncing = requestAnimationFrame(() => {
    setTimeout(syncStatusBarColor, 0)
  })
}

function show(): void {
  const palette = wearing.size > 0 ? 'patina' : undefined
  const root = document.documentElement
  if (palette) root.dataset.pagePalette = palette
  else delete root.dataset.pagePalette
  setShown(palette)
  syncAfterFrame()
}

/** Call in a page's component; the value goes on its root as `data-palette`. */
export function usePagePalette(page: string): Palette {
  const state = useAppState()
  const id = Symbol(page)
  createEffect(() => {
    if (state.page !== page) return
    wearing.add(id)
    show()
    onCleanup(() => {
      wearing.delete(id)
      show()
    })
  })
  return 'patina'
}

/** The palette `element` is drawn in, for what it opens at the end of the document. */
export function paletteOf(element: Element | null | undefined): Palette | undefined {
  return element?.closest('[data-palette="patina"]') ? 'patina' : undefined
}
