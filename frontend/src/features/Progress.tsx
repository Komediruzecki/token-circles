/**
 * Progress: how far along the seven circles a person is, the step that moves them on, what the
 * month asks for, and what their years kept. Everything on it is worked out from the profile's own
 * data, on this device (progress/progressData.ts).
 *
 * What opens over the page has an address of its own (core/progressRoute.ts): a circle, a print, a
 * year in review, all badges, one badge. So Back closes it, a reload keeps it, and a link from
 * elsewhere opens it. The page stays drawn under it.
 */
import '@fontsource/jost/latin-ext-400.css'
import '@fontsource/jost/latin-ext-500.css'
import '@fontsource/jost/latin-400.css'
import '@fontsource/jost/latin-500.css'
import { createEffect, createSignal, Match, on, onCleanup, onMount, Show, Switch } from 'solid-js'
import { CIRCLE_NAMES } from '../../../shared/guidance/circles'
import { GlobalHeaderActions } from '../components/GlobalUtility/GlobalHeaderActions'
import { ExploreLevelsBanner } from '../components/guidance/ExploreLevelsBanner'
import WorkingOut from '../components/guidance/WorkingOut'
import { ACHIEVEMENTS } from '../core/achievements/definitions'
import {
  dismissAdvice,
  dismissedAdvice,
  evaluationFailure,
  restoreAdvice,
} from '../core/achievementsStore'
import { setPage } from '../core/appStore'
import { GUIDANCE } from '../core/guidance.messages'
import { applyExploreAnswers, applyExploreEssentials } from '../core/guidanceExplore'
import { PAGES } from '../core/pages.messages'
import { yearTitle } from '../core/prints/money'
import { PRINTS } from '../core/prints/prints.messages'
import {
  isProgressHash,
  NEXT_PRINT,
  printsAsked,
  sectionFromHash,
  sheetFromHash,
  sheetHash,
} from '../core/progressRoute'
import { scrollAndHold } from '../core/scrollAndHold'
import { spotlightActive, spotlightStep, tourSteps } from '../core/spotlightStore'
import ArticlesPart from './progress/ArticlesPart'
import BadgeSheet, { AlbumSheet } from './progress/BadgeSheet'
import BadgesPart from './progress/BadgesPart'
import CircleSheet from './progress/CircleSheet'
import Growth from './progress/Growth'
import Look from './progress/Look'
import NextStepPart from './progress/NextStepPart'
import PrintSheet, { YearSheet } from './progress/PrintSheet'
import { PROGRESS } from './progress/progress.messages'
import styles from './progress/Progress.module.css'
import { createProgressData } from './progress/progressData'
import ProgressSheet from './progress/ProgressSheet'
import ReachedRow from './progress/ReachedRow'
import YearPart from './progress/YearPart'
import YearsPart from './progress/YearsPart'
import type { JSX } from 'solid-js'
import type { AnswerChanges } from '../../../shared/guidance/answers'
import type { SheetView } from '../core/progressRoute'
import type { PageName } from '../types/models'

/** From this much room on, the circles and the words stand side by side. */
const WIDE = 940
/** The circles' own column, narrow and wide, in px. */
const COLUMN = 480
const DRAWING = 636
/** How long the circles take to be drawn, the first time the page opens. */
const GROW_MS = 1600

/** Whether the circles have been drawn growing since the app was opened. */
let grown = false

/** The mark on a history entry a sheet was opened into: from this page, or from elsewhere. */
const FROM = 'tcProgressFrom'

/** The `#...` part of a URL a hashchange names; empty when there is none to read. */
const hashOf = (url: string): string => {
  try {
    return new URL(url).hash
  } catch {
    return ''
  }
}

const stateOf = (): Record<string, unknown> =>
  typeof history.state === 'object' && history.state !== null
    ? (history.state as Record<string, unknown>)
    : {}

/** Says where the entry on screen was opened from, once: coming back to it changes nothing. */
function markEntry(from: 'page' | 'elsewhere'): void {
  const state = stateOf()
  if (state[FROM] !== undefined) return
  history.replaceState({ ...state, [FROM]: from }, '')
}

/** What the address opens. A badge there is no such one of opens all of them. */
function sheetAt(hash: string): SheetView | null {
  const view = sheetFromHash(hash)
  if (view?.kind === 'badge' && !ACHIEVEMENTS.some((a) => a.id === view.id)) {
    return { kind: 'badges' }
  }
  return view
}

export default function Progress(): JSX.Element {
  /** The page's own width: the rail opens and folds, so the window's says little. */
  const [width, setWidth] = createSignal(0)
  const data = createProgressData(() => width() > 0)

  const [sheet, setSheet] = createSignal(sheetAt(window.location.hash), {
    equals: (a, b) => sheetHash(a) === sheetHash(b),
  })
  const sheetOf = <K extends SheetView['kind']>(kind: K) => {
    const view = sheet()
    return view?.kind === kind ? (view as Extract<SheetView, { kind: K }>) : null
  }
  let sheetEl: HTMLElement | undefined
  /** The sheet that was open last, for where focus goes once it is shut. */
  let last: SheetView | null = null
  createEffect(() => {
    last = sheet() ?? last
  })

  const size = () => (width() >= WIDE ? 'wide' : 'phone')
  /**
   * What --page-gutter (styles/index.css) leaves for the line of years, which is drawn to its
   * width. A page still being laid out can be narrower than its gutters.
   */
  const yearsWidth = () => {
    const page = size() === 'wide' ? width() : Math.min(COLUMN, width() || COLUMN)
    return Math.max(1, page - 2 * (width() < 360 ? 16 : 20))
  }
  let root!: HTMLDivElement
  let ruler!: HTMLDivElement
  onMount(() => {
    // Hidden, the page has no width: what it had last still holds.
    const measured = (now: number) => setWidth((was) => now || was || 390)
    if (typeof ResizeObserver === 'undefined') {
      measured(root.clientWidth)
      return
    }
    // The width comes with the layout the browser makes anyway: asking for it here would have it
    // make one more. The page grows taller as it is drawn wider, so what is watched is as wide as
    // the page and has no height: watching the page itself would report a change made while
    // reporting one. The first drawing waits a task for the same reason, as it can bring the
    // scrollbar in.
    let first = 0
    const watch = new ResizeObserver((entries) => {
      const now = Math.round(entries[entries.length - 1].contentRect.width)
      if (width() > 0) {
        measured(now)
        return
      }
      clearTimeout(first)
      first = window.setTimeout(() => {
        measured(now)
      }, 0)
    })
    watch.observe(ruler)
    onCleanup(() => {
      clearTimeout(first)
      watch.disconnect()
    })
  })

  const [grow, setGrow] = createSignal(!grown)
  createEffect(() => {
    if (!grow() || !data.circles()) return
    grown = true
    // A page left and come back to is drawn again by the browser: by then it stands still.
    const done = setTimeout(() => setGrow(false), GROW_MS)
    onCleanup(() => {
      clearTimeout(done)
    })
  })

  /** `#progress/prints`: the page at its prints, and held there once they are drawn. */
  let release: (() => void) | undefined
  const toPrints = () => {
    release?.()
    const prints = () => document.getElementById('progress-sec-prints')
    if (!data.partIsIn('print')) prints()?.scrollIntoView({ block: 'start' })
    release = scrollAndHold(() => (data.partIsIn('print') ? prints() : null))
  }
  onCleanup(() => release?.())

  /** Whether shutting a sheet gives focus back: not on the way to another page, or to the prints. */
  let givesBack = true
  /** Set from asking history to go back until it has. */
  let leaving = false
  onMount(() => {
    // Mounting opens the page at the prints whenever the address names them, asked or not.
    printsAsked()
    if (sheet()) markEntry('elsewhere')
    if (sectionFromHash(window.location.hash) === 'prints') toPrints()
    const onHashChange = (event: HashChangeEvent) => {
      leaving = false
      const here = window.location.hash
      // Another page's address shuts what is open: the address decides what opens when Progress is
      // next on screen.
      if (!isProgressHash(here)) {
        shut(false)
        return
      }
      const before = hashOf(event.oldURL)
      const next = sheetAt(here)
      const asked = printsAsked()
      if (next) {
        markEntry(isProgressHash(before) ? 'page' : 'elsewhere')
        setSheet(next)
      } else shut(!asked)
      if (sheetFromHash(before) && !next && !asked) {
        // Back on the page from what was open over it: the person is where they were, so no scroll
        // to the prints even where the address names them.
        release?.()
        return
      }
      if (sectionFromHash(here) === 'prints') toPrints()
    }
    window.addEventListener('hashchange', onHashChange)
    onCleanup(() => {
      window.removeEventListener('hashchange', onHashChange)
    })
  })

  /**
   * Shuts what is open. Focus goes back to what opened it (ProgressSheet), but not under a tour,
   * where a circle's link would take Enter from the tour and open the circle again.
   */
  const shut = (back: boolean) => {
    if (!sheet()) return
    givesBack = back && !spotlightActive()
    setSheet(null)
    const active = document.activeElement
    if (!givesBack && active instanceof HTMLElement && root.contains(active)) active.blur()
  }
  /** Another one in the same sheet: the address follows, and Back still leaves the sheet. */
  const step = (view: SheetView) => {
    history.replaceState(history.state, '', sheetHash(view))
    setSheet(view)
  }
  /** Back to where it was opened from; opened by its own address, to the page. */
  const close = () => {
    if (leaving || !sheet()) return
    if (stateOf()[FROM] === 'page') {
      leaving = true
      history.back()
      return
    }
    const { [FROM]: _, ...state } = stateOf()
    history.replaceState(state, '', sheetHash(null))
    shut(true)
  }

  /** The link on the page that opens a sheet, for focus to go to when nothing else opened it. */
  const opener = (view: SheetView): HTMLElement | null => {
    const find = (query: string) => root.querySelector<HTMLElement>(query)
    switch (view.kind) {
      case 'circle':
        return find(`[data-circle-row="${view.circle}"]`)
      case 'print':
        return find('[data-test-id="prints-seal"]')
      case 'year':
        return find('[data-test-id="progress-review"]')
      case 'badge':
        return find(`[data-badge="${view.id}"]`) ?? find('[data-test-id="badges-all"]')
      case 'badges':
        return find('[data-test-id="badges-all"]')
    }
  }
  const label = (view: SheetView): string => {
    switch (view.kind) {
      case 'circle':
        return CIRCLE_NAMES[view.circle]
      case 'print':
        if (view.from !== NEXT_PRINT) return yearTitle(view.from)
        return data.shelf()?.prints.length ? PRINTS.next : PRINTS.first
      case 'year':
        return PROGRESS.inReview({ year: view.year })
      case 'badge':
        return ACHIEVEMENTS.find((a) => a.id === view.id)?.name ?? PROGRESS.badge
      case 'badges':
        return PROGRESS.badges
    }
  }

  // The album and a badge out of it share the sheet, which stays: what had focus is gone, so it
  // goes to the sheet, and back in the album to the badge that was looked at.
  createEffect(
    on(
      sheet,
      (now, was) => {
        if (!now || !was || now.kind === was.kind || !sheetEl) return
        const back =
          now.kind === 'badges' && was.kind === 'badge'
            ? sheetEl.querySelector<HTMLElement>(`[data-badge="${was.id}"]`)
            : null
        if (back) {
          back.focus({ preventScroll: true })
          back.scrollIntoView({ block: 'center' })
          return
        }
        sheetEl.scrollTop = 0
        sheetEl.focus({ preventScroll: true })
      },
      { defer: true }
    )
  )

  // A tour of this page points at the page: what is open over it shuts.
  createEffect(() => {
    if (!spotlightActive()) return
    if (tourSteps()[spotlightStep()]?.requiredPage === 'progress' && sheet()) close()
  })

  /** The levels preview (development only) takes answers without writing them. */
  const previewing = () => import.meta.env.MODE !== 'production' && data.explore()
  const onPreviewAnswer = () =>
    previewing()
      ? (changes: AnswerChanges) => {
          const view = data.view()
          if (view) applyExploreAnswers(view.profileId, changes)
        }
      : undefined
  const onPreviewEssentials = () =>
    previewing()
      ? (overrides: Readonly<Record<number, boolean>>) => {
          const view = data.view()
          if (view) applyExploreEssentials(view.profileId, overrides)
        }
      : undefined
  /** Advice is saved in the profile's settings: not on a shared profile, nor in the preview. */
  const mayWrite = () => !data.readOnly() && !data.explore()

  return (
    <div class={styles.page} ref={root} data-size={size()} data-test-id="progress-page">
      <div ref={ruler} aria-hidden="true" />
      {/* A frame goes by before the width is known, and with it which of its two shapes this is. */}
      <div class={styles.column} data-waiting={width() > 0 ? undefined : ''}>
        <header class={styles.top}>
          <h1 data-test-id="progress-header" data-tour="progress-header">
            {PAGES.progress}
          </h1>
          <GlobalHeaderActions page="progress" />
        </header>

        {import.meta.env.MODE !== 'production' ? (
          <Show when={previewing()}>
            <ExploreLevelsBanner />
          </Show>
        ) : null}

        <div class={styles.lead} data-test-id="progress-list">
          <div
            class={styles.path}
            role="group"
            aria-label={
              data.view()
                ? GUIDANCE.circlesAt({ line: data.view()!.status.line })
                : GUIDANCE.circles
            }
            data-tour="progress-circles"
            data-test-id="progress-circles"
          >
            <Show
              when={width() > 0 ? data.circles() : null}
              fallback={
                <div
                  class={styles.pathPending}
                  aria-busy={evaluationFailure() === null ? 'true' : undefined}
                >
                  <WorkingOut button={styles.solid} />
                </div>
              }
            >
              {(circles) => (
                <Growth
                  circles={circles()}
                  size={size()}
                  width={size() === 'wide' ? DRAWING : Math.min(COLUMN, width())}
                  grow={grow()}
                />
              )}
            </Show>
          </div>
          {/* Beside the drawing it stands in the middle, so there it waits for its last part. */}
          <div
            class={styles.leadText}
            data-waiting={data.partIsIn(size() === 'wide' ? 'look' : 'reached') ? undefined : ''}
          >
            <Show when={!data.readOnly()}>
              <div data-tour="progress-next-step" data-test-id="progress-next-step">
                <Show
                  when={data.view()}
                  fallback={<div class={styles.nextPending} aria-busy="true" />}
                >
                  {(view) => (
                    <NextStepPart
                      step={view().next}
                      view={view()}
                      onPreviewAnswer={onPreviewAnswer()}
                    />
                  )}
                </Show>
              </div>
            </Show>
            <Show when={data.partIsIn('reached') ? data.circles() : null}>
              {(circles) => <ReachedRow circles={circles()} rows={data.view()?.rows ?? []} />}
            </Show>
            <Show when={data.partIsIn('look') && data.mayLook()}>
              <div class={styles.look}>
                <Look
                  cards={data.advice()}
                  onOpen={(page) => {
                    setPage(page as PageName)
                  }}
                  onDismiss={
                    mayWrite()
                      ? (card) => {
                          void dismissAdvice(card.id)
                        }
                      : undefined
                  }
                  onRestore={
                    mayWrite() && dismissedAdvice().length > 0
                      ? () => {
                          void restoreAdvice()
                        }
                      : undefined
                  }
                />
              </div>
            </Show>
          </div>
        </div>

        <div
          id="progress-sec-prints"
          class={styles.anchor}
          data-waiting={data.partIsIn('print') ? undefined : ''}
        >
          <YearPart data={data} narrow={width() < 430} />
        </div>
        <YearsPart data={data} width={yearsWidth()} tall={size() === 'wide' ? 150 : 88} />
        <Show when={data.partIsIn('badges')}>
          <BadgesPart data={data} shown={size() === 'wide' ? 8 : 4} />
          <ArticlesPart />
        </Show>
      </div>

      <Show when={sheet() !== null}>
        <ProgressSheet
          kind={sheet()?.kind ?? 'circle'}
          label={sheet() ? label(sheet()!) : ''}
          onClose={close}
          returnTo={() => (last && givesBack ? opener(last) : null)}
          ref={(el) => {
            sheetEl = el
          }}
        >
          <Switch>
            <Match when={sheetOf('circle')}>
              {(view) => (
                <CircleSheet
                  circle={view().circle}
                  data={data}
                  onStep={(circle) => {
                    step({ kind: 'circle', circle })
                  }}
                  onPreviewAnswer={onPreviewAnswer()}
                  onPreviewEssentials={onPreviewEssentials()}
                />
              )}
            </Match>
            <Match when={sheetOf('print')}>
              {(view) => (
                <PrintSheet
                  from={view().from}
                  data={data}
                  onStep={(from) => {
                    step({ kind: 'print', from })
                  }}
                />
              )}
            </Match>
            <Match when={sheetOf('year')}>
              {(view) => <YearSheet year={view().year} data={data} />}
            </Match>
            <Match when={sheetOf('badges')}>
              <AlbumSheet data={data} wide={width() > 720} />
            </Match>
            <Match when={sheetOf('badge')}>
              {(view) => (
                <BadgeSheet
                  id={view().id}
                  data={data}
                  onStep={(id) => {
                    step({ kind: 'badge', id })
                  }}
                />
              )}
            </Match>
          </Switch>
        </ProgressSheet>
      </Show>
    </div>
  )
}
