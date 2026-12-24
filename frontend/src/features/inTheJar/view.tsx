import { createEffect, createRoot, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { IN_THE_JAR } from '../../core/hashRoute'
import { recordedScreen, THEME_KEY, themeFor } from '../../core/screenTheme'
import { CardSwitch } from '../publicCards/CardSwitch'
import { ExportActions } from '../publicCards/ExportActions'
import { DisplaySwitch } from '../whereItWent/controls/DisplaySwitch'
import { ThemeSwitch } from '../whereItWent/controls/ThemeSwitch'
import { PatinaMark } from '../whereItWent/PatinaMark'
import { CARD_PALETTES } from '../whereItWent/tones'
import wiw from '../whereItWent/WhereItWent.module.css'
import { JarBuilder } from './builder/JarBuilder'
import { createJarStore } from './createJar'
import { useJarExport } from './export/useJarExport'
import { JarMobileView } from './mobile/JarMobileView'
import { JarStage } from './stage/JarStage'
import type { PublicCardShellContext } from '../publicCards/types'
import type { JarStore } from './createJar'
import type { JarStageHandle } from './stage/JarStage'

// Preserve the visitor's jar store across view switches while unmounting WebGL canvases when hidden
const shellStores = new WeakMap<PublicCardShellContext, JarStore>()

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function JarDesktopView(props: {
  store: JarStore
  shell?: PublicCardShellContext
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
}) {
  let stageHandle: JarStageHandle | undefined
  const inputRefs = new Map<string, HTMLInputElement>()

  const exporter = useJarExport({
    store: props.store,
    getRenderer: () => stageHandle!.getRenderer(),
    ensureReady: () => stageHandle!.ensureReady(),
    shape: () => 'landscape',
  })

  return (
    <>
      <header class={wiw.header}>
        <div class={wiw.headerBrand}>
          <a href="/" class={wiw.brandLink} aria-label="Open Token Circles app">
            <PatinaMark size={26} />
            <span class={wiw.brandWord}>Token Circles</span>
          </a>
          <span class={wiw.headerSep} aria-hidden="true">
            /
          </span>
          <Show when={props.shell} fallback={<h1 class={wiw.pageTitle}>In the Jar</h1>}>
            <CardSwitch
              active={IN_THE_JAR}
              onNavigate={(r) => {
                props.shell?.navigate(r)
              }}
              onPreload={(r) => {
                props.shell?.preload(r)
              }}
            />
          </Show>
        </div>

        <a href="/" class={wiw.appLink}>
          Open app
        </a>
      </header>

      <main class={wiw.workspace}>
        <div class={wiw.stageCol}>
          <JarStage
            store={props.store}
            view="card"
            playing={props.playing}
            setPlaying={props.setPlaying}
            reducedMotion={props.reducedMotion}
            userInteracting={exporter.busy()}
            onPickLayer={(visibleIdx) => {
              const visible = props.store.primaryLayout().layers[visibleIdx]
              if (!visible) return
              const targetId = props.store.input().singleMode ? 'single' : visible.id
              props.store.setActiveLayerId(targetId)
              const el = inputRefs.get(targetId)
              el?.focus()
              el?.select()
            }}
            onBind={(handle) => {
              stageHandle = handle
            }}
          />

          <div class={wiw.exportBar}>
            <div class={wiw.styleControls}>
              <ThemeSwitch store={props.store} testIdPrefix="jar" />
              <DisplaySwitch store={props.store} testIdPrefix="jar" sharesLabel="Hide amounts" />
            </div>

            <ExportActions
              testIdPrefix="jar"
              exporter={exporter}
              playing={props.playing}
              reducedMotion={props.reducedMotion}
              playLabel="Pour again"
              stopLabel="Stop"
              onTogglePlay={() => {
                if (props.playing) stageHandle?.togglePlay()
                else stageHandle?.pourAgain()
              }}
            />
          </div>
        </div>

        <JarBuilder
          store={props.store}
          reducedMotion={props.reducedMotion}
          onInteract={() => {
            stageHandle?.cancelAutoPour()
          }}
          onRegisterInput={(layerId, el) => {
            if (el) inputRefs.set(layerId, el)
            else inputRefs.delete(layerId)
          }}
        />
      </main>
    </>
  )
}

export default function InTheJarView(props: { shell?: PublicCardShellContext }) {
  const getOrCreateStore = (): JarStore => {
    if (props.shell) {
      const shell = props.shell
      const existing = shellStores.get(shell)
      if (existing) return existing
      // Own reactive memos inside an independent root so switching cards never disposes them
      const created = createRoot((dispose) => {
        shell.registerCleanup(dispose)
        return createJarStore({
          theme: shell.theme(),
          currency: shell.currency(),
          source: shell.source,
          onThemeChange: (t) => {
            shell.setTheme(t)
          },
          onCurrencyChange: (c) => {
            shell.setCurrency(c)
          },
          onClearHandoffs: () => {
            shell.clearKeptInJar()
          },
        })
      })
      shellStores.set(shell, created)
      return created
    }
    return createJarStore()
  }

  const store = getOrCreateStore()
  const [standaloneMobile, setStandaloneMobile] = createSignal(isMobileViewport())
  const [standaloneReduced] = createSignal(prefersReducedMotion())
  const [playing, setPlaying] = createSignal(false)

  const mobile = () => (props.shell ? props.shell.mobile() : standaloneMobile())
  const reducedMotion = () => (props.shell ? props.shell.reducedMotion() : standaloneReduced())

  // Stop any running loop only when crossing the viewport breakpoint (never on mobile Pour again)
  createEffect(
    on(
      mobile,
      () => {
        setPlaying(false)
      },
      { defer: true }
    )
  )

  // Keep shell theme and example-only currency synced in both directions
  createEffect(() => {
    if (!props.shell) return
    const shellTheme = props.shell.theme()
    if (store.input().theme !== shellTheme) store.setTheme(shellTheme)
  })
  createEffect(() => {
    if (!props.shell) return
    const shellCur = props.shell.currency()
    if (store.isExample() && store.input().currency !== shellCur) {
      store.setCurrency(shellCur, true)
    }
  })

  // Apply any queued Kept handoff from Where It Went
  createEffect(() => {
    if (!props.shell) return
    void props.shell.keptHandoffSeq()
    const handoff = props.shell.consumeKeptHandoff()
    if (handoff) store.applyKeptHandoff(handoff)
  })

  // Standalone theme/title handling when rendered directly without PublicCards (e.g. unit tests)
  createEffect(() => {
    if (props.shell) return
    const theme = store.input().theme
    const root = document.documentElement
    root.setAttribute('data-wiw-theme', theme)
    root.setAttribute('data-theme', theme)
    document.title = 'In the Jar | Token Circles'
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.content = CARD_PALETTES[theme].ground
  })

  onMount(() => {
    void store.discoverEntries()
    if (props.shell) return

    const prevTitle = document.title
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null
    const onChange = () => {
      setPlaying(false)
      setStandaloneMobile(Boolean(mq?.matches))
    }
    mq?.addEventListener('change', onChange)
    onCleanup(() => {
      mq?.removeEventListener('change', onChange)
      document.title = prevTitle
      const root = document.documentElement
      root.removeAttribute('data-wiw-theme')
      let stored: string | null = null
      try {
        stored = localStorage.getItem(THEME_KEY)
      } catch {
        // Storage blocked
      }
      const systemLight =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: light)').matches
      root.setAttribute('data-theme', themeFor(stored, recordedScreen(), systemLight))
    })
  })

  return (
    <div class={wiw.page} data-test-id="in-the-jar-page">
      <Show
        when={mobile()}
        fallback={
          <JarDesktopView
            store={store}
            shell={props.shell}
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion()}
          />
        }
      >
        <JarMobileView
          store={store}
          shell={props.shell}
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={reducedMotion()}
        />
      </Show>
    </div>
  )
}
