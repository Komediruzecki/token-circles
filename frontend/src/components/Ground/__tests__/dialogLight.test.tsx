/**
 * What a dialog does to the light, and how it comes (dialogLight.ts): one opened with a tap grows from
 * the tap, and one that is on top again because the dialog over it shut was there all along.
 */
import { createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groundIsDrawn } from '../../../core/ground'
import { PageShown } from '../../../core/pageShown'
import { dialogFocus, dialogFocusWhile } from '../../../utils/dialogFocus'
import { watchDialogs } from '../dialogLight'

/** The ids of the dialogs that grew, in order. */
const grew: string[] = []
/** Where on its way the last one that grew was solid, from 0 to 1. */
let solid = NaN
const lit: boolean[] = []
let host: HTMLElement
let undo: (() => void)[] = []

const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const tap = () => {
  window.dispatchEvent(new Event('pointerdown'))
}

beforeEach(() => {
  grew.length = 0
  lit.length = 0
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, frames: Keyframe[]) {
      grew.push(this.id)
      const at = frames.findIndex(({ opacity }) => opacity === 1)
      solid = frames[at]?.offset ?? at / (frames.length - 1)
    },
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(300, 200, 400, 300)
  )
  const dialogs = watchDialogs((focus) => {
    lit.push(focus.on)
  })
  const gone = groundIsDrawn({
    prepare: () => Promise.resolve(),
    swap: () => {},
    look: () => {},
    dialog: dialogs.dialog,
  })
  host = document.createElement('div')
  document.body.append(host)
  undo = [gone, dialogs.stop]
})

afterEach(() => {
  for (const step of undo.reverse()) step()
  host.remove()
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a dialog opened with a tap', () => {
  it('grows, and the one under it stands still when it is on top again', async () => {
    const [bill, setBill] = createSignal(false)
    const [category, setCategory] = createSignal(false)
    undo.push(
      render(
        () => (
          <>
            <Show when={bill()}>
              <div id="bill" role="dialog" ref={dialogFocus} />
            </Show>
            <Show when={category()}>
              <div id="category" role="dialog" ref={dialogFocus} />
            </Show>
          </>
        ),
        host
      )
    )
    tap()
    setBill(true)
    await settled()
    tap()
    setCategory(true)
    await settled()
    expect(grew).toEqual(['bill', 'category'])
    // Cancel in the one on top.
    tap()
    setCategory(false)
    await settled()
    expect(grew).toEqual(['bill', 'category'])
    tap()
    setBill(false)
    await settled()
    expect(lit).toEqual([true, true, true, false])
  })

  it('grows each time it opens when it stays on the page', async () => {
    const [open, setOpen] = createSignal(false)
    undo.push(
      render(() => {
        let dialog: HTMLDivElement | undefined
        dialogFocusWhile(open, () => dialog)
        return <div id="menu" role="dialog" ref={dialog} />
      }, host)
    )
    for (const next of [true, false, true]) {
      tap()
      setOpen(next)
      await settled()
    }
    expect(grew).toEqual(['menu', 'menu'])
    expect(solid, 'nobody reads the page through it').toBeLessThanOrEqual(0.2)
  })

  it('is there at once from the keyboard', async () => {
    tap()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    undo.push(render(() => <div id="bill" role="dialog" ref={dialogFocus} />, host))
    await settled()
    expect(grew).toEqual([])
    expect(lit).toEqual([true])
  })
})

describe('a dialog of a page that is left', () => {
  it.each([
    ['put on the page as it opens', () => <div id="bill" role="dialog" ref={dialogFocus} />],
    [
      'that stays on the page',
      () => {
        let scan: HTMLElement | undefined
        dialogFocusWhile(
          () => true,
          () => scan
        )
        return <div id="scan" role="dialog" ref={(el) => (scan = el)} />
      },
    ],
  ])('gives the light back, and has it again with its page: one %s', async (_, Dialog) => {
    const [shown, setShown] = createSignal(true)
    undo.push(
      render(
        () => (
          <div style={{ display: shown() ? 'block' : 'none' }}>
            <PageShown.Provider value={shown}>
              <Dialog />
            </PageShown.Provider>
          </div>
        ),
        host
      )
    )
    tap()
    await settled()
    expect(lit).toEqual([true])
    setShown(false)
    expect(lit).toEqual([true, false])
    setShown(true)
    expect(lit).toEqual([true, false, true])
    // It was there all along.
    expect(grew).toHaveLength(1)
  })
})
