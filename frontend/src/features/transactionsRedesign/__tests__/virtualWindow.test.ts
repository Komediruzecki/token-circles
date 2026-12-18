import { batch, createEffect, createMemo, createRoot, createSignal, on } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { createVirtualWindow } from '../virtualWindow'

interface Item {
  key: string
  estimate: number
}

const list = (count: number): Item[] =>
  Array.from({ length: count }, (_, i) => ({ key: `r:${String(i)}`, estimate: 50 }))

describe('createVirtualWindow', () => {
  it('gives a range that fits the list when heights and the list change in one update', () => {
    // On the page, one update can measure new heights (an effect), read the window (another
    // effect) and then let far pages go, which shortens the list. Solid 1.x refreshes a memo that
    // it reaches through another memo at most once per update, so a range memo read as it is
    // still covered the list before it shrank: 32 items where 10 remained. The phone's pinned day
    // header read past the end of the list and took the page down.
    const seen: Array<{ end: number; count: number }> = []
    const { run, dispose } = createRoot((dispose) => {
      const [count, setCount] = createSignal(100)
      // The list is a memo over a signal, as the page builds its items from the pager's version.
      const items = createMemo(() => list(count()))
      const [layout, setLayout] = createSignal('desktop')
      const [step, setStep] = createSignal(0)
      const virtual = createVirtualWindow<Item>({
        items,
        list: () => undefined,
        active: () => true,
        layout,
      })
      // Reads the list and then the range, as the pinned day header does.
      createMemo(() => {
        const length = items().length
        seen.push({ end: virtual.range().end, count: length })
      })
      createEffect(
        on(
          step,
          () => {
            // Something reads the window after the heights changed, then pages are let go.
            virtual.offsets()
            virtual.range()
            setCount(10)
          },
          { defer: true }
        )
      )
      return {
        // A change of layout starts the heights over from an effect, as a measurement does.
        run: () => {
          batch(() => {
            setLayout('mobile')
            setStep(1)
          })
        },
        dispose,
      }
    })
    seen.length = 0
    run()
    dispose()

    expect(seen.length).toBeGreaterThan(0)
    for (const reading of seen) expect(reading.end).toBeLessThanOrEqual(reading.count)
    expect(seen.at(-1)).toEqual({ end: 10, count: 10 })
  })
})
