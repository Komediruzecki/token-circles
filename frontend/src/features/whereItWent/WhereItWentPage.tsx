import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js'
import { LogoMark } from '../../components/Logo'
import { Builder } from './builder/Builder'
import { createCardStore } from './createCard'
import { ExportBar } from './stage/ExportBar'
import { Stage } from './stage/Stage'
import { CARD_PALETTES } from './tones'
import styles from './WhereItWent.module.css'
import type { StageHandle } from './stage/Stage'

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export default function WhereItWentPage() {
  const store = createCardStore()
  const [mobile, setMobile] = createSignal(isMobileViewport())
  const [sheetOpen, setSheetOpen] = createSignal(false)
  const [playing, setPlaying] = createSignal(false)
  const [reducedMotion, setReducedMotion] = createSignal(prefersReducedMotion())
  let stageHandle: StageHandle | undefined

  createEffect(() => {
    const theme = store.input().theme
    document.documentElement.setAttribute('data-theme', theme)
    document.title = 'Where It Went | Token Circles'
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) {
      meta.content = CARD_PALETTES[theme].ground
    }
  })

  onMount(() => {
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null
    const onChange = () => setMobile(Boolean(mq?.matches))
    mq?.addEventListener('change', onChange)
    onCleanup(() => mq?.removeEventListener('change', onChange))

    void store.discoverEntries()
  })

  const renderExportBar = () => (
    <ExportBar
      store={store}
      getRenderer={() => stageHandle!.getRenderer()}
      playing={playing()}
      reducedMotion={reducedMotion()}
      onTogglePlay={() => {
        stageHandle?.togglePlay()
      }}
    />
  )

  return (
    <div class={styles.page} data-test-id="where-it-went-page">
      <header class={styles.header}>
        <div class={styles.headerBrand}>
          <a href="/" class={styles.brandLink} aria-label="Open Token Circles app">
            <LogoMark size={26} />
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
            store={store}
            mobile={mobile()}
            sheetOpen={sheetOpen()}
            onCloseSheet={() => setSheetOpen(false)}
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion()}
            setReducedMotion={setReducedMotion}
            onBind={(handle) => {
              stageHandle = handle
            }}
          />
          <Show when={!mobile()}>{renderExportBar()}</Show>
        </div>

        <Builder
          store={store}
          mobile={mobile()}
          sheetOpen={sheetOpen()}
          setSheetOpen={setSheetOpen}
        />

        <Show when={mobile()}>{renderExportBar()}</Show>
      </main>
    </div>
  )
}
