/**
 * Is the page something is drawn in on screen? A page that was visited stays mounted and is hidden (App.tsx),
 * and a window open in it is hidden with it, to be there again as one comes back. The scroll, the numbers of
 * the keyboard and the light on the ground it lets go of meanwhile (useSheetViewport, dialogFocus). Outside the
 * pages it is always yes.
 */
import { createContext, useContext } from 'solid-js'
import type { Accessor } from 'solid-js'

export const PageShown = createContext<Accessor<boolean>>(() => true)

export const usePageShown = (): Accessor<boolean> => useContext(PageShown)
