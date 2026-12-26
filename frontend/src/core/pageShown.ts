/**
 * Is the page something is drawn in on screen? A page that was visited stays mounted and is hidden (App.tsx),
 * and a window open in it is hidden with it, to be there again as one comes back. What such a window holds of
 * the whole app, the scroll above all, it lets go of meanwhile (useSheetViewport). Outside the pages it is
 * always yes.
 */
import { createContext, useContext } from 'solid-js'
import type { Accessor } from 'solid-js'

export const PageShown = createContext<Accessor<boolean>>(() => true)

export const usePageShown = (): Accessor<boolean> => useContext(PageShown)
