import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJarStore } from '../createJar'
import { AUTO_POUR_DELAY_MS, JarStage } from '../stage/JarStage'
import type * as PourData from '../column/pourData'
import type { JarStageHandle } from '../stage/JarStage'

vi.mock('../../whereItWent/card/fonts', () => ({
  ensureCardFonts: vi.fn(async () => undefined),
}))

vi.mock('../column/pourData', async () => {
  const actual = await vi.importActual<typeof PourData>('../column/pourData')
  return {
    ...actual,
    loadPileAtlas: vi.fn(async () => null),
    onPileAtlasReady: vi.fn(() => () => undefined),
    getLoadedPileAtlas: vi.fn(() => null),
  }
})

vi.mock('../column/webglColumn', () => ({
  createWebglColumnRenderer: () => {
    throw new Error('WebGL unavailable in jsdom')
  },
}))

vi.mock('../scale/scaleObjects', () => ({
  getLoadedScalePlate: () => null,
  loadScalePlate: vi.fn(async () => null),
}))

vi.mock('../scale/customCoinLoader', () => ({
  getLoadedCustomScaleCoin: () => null,
  loadCustomScaleCoin: vi.fn(async () => null),
}))

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve()
  }
}

describe('JarStage 2-second presentation auto-pour', () => {
  let host: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    host = document.createElement('div')
    document.body.appendChild(host)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })
  })

  afterEach(() => {
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('starts a one-shot presentation pour 2 seconds after readiness and does not replay on remount', async () => {
    expect(AUTO_POUR_DELAY_MS).toBe(2000)

    const [playing, setPlaying] = createSignal(false)
    let store!: ReturnType<typeof createJarStore>

    const dispose1 = render(() => {
      store = createJarStore()
      return (
        <JarStage
          store={store}
          view="card"
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={false}
          onBind={() => undefined}
        />
      )
    }, host)

    // Let the 16ms WebGL upgrade attempt and readiness promises settle
    await vi.advanceTimersByTimeAsync(20)
    await flushMicrotasks()
    expect(playing()).toBe(false)

    // Still at rest right before the 2,000 ms hold finishes
    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS - 100)
    expect(playing()).toBe(false)

    // Fires once the 2,000 ms presentation hold completes
    await vi.advanceTimersByTimeAsync(150)
    expect(playing()).toBe(true)

    dispose1()
    setPlaying(false)

    // Remounting with the same store (route switch / breakpoint crossing) must not replay
    const dispose2 = render(
      () => (
        <JarStage
          store={store}
          view="column"
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={false}
          onBind={() => undefined}
        />
      ),
      host
    )
    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 500)
    await flushMicrotasks()
    expect(playing()).toBe(false)
    dispose2()
  })

  it('never auto-pours under reduced motion or on an empty jar', async () => {
    const [playingReduced, setPlayingReduced] = createSignal(false)
    const disposeReduced = render(() => {
      const store = createJarStore()
      return (
        <JarStage
          store={store}
          view="card"
          playing={playingReduced()}
          setPlaying={setPlayingReduced}
          reducedMotion={true}
          onBind={() => undefined}
        />
      )
    }, host)

    const [playingEmpty, setPlayingEmpty] = createSignal(false)
    const disposeEmpty = render(() => {
      const store = createJarStore()
      store.applyPreset('blank')
      return (
        <JarStage
          store={store}
          view="card"
          playing={playingEmpty()}
          setPlaying={setPlayingEmpty}
          reducedMotion={false}
          onBind={() => undefined}
        />
      )
    }, host)

    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 500)
    await flushMicrotasks()
    expect(playingReduced()).toBe(false)
    expect(playingEmpty()).toBe(false)

    disposeReduced()
    disposeEmpty()
  })

  it('cancels a pending auto-pour on store edit and stops an active auto-pour on sheet open without blocking manual Pour again', async () => {
    // 1. Edit before the 2s timer fires -> cancels pending auto-pour
    const [playingEdit, setPlayingEdit] = createSignal(false)
    let editStore!: ReturnType<typeof createJarStore>
    const disposeEdit = render(() => {
      editStore = createJarStore()
      return (
        <JarStage
          store={editStore}
          view="card"
          playing={playingEdit()}
          setPlaying={setPlayingEdit}
          reducedMotion={false}
          onBind={() => undefined}
        />
      )
    }, host)

    await vi.advanceTimersByTimeAsync(500)
    await flushMicrotasks()
    editStore.setLayerAmount(5, 9000)
    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 500)
    expect(playingEdit()).toBe(false)
    disposeEdit()

    // 2. Open a sheet while auto-pour is actively playing -> stops immediately, manual pour still works
    const [playingActive, setPlayingActive] = createSignal(false)
    const [sheetOpen, setSheetOpen] = createSignal(false)
    let handle: JarStageHandle | undefined
    const disposeActive = render(() => {
      const store = createJarStore()
      return (
        <JarStage
          store={store}
          view="column"
          playing={playingActive()}
          setPlaying={setPlayingActive}
          reducedMotion={false}
          userInteracting={sheetOpen()}
          onBind={(h) => {
            handle = h
          }}
        />
      )
    }, host)

    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 100)
    await flushMicrotasks()
    expect(playingActive()).toBe(true)

    setSheetOpen(true)
    await flushMicrotasks()
    expect(playingActive()).toBe(false)

    // Manual Pour again still works after auto-pour was cancelled
    setSheetOpen(false)
    await flushMicrotasks()
    handle?.pourAgain()
    expect(playingActive()).toBe(true)

    disposeActive()
  })

  it('waits until the tab is visible before starting the 2-second countdown', async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    })

    const [playing, setPlaying] = createSignal(false)
    const dispose = render(() => {
      const store = createJarStore()
      return (
        <JarStage
          store={store}
          view="card"
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={false}
          onBind={() => undefined}
        />
      )
    }, host)

    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 1000)
    await flushMicrotasks()
    expect(playing()).toBe(false)

    // Tab becomes visible -> 2s hold begins now
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })
    document.dispatchEvent(new Event('visibilitychange'))

    await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS - 100)
    expect(playing()).toBe(false)

    await vi.advanceTimersByTimeAsync(150)
    expect(playing()).toBe(true)

    dispose()
  })
})
