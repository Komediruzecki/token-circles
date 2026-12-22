import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js'
import { recordedScreen, THEME_KEY, themeFor } from '../../core/screenTheme'
import { Builder } from './builder/Builder'
import { createCardStore } from './createCard'
import { MobileView } from './mobile/MobileView'
import { PatinaMark } from './PatinaMark'
import { ExportBar } from './stage/ExportBar'
import { Stage } from './stage/Stage'
import { CARD_PALETTES } from './tones'
import styles from './WhereItWent.module.css'
import type { CardStore } from './createCard'
import type { StageHandle } from './stage/Stage'

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function DesktopView(props: {
  store: CardStore
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
}) {
  let stageHandle: StageHandle | undefined

  return (
    <>
      <header class={styles.header}>
        <div class={styles.headerBrand}>
          <a href="/" class={styles.brandLink} aria-label="Open Token Circles app">
            <PatinaMark size={26} />
            <span class={styles.brandWord}>Token Circles</span>
          </a>
          <span class={styles.headerSep} aria-hidden="true">
            /
          </span>
          <h1 class={styles.pageTitle}>Where It Went</h1>
        </div>

        <a href="/" class={styles.appLink}>
          Open app
        </a>
      </header>

      <main class={styles.workspace}>
        <div class={styles.stageCol}>
          <Stage
            store={props.store}
            view="card"
            playing={props.playing}
            setPlaying={props.setPlaying}
            reducedMotion={props.reducedMotion}
            setReducedMotion={props.setReducedMotion}
            onBind={(handle) => {
              stageHandle = handle
            }}
          />
          <ExportBar
            store={props.store}
            getRenderer={() => stageHandle!.getRenderer()}
            playing={props.playing}
            reducedMotion={props.reducedMotion}
            onTogglePlay={() => {
              stageHandle?.togglePlay()
            }}
          />
        </div>

        <Builder store={props.store} />
      </main>
    </>
  )
}

export default function WhereItWentPage() {
  const initialMobile = isMobileViewport()
  const store = createCardStore({ period: initialMobile ? 'month' : 'both' })
  const [mobile, setMobile] = createSignal(initialMobile)
  const [playing, setPlaying] = createSignal(false)
  const [reducedMotion, setReducedMotion] = createSignal(prefersReducedMotion())

  createEffect(() => {
    const theme = store.input().theme
    const root = document.documentElement
    root.setAttribute('data-wiw-theme', theme)
    root.setAttribute('data-theme', theme)
    document.title = 'Where It Went | Token Circles'
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) {
      meta.content = CARD_PALETTES[theme].ground
    }
  })

  onMount(() => {
    const prevTitle = document.title
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null
    const onChange = () => {
      setPlaying(false)
      setMobile(Boolean(mq?.matches))
    }
    mq?.addEventListener('change', onChange)

    void store.discoverEntries()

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
      const restoreTheme = themeFor(stored, recordedScreen(), systemLight)
      root.setAttribute('data-theme', restoreTheme)
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      const bg = window.getComputedStyle(root).getPropertyValue('--bg').trim()
      if (meta && bg) {
        meta.setAttribute('content', bg)
      }
    })
  })

  return (
    <div class={styles.page} data-test-id="where-it-went-page">
      <Show
        when={mobile()}
        fallback={
          <DesktopView
            store={store}
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion()}
            setReducedMotion={setReducedMotion}
          />
        }
      >
        <MobileView
          store={store}
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={reducedMotion()}
          setReducedMotion={setReducedMotion}
        />
      </Show>
    </div>
  )
}
