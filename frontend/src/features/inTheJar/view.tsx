import { createEffect, createRoot, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { LogoMark } from '../../components/Logo'
import { IN_THE_JAR } from '../../core/hashRoute'
import { CardSwitch } from '../publicCards/CardSwitch'
import { createDocumentLook } from '../publicCards/documentLook'
import { ExportActions } from '../publicCards/ExportActions'
import { LookSwitch } from '../publicCards/LookSwitch'
import { DisplaySwitch } from '../whereItWent/controls/DisplaySwitch'
import wiw from '../whereItWent/WhereItWent.module.css'
import { JarBuilder } from './builder/JarBuilder'
import { createJarStore } from './createJar'
import { useJarExport } from './export/useJarExport'
import { JarMobileView } from './mobile/JarMobileView'
import { JarStage } from './stage/JarStage'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../core/themes'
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
  look: Accessor<ThemeId>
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
    getAnimationRenderer: () => stageHandle!.getAnimationRenderer(),
    ensureAnimationReady: () => stageHandle!.ensureAnimationReady(),
    shape: () => 'landscape',
  })

  return (
    <>
      <header class={wiw.header}>
        <div class={wiw.headerBrand}>
          <a href="/" class={wiw.brandLink} aria-label="Open Token Circles app">
            <LogoMark size={26} />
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
              <LookSwitch
                look={props.look}
                testIdPrefix="jar"
                onBeforeReveal={(next) => {
                  stageHandle?.redrawLook(next)
                }}
              />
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
  const [standaloneLook] = createDocumentLook()
  const look: Accessor<ThemeId> = () => (props.shell ? props.shell.theme() : standaloneLook())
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

  // Keep look and example-only currency synced with the document and sibling shell views
  createEffect(() => {
    const nextLook = look()
    if (store.input().theme !== nextLook) store.setTheme(nextLook)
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

  // Standalone document title when rendered directly without PublicCards (e.g. unit tests)
  createEffect(() => {
    if (props.shell) return
    document.title = 'In the Jar | Token Circles'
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
    })
  })

  return (
    <div class={wiw.page} data-test-id="in-the-jar-page">
      <Show
        when={mobile()}
        fallback={
          <JarDesktopView
            store={store}
            look={look}
            shell={props.shell}
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion()}
          />
        }
      >
        <JarMobileView
          store={store}
          look={look}
          shell={props.shell}
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={reducedMotion()}
        />
      </Show>
    </div>
  )
}
