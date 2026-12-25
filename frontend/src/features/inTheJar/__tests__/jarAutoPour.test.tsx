import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { createJarStore } from '../createJar'
import { AUTO_POUR_DELAY_MS, JarStage, SLOW_PAINT_MS } from '../stage/JarStage'
import type { ColumnRenderer } from '../column/types'
import type { JarStageHandle } from '../stage/JarStage'

vi.mock('../../whereItWent/card/fonts', () => ({
  ensureCardFonts: vi.fn(async () => undefined),
}))

/** The WebGL renderer the stage gets, or none: jsdom has no WebGL. */
const webgl = vi.hoisted(() => ({
  renderer: null as ColumnRenderer | null,
  lose: (): void => undefined,
  restore: (): void => undefined,
}))

vi.mock('../column/webglColumn', () => ({
  createWebglColumnRenderer: (
    _theme: string,
    lose: () => void,
    _changed: () => void,
    restore: () => void
  ) => {
    if (!webgl.renderer) throw new Error('WebGL unavailable in jsdom')
    Object.assign(webgl, { lose, restore })
    return webgl.renderer
  },
}))

vi.mock('../scale/goodsImages', () => ({
  GOOD_PHOTOS: {},
  getLoadedGoodImage: () => null,
  loadGoodImage: vi.fn(async () => null),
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
    webgl.renderer = null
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

  describe('where a paint takes long', () => {
    const slow = SLOW_PAINT_MS + 50
    /** How long a paint takes with the 2D renderer, and how many there were. */
    const paint = { ms: 0, count: 0 }
    let spent = 0
    /** What the GPU still has to do. As in Chrome, only reading a pixel back waits for it. */
    let queued = 0

    beforeEach(() => {
      Object.assign(paint, { ms: 0, count: 0 })
      spent = 0
      queued = 0
      const now = window.performance.now.bind(window.performance)
      vi.spyOn(window.performance, 'now').mockImplementation(() => now() + spent)
      const getImageData = () => {
        spent += queued
        queued = 0
        return { width: 1, height: 1, data: [0, 0, 0, 0] }
      }
      const context = new Proxy({ getImageData } as Record<string | symbol, unknown>, {
        get: (target, key) =>
          target[key] ??
          (() => ({ width: 1, height: 1, data: [], addColorStop: () => undefined }) as unknown),
      })
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
        this: HTMLCanvasElement
      ) {
        if (this.dataset.testId === 'in-the-jar-canvas') {
          spent += paint.ms
          paint.count += 1
        }
        return context as unknown as RenderingContext
      } as never)
    })

    const webglDrawing = (work: () => void): ColumnRenderer => ({
      kind: 'webgl',
      draw: () => {
        work()
        return document.createElement('canvas')
      },
      setLook: () => undefined,
      dispose: () => undefined,
    })

    const showJar = (reducedMotion = false) => {
      const [playing, setPlaying] = createSignal(false)
      let handle: JarStageHandle | undefined
      const dispose = render(
        () => (
          <JarStage
            store={createJarStore()}
            view="card"
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion}
            onBind={(h) => {
              handle = h
            }}
          />
        ),
        host
      )
      onTestFinished(dispose)
      return {
        playing,
        pourAgain: () => handle?.pourAgain(),
        animationKind: async () => (await handle!.ensureAnimationReady()).kind,
      }
    }

    it('rests until Pour again is pressed', async () => {
      paint.ms = slow
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 1000)
      expect(paint.count).toBeGreaterThan(0)
      expect(jar.playing()).toBe(false)

      jar.pourAgain()
      expect(jar.playing()).toBe(true)
    })

    it('rests when only the WebGL renderer that took over is slow', async () => {
      const draw = vi.fn(() => {
        spent += slow
        return document.createElement('canvas')
      })
      webgl.renderer = { kind: 'webgl', draw, setLook: () => undefined, dispose: () => undefined }
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 1000)
      expect(draw).toHaveBeenCalled()
      expect(jar.playing()).toBe(false)
    })

    it('counts the time until the picture is there, not the time to ask for it', async () => {
      webgl.renderer = webglDrawing(() => {
        queued += slow
      })
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 1000)
      expect(jar.playing()).toBe(false)
      expect(await jar.animationKind()).toBe('flat')
    })

    it('does not take the shaders compiling in the first paint for a slow machine', async () => {
      let compiled = false
      webgl.renderer = webglDrawing(() => {
        spent += compiled ? 5 : 1000
        compiled = true
      })
      const jar = showJar(true)
      await vi.advanceTimersByTimeAsync(300)
      expect(await jar.animationKind()).toBe('webgl')
    })

    it('pours by itself when one paint was quick, whatever the ones after it took', async () => {
      paint.ms = 5
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(300)
      expect(paint.count).toBeGreaterThan(1)
      const before = paint.count
      paint.ms = slow
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 200)
      expect(paint.count).toBeGreaterThan(before)
      expect(jar.playing()).toBe(true)
    })

    it('paints once more before it decides, when there was only the first paint', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      const draw = vi.fn(() => {
        spent += slow
        return document.createElement('canvas')
      })
      webgl.renderer = { kind: 'webgl', draw, setLook: () => undefined, dispose: () => undefined }
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(1500)
      webgl.lose()
      await vi.advanceTimersByTimeAsync(100)
      draw.mockClear()
      webgl.restore()
      await vi.advanceTimersByTimeAsync(100)
      expect(draw).toHaveBeenCalledTimes(1)

      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 500)
      expect(draw).toHaveBeenCalledTimes(2)
      expect(jar.playing()).toBe(false)
    })

    it('rests too when WebGL took over in a hidden tab and has painted once since', async () => {
      let fontsLoaded = (): void => undefined
      vi.mocked(ensureCardFonts).mockReturnValueOnce(
        new Promise((resolve) => {
          fontsLoaded = resolve
        })
      )
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
      const frame = window.requestAnimationFrame.bind(window)
      const held: FrameRequestCallback[] = []
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) =>
        document.visibilityState === 'hidden' ? held.push(callback) : frame(callback)
      )
      const draw = vi.fn(() => {
        spent += slow
        return document.createElement('canvas')
      })
      webgl.renderer = { kind: 'webgl', draw, setLook: () => undefined, dispose: () => undefined }
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(20)
      webgl.lose()
      await vi.advanceTimersByTimeAsync(1500)
      draw.mockClear()

      visibility.mockReturnValue('hidden')
      webgl.restore()
      fontsLoaded()
      await vi.advanceTimersByTimeAsync(1000)
      expect(draw).not.toHaveBeenCalled()

      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      held.forEach(frame)
      await vi.advanceTimersByTimeAsync(1000)
      expect(draw).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2 * AUTO_POUR_DELAY_MS)
      expect(draw).toHaveBeenCalledTimes(2)
      expect(jar.playing()).toBe(false)
    })

    it('the first paint with a renderer, which builds its shaders, does not count', async () => {
      const took: number[] = []
      const draw = vi.fn(() => {
        took.push(took.length === 0 ? 800 : 5)
        spent += took.at(-1)!
        return document.createElement('canvas')
      })
      webgl.renderer = { kind: 'webgl', draw, setLook: () => undefined, dispose: () => undefined }
      const jar = showJar()
      await vi.advanceTimersByTimeAsync(AUTO_POUR_DELAY_MS + 1000)
      expect(took[0]).toBe(800)
      expect(jar.playing()).toBe(true)
    })
  })

  it('a pour held by reduced motion still ends by itself afterwards', async () => {
    const context = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, key) =>
        target[key] ??
        (() => ({ width: 1, height: 1, data: [], addColorStop: () => undefined }) as unknown),
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    const [playing, setPlaying] = createSignal(false)
    const [reduced, setReduced] = createSignal(false)
    let handle: JarStageHandle | undefined
    onTestFinished(
      render(
        () => (
          <JarStage
            store={createJarStore()}
            view="card"
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reduced()}
            onBind={(h) => {
              handle = h
            }}
          />
        ),
        host
      )
    )
    await vi.advanceTimersByTimeAsync(100)
    handle?.pourAgain()
    await vi.advanceTimersByTimeAsync(1000)
    setReduced(true)
    await vi.advanceTimersByTimeAsync(500)
    setReduced(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(playing()).toBe(true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(playing()).toBe(false)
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
