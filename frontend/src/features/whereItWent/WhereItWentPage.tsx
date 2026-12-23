import { createEffect, createRoot, createSignal, onCleanup, onMount, Show } from 'solid-js'
import { WHERE_IT_WENT } from '../../core/hashRoute'
import { recordedScreen, THEME_KEY, themeFor } from '../../core/screenTheme'
import { CardSwitch } from '../publicCards/CardSwitch'
import { Builder } from './builder/Builder'
import { formatMoneyWhole } from './copy'
import { createCardStore } from './createCard'
import { MobileView } from './mobile/MobileView'
import { PatinaMark } from './PatinaMark'
import { ExportBar } from './stage/ExportBar'
import { Stage } from './stage/Stage'
import { CARD_PALETTES } from './tones'
import styles from './WhereItWent.module.css'
import type { KeptHandoff, PublicCardShellContext } from '../publicCards/types'
import type { CardStore } from './createCard'
import type { StageHandle } from './stage/Stage'

// Keep WIW's store across public-card view switches while unmounting WebGL when hidden
const shellCardStores = new WeakMap<PublicCardShellContext, CardStore>()

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function buildKeptHandoff(store: CardStore): KeptHandoff | null {
  if (store.isExample()) return null
  const inp = store.input()
  const layout = store.primaryLayout()
  if (layout.isEmpty || layout.scale !== 'income') return null
  const keptCents = layout.kept[layout.lead]
  if (keptCents <= 0) return null

  const thisYear = new Date().getFullYear()
  if (inp.realPeriod) {
    if (inp.period === 'year') {
      return {
        id: `year:${inp.realPeriod.year}`,
        year: inp.realPeriod.year,
        per: 'year',
        cents: keptCents,
        currency: inp.currency,
        display: inp.display,
      }
    }
    const yr = Number.parseInt(inp.realPeriod.month.slice(0, 4), 10) || thisYear
    return {
      id: `month:${inp.realPeriod.month}`,
      year: yr,
      per: 'month',
      cents: keptCents,
      currency: inp.currency,
      display: inp.display,
    }
  }
  const per: 'month' | 'year' = inp.period === 'year' ? 'year' : 'month'
  return {
    id: `typed:${per}:${thisYear}:${keptCents}`,
    year: thisYear,
    per,
    cents: keptCents,
    currency: inp.currency,
    display: inp.display,
  }
}

function DesktopView(props: {
  store: CardStore
  shell?: PublicCardShellContext
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
}) {
  let stageHandle: StageHandle | undefined

  const handoff = () => (props.shell ? buildKeptHandoff(props.store) : null)
  const inJar = () => {
    const h = handoff()
    return h !== null && Boolean(props.shell?.hasKeptInJar(h.id))
  }
  const handoffLabel = () => {
    const h = handoff()
    if (!h) return ''
    if (inJar()) return 'In the jar'
    if (props.store.input().display === 'shares') return 'Put Kept in the jar'
    return `Put ${formatMoneyWhole(h.cents, h.currency)} in the jar`
  }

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
          <Show when={props.shell} fallback={<h1 class={styles.pageTitle}>Where It Went</h1>}>
            <CardSwitch
              active={WHERE_IT_WENT}
              onNavigate={(r) => props.shell?.navigate(r)}
              onPreload={(r) => props.shell?.preload(r)}
            />
          </Show>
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
            ensureReady={() => stageHandle!.ensureReady()}
            playing={props.playing}
            reducedMotion={props.reducedMotion}
            onTogglePlay={() => {
              stageHandle?.togglePlay()
            }}
          />
          <Show when={handoff()}>
            {(h) => (
              <button
                type="button"
                class={styles.keptHandoffBtn}
                data-test-id="wiw-put-in-jar"
                onClick={() => props.shell?.sendKeptToJar(h())}
              >
                {handoffLabel()}
              </button>
            )}
          </Show>
        </div>

        <Builder store={props.store} />
      </main>
    </>
  )
}

export default function WhereItWentPage(props: { shell?: PublicCardShellContext }) {
  const initialMobile = props.shell ? props.shell.mobile() : isMobileViewport()

  const getOrCreateStore = (): CardStore => {
    if (props.shell) {
      const shell = props.shell
      const existing = shellCardStores.get(shell)
      if (existing) return existing
      // Own memos inside an independent reactive root so switching cards never disposes them
      const created = createRoot((dispose) => {
        shell.registerCleanup(dispose)
        return createCardStore({
          period: initialMobile ? 'month' : 'both',
          theme: shell.theme(),
          currency: shell.currency(),
          source: shell.source,
          onThemeChange: (t) => {
            shell.setTheme(t)
          },
          onCurrencyChange: (c) => {
            shell.setCurrency(c)
          },
        })
      })
      shellCardStores.set(shell, created)
      return created
    }
    return createCardStore({ period: initialMobile ? 'month' : 'both' })
  }

  const store = getOrCreateStore()
  const [standaloneMobile, setStandaloneMobile] = createSignal(initialMobile)
  const [playing, setPlaying] = createSignal(false)
  const [standaloneReduced, setStandaloneReduced] = createSignal(prefersReducedMotion())

  const mobile = () => (props.shell ? props.shell.mobile() : standaloneMobile())
  const reducedMotion = () => (props.shell ? props.shell.reducedMotion() : standaloneReduced())

  // Keep theme and example-only currency synced with sibling views inside PublicCards
  createEffect(() => {
    if (!props.shell) return
    const t = props.shell.theme()
    if (store.input().theme !== t) store.setTheme(t)
  })
  createEffect(() => {
    if (!props.shell) return
    const c = props.shell.currency()
    if (store.isExample() && store.input().currency !== c) {
      store.setCurrency(c, true)
    }
  })

  // Standalone document theme/title handling when mounted without PublicCards (unit tests)
  createEffect(() => {
    if (props.shell) return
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
            shell={props.shell}
            playing={playing()}
            setPlaying={setPlaying}
            reducedMotion={reducedMotion()}
            setReducedMotion={setStandaloneReduced}
          />
        }
      >
        <MobileView
          store={store}
          shell={props.shell}
          playing={playing()}
          setPlaying={setPlaying}
          reducedMotion={reducedMotion()}
          setReducedMotion={setStandaloneReduced}
        />
      </Show>
    </div>
  )
}
