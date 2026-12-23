import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js'
import { cardRouteOf, IN_THE_JAR, WHERE_IT_WENT } from '../../core/hashRoute'
import { recordedScreen, THEME_KEY, themeFor } from '../../core/screenTheme'
import { CARD_PALETTES } from '../whereItWent/tones'
import { createEntriesSource } from './entriesSource'
import styles from './PublicCards.module.css'
import {
  getPreloadedPublicCardView,
  loadPublicCardView,
  preloadActivePublicCardView,
} from './viewLoader'
import type { CardRoute } from '../../core/hashRoute'
import type { ThemePolarity } from '../whereItWent/model'
import type { KeptHandoff, PublicCardShellContext } from './types'
import type { PublicCardViewComponent } from './viewLoader'

export { preloadActivePublicCardView }

type ViewComponent = PublicCardViewComponent

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 1023px)').matches
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function hasSaveData(): boolean {
  if (typeof window === 'undefined' || !window.navigator) return false
  const conn = (window.navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return Boolean(conn?.saveData)
}

function readStoredMeta(): {
  theme: ThemePolarity
  currency: string
  appliedHandoffIds: string[]
} {
  let theme: ThemePolarity = 'dark'
  let currency = 'EUR'
  let appliedHandoffIds: string[] = []
  try {
    const rawWiw = sessionStorage.getItem('tc-where-it-went')
    if (rawWiw) {
      const parsed = JSON.parse(rawWiw) as { theme?: string; currency?: string }
      if (parsed.theme === 'light' || parsed.theme === 'dark') theme = parsed.theme
      if (typeof parsed.currency === 'string' && parsed.currency) currency = parsed.currency
    }
    const rawJar = sessionStorage.getItem('tc-in-the-jar')
    if (rawJar) {
      const parsed = JSON.parse(rawJar) as {
        theme?: string
        currency?: string
        appliedHandoffIds?: unknown
      }
      if (!rawWiw && (parsed.theme === 'light' || parsed.theme === 'dark')) theme = parsed.theme
      if (!rawWiw && typeof parsed.currency === 'string' && parsed.currency) {
        currency = parsed.currency
      }
      if (Array.isArray(parsed.appliedHandoffIds)) {
        appliedHandoffIds = parsed.appliedHandoffIds.filter(
          (x): x is string => typeof x === 'string' && x.length > 0
        )
      }
    }
  } catch {
    // Storage unavailable
  }
  return { theme, currency, appliedHandoffIds }
}

export interface PublicCardsProps {
  /** Optional custom view loader for unit tests. */
  loadView?: (route: CardRoute) => Promise<{ default: ViewComponent }>
  /** Optional custom source for unit tests. */
  source?: ReturnType<typeof createEntriesSource>
}

export default function PublicCards(props: PublicCardsProps) {
  const loader = props.loadView ?? loadPublicCardView
  const source = props.source ?? createEntriesSource()

  const startRoute: CardRoute = cardRouteOf() ?? WHERE_IT_WENT
  const arrivedByHash =
    typeof window !== 'undefined' &&
    window.location.hash.replace(/^#/, '').split('?')[0] === startRoute

  const storedMeta = readStoredMeta()
  const [route, setRoute] = createSignal<CardRoute>(startRoute)
  const [theme, setTheme] = createSignal<ThemePolarity>(storedMeta.theme)
  const [currency, setCurrency] = createSignal<string>(storedMeta.currency)
  const [mobile, setMobile] = createSignal<boolean>(isMobileViewport())
  const [reducedMotion, setReducedMotion] = createSignal<boolean>(prefersReducedMotion())
  const [switchError, setSwitchError] = createSignal<string | null>(null)
  const [pendingRetry, setPendingRetry] = createSignal<CardRoute | null>(null)

  // Seed already-preloaded view components synchronously so first render is never blank
  const initialWiw = props.loadView ? null : getPreloadedPublicCardView(WHERE_IT_WENT)
  const initialJar = props.loadView ? null : getPreloadedPublicCardView(IN_THE_JAR)
  const [wiwComp, setWiwComp] = createSignal<ViewComponent | null>(initialWiw)
  const [jarComp, setJarComp] = createSignal<ViewComponent | null>(initialJar)

  const sentKeptIds = new Set<string>(storedMeta.appliedHandoffIds)
  const [sentKeptVersion, setSentKeptVersion] = createSignal(0)
  const [keptHandoffSeq, setKeptHandoffSeq] = createSignal(0)
  let queuedHandoff: KeptHandoff | null = null

  const loaded = new Map<CardRoute, ViewComponent>()
  if (initialWiw) loaded.set(WHERE_IT_WENT, initialWiw)
  if (initialJar) loaded.set(IN_THE_JAR, initialJar)
  const loading = new Map<CardRoute, Promise<ViewComponent>>()
  const storeDisposers: Array<() => void> = []
  let navSeq = 0

  const registerCleanup = (fn: () => void) => {
    storeDisposers.push(fn)
  }

  const ensureLoaded = (target: CardRoute): Promise<ViewComponent> => {
    const existing = loaded.get(target)
    if (existing) return Promise.resolve(existing)
    const inflight = loading.get(target)
    if (inflight) return inflight
    const p = loader(target)
      .then((mod) => {
        const comp = mod.default
        loaded.set(target, comp)
        if (target === WHERE_IT_WENT) setWiwComp(() => comp)
        else setJarComp(() => comp)
        return comp
      })
      .finally(() => {
        loading.delete(target)
      })
    loading.set(target, p)
    return p
  }

  const preload = (target: CardRoute) => {
    if (loaded.has(target) || loading.has(target)) return
    void ensureLoaded(target).catch(() => undefined)
  }

  const focusActiveSwitchLink = () => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-test-id="card-switch-${route()}"]`)
      el?.focus({ preventScroll: true })
    })
  }

  const addressFor = (target: CardRoute): string => {
    const search = typeof window !== 'undefined' ? window.location.search : ''
    if (arrivedByHash) {
      const path = typeof window !== 'undefined' ? window.location.pathname : '/'
      return `${path}${search}#${target}`
    }
    return `/${target}${search}`
  }

  const navigate = (target: CardRoute) => {
    const targetUrl = addressFor(target)
    const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`

    // Always bump navSeq so clicking back to the current route cancels any slow in-flight switch
    const seq = ++navSeq
    setSwitchError(null)
    setPendingRetry(null)

    if (target === route() && loaded.has(target)) {
      if (curUrl !== targetUrl) {
        window.history.replaceState({ cardRoute: target }, '', targetUrl)
      }
      return
    }

    const prevRoute = route()
    const prevUrl = curUrl
    if (prevUrl !== targetUrl) {
      window.history.pushState({ cardRoute: target }, '', targetUrl)
    }

    const commit = () => {
      if (seq !== navSeq) return
      setRoute(target)
      if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'auto' })
      focusActiveSwitchLink()
    }

    if (loaded.has(target)) {
      commit()
      return
    }

    void ensureLoaded(target)
      .then(() => {
        commit()
      })
      .catch(() => {
        if (seq !== navSeq) return
        if (window.location.pathname + window.location.search + window.location.hash !== prevUrl) {
          window.history.replaceState({ cardRoute: prevRoute }, '', prevUrl)
        }
        const label = target === IN_THE_JAR ? 'In the Jar' : 'Where It Went'
        setSwitchError(`Couldn't open ${label}. Try again.`)
        setPendingRetry(target)
      })
  }

  const sendKeptToJar = (handoff: KeptHandoff) => {
    if (!sentKeptIds.has(handoff.id)) {
      queuedHandoff = handoff
      sentKeptIds.add(handoff.id)
      setSentKeptVersion((v) => v + 1)
      setKeptHandoffSeq((v) => v + 1)
    }
    navigate(IN_THE_JAR)
  }

  const hasKeptInJar = (id: string): boolean => {
    void sentKeptVersion()
    return sentKeptIds.has(id)
  }

  const clearKeptInJar = () => {
    if (sentKeptIds.size === 0 && queuedHandoff === null) return
    sentKeptIds.clear()
    queuedHandoff = null
    setSentKeptVersion((v) => v + 1)
  }

  const consumeKeptHandoff = (): KeptHandoff | null => {
    const h = queuedHandoff
    queuedHandoff = null
    return h
  }

  // Keep document theme, title, and browser chrome color synced across switches (zero app-theme flash)
  createEffect(() => {
    const t = theme()
    const r = route()
    const root = document.documentElement
    root.setAttribute('data-wiw-theme', t)
    root.setAttribute('data-theme', t)
    document.title =
      r === IN_THE_JAR ? 'In the Jar | Token Circles' : 'Where It Went | Token Circles'
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) {
      meta.content = CARD_PALETTES[t].ground
    }
  })

  onMount(() => {
    const prevTitle = document.title
    if (!loaded.has(startRoute)) {
      void ensureLoaded(startRoute).catch(() => {
        const label = startRoute === IN_THE_JAR ? 'In the Jar' : 'Where It Went'
        setSwitchError(`Couldn't open ${label}. Try again.`)
        setPendingRetry(startRoute)
      })
    }
    void source.discover()

    const mqMobile =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null
    const mqMotion =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null

    const onMobileChange = () => {
      setMobile(Boolean(mqMobile?.matches))
    }
    const onMotionChange = () => {
      setReducedMotion(Boolean(mqMotion?.matches))
    }
    mqMobile?.addEventListener('change', onMobileChange)
    mqMotion?.addEventListener('change', onMotionChange)

    const syncFromLocation = () => {
      const next = cardRouteOf()
      if (!next) return
      const seq = ++navSeq
      setSwitchError(null)
      setPendingRetry(null)
      if (loaded.has(next)) {
        setRoute(next)
        return
      }
      void ensureLoaded(next)
        .then(() => {
          if (seq === navSeq) setRoute(next)
        })
        .catch(() => {
          if (seq !== navSeq) return
          const label = next === IN_THE_JAR ? 'In the Jar' : 'Where It Went'
          setSwitchError(`Couldn't open ${label}. Try again.`)
          setPendingRetry(next)
        })
    }
    window.addEventListener('popstate', syncFromLocation)
    window.addEventListener('hashchange', syncFromLocation)

    // Preload the sibling card chunk 2s after first paint unless Data Saver is enabled
    const sibling: CardRoute = startRoute === IN_THE_JAR ? WHERE_IT_WENT : IN_THE_JAR
    const preloadTimer = !hasSaveData()
      ? window.setTimeout(() => {
          preload(sibling)
        }, 2000)
      : undefined

    onCleanup(() => {
      if (preloadTimer !== undefined) window.clearTimeout(preloadTimer)
      mqMobile?.removeEventListener('change', onMobileChange)
      mqMotion?.removeEventListener('change', onMotionChange)
      window.removeEventListener('popstate', syncFromLocation)
      window.removeEventListener('hashchange', syncFromLocation)
      for (const dispose of storeDisposers) {
        try {
          dispose()
        } catch {
          // Ignore already disposed root
        }
      }
      storeDisposers.length = 0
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

  const shell: PublicCardShellContext = {
    route,
    theme,
    setTheme,
    currency,
    setCurrency,
    mobile,
    reducedMotion,
    source,
    navigate,
    preload,
    switchError,
    sendKeptToJar,
    hasKeptInJar,
    clearKeptInJar,
    consumeKeptHandoff,
    keptHandoffSeq,
    registerCleanup,
  }

  return (
    <div data-test-id="public-cards-shell">
      <Show when={switchError()}>
        {(msg) => (
          <div class={styles.switchStatusBar} role="status" data-test-id="card-switch-error">
            <span>{msg()}</span>
            <Show when={pendingRetry()}>
              {(target) => (
                <button
                  type="button"
                  class={styles.switchRetryBtn}
                  onClick={() => {
                    navigate(target())
                  }}
                >
                  Try again
                </button>
              )}
            </Show>
          </div>
        )}
      </Show>

      <Show when={route() === WHERE_IT_WENT && wiwComp()}>
        {(Comp) => {
          const View = Comp()
          return <View shell={shell} />
        }}
      </Show>

      <Show when={route() === IN_THE_JAR && jarComp()}>
        {(Comp) => {
          const View = Comp()
          return <View shell={shell} />
        }}
      </Show>
    </div>
  )
}
