import { batch, createEffect, createMemo, createSignal, Index, onCleanup, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph } from '../../../components/deck/DeckParts'
import { LogoMark } from '../../../components/Logo'
import { WHERE_IT_WENT } from '../../../core/hashRoute'
import { useSheetViewport } from '../../../core/visualViewport'
import { CardSwitch } from '../../publicCards/CardSwitch'
import { BottomSheet } from '../builder/BottomSheet'
import { GroupEditor } from '../builder/GroupEditor'
import { IncomeRow } from '../builder/IncomeRow'
import { useGroupEditing } from '../builder/useGroupEditing'
import { formatMoneyWhole, formatPhoneKeptSub, phoneCopy } from '../copy'
import { measureGroupBottomV } from '../run/pick'
import { Stage } from '../stage/Stage'
import styles from '../WhereItWent.module.css'
import { buildKeptHandoff } from '../WhereItWentPage'
import { AddGroupList } from './AddGroupList'
import { KeyGrid } from './KeyGrid'
import { OptionsSheet } from './OptionsSheet'
import { ShareSheet } from './ShareSheet'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../../core/themes'
import type { PublicCardShellContext } from '../../publicCards/types'
import type { CardStore } from '../createCard'
import type { CardLayoutModel, TrayCell } from '../model'
import type { LitTarget, StageHandle, StageLiveReadout } from '../stage/Stage'

type ActiveSheet = 'edit' | 'add' | 'options' | 'share' | null

function readLiveTranslateY(el: HTMLElement | undefined, fallback: number): number {
  if (!el || typeof window === 'undefined') return fallback
  const tf = window.getComputedStyle(el).transform
  if (!tf || tf === 'none') return 0
  if (typeof DOMMatrixReadOnly === 'function') {
    try {
      return new DOMMatrixReadOnly(tf).m42
    } catch {
      return fallback
    }
  }
  return fallback
}

export function MobileView(props: {
  store: CardStore
  look?: Accessor<ThemeId>
  shell?: PublicCardShellContext
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
}) {
  const [sheet, setSheet] = createSignal<ActiveSheet>(null)
  const [editPage, setEditPage] = createSignal<number>(0) // 0 = Income, 1..N = group index + 1
  const [toggleLit, setToggleLit] = createSignal<'kept' | 'short' | null>(null)
  const [shownLayout, setShownLayout] = createSignal<CardLayoutModel>(props.store.primaryLayout())
  const [liveReadout, setLiveReadout] = createSignal<StageLiveReadout | null>(null)
  const [shiftY, setShiftY] = createSignal<number>(0)

  let stageHandle: StageHandle | undefined
  let columnEl: HTMLDivElement | undefined
  let incomeInputEl: HTMLInputElement | undefined
  let editPanelEl: HTMLDivElement | undefined
  let optionsBtnEl: HTMLButtonElement | undefined
  let shareBtnEl: HTMLButtonElement | undefined
  let returnKey: string | null = null
  const keyRowRefs = new Map<string, HTMLButtonElement>()

  const editing = useGroupEditing(props.store)
  const anySheetOpen = createMemo(() => sheet() !== null)
  useSheetViewport(anySheetOpen)

  const layout = () => (props.playing ? shownLayout() : props.store.primaryLayout())
  const groups = () => props.store.input().groups

  const activeGroup = createMemo(() => {
    const p = editPage()
    if (p <= 0) return null
    return groups()[p - 1] ?? null
  })

  const lit = createMemo<LitTarget | null>(() => {
    if (sheet() === 'edit') {
      const g = activeGroup()
      return g ? { kind: 'group', key: g.key } : null
    }
    const t = toggleLit()
    return t ? { kind: t } : null
  })

  const activeGroupKey = () => (sheet() === 'edit' ? (activeGroup()?.key ?? null) : null)

  const resolveReturnEl = (): HTMLElement | null | undefined => {
    if (!returnKey) return undefined
    if (returnKey === 'options') return optionsBtnEl
    if (returnKey === 'share') return shareBtnEl
    return keyRowRefs.get(returnKey) ?? keyRowRefs.get('add') ?? keyRowRefs.get('income')
  }

  const focusEditPage = (page: number) => {
    if (page === 0) {
      incomeInputEl?.focus({ preventScroll: true })
    } else {
      editing.focusGroupField(page - 1)
    }
  }

  const openEditPage = (page: number, keyForReturn?: string | null, itemKey?: string) => {
    const maxPage = groups().length
    const clamped = Math.max(0, Math.min(maxPage, page))
    if (keyForReturn !== undefined) {
      returnKey = keyForReturn
    } else if (clamped === 0) {
      returnKey = 'income'
    } else {
      returnKey = groups()[clamped - 1]?.key ?? returnKey
    }
    batch(() => {
      setToggleLit(null)
      setEditPage(clamped)
      if (clamped > 0) {
        props.store.setOpenGroupIndex(clamped - 1)
        if (itemKey) editing.openSubItem(itemKey)
      }
      setSheet('edit')
    })
    focusEditPage(clamped)
  }

  const stepEdit = (delta: number) => {
    const maxPage = groups().length
    const next = editPage() + delta
    if (next < 0 || next > maxPage) {
      setSheet(null)
      return
    }
    returnKey = next === 0 ? 'income' : (groups()[next - 1]?.key ?? returnKey)
    batch(() => {
      setEditPage(next)
      if (next > 0) props.store.setOpenGroupIndex(next - 1)
      props.store.bumpWave(true)
    })
    focusEditPage(next)
  }

  const handleEnterNext = () => {
    if (editPage() >= groups().length) {
      setSheet(null)
      return
    }
    stepEdit(1)
  }

  const handlePickCell = (cell: TrayCell) => {
    const l = props.store.primaryLayout()
    if (cell.kind === 'blank') {
      openEditPage(0, 'income')
      return
    }
    if (cell.kind === 'kept') {
      if (sheet() === 'edit') setSheet(null)
      setToggleLit((prev) => (prev === 'kept' ? null : 'kept'))
      return
    }
    if (cell.kind === 'short') {
      if (sheet() === 'edit') setSheet(null)
      setToggleLit((prev) => (prev === 'short' ? null : 'short'))
      return
    }
    const row = l.rows[cell.rowIndex]
    if (!row) return
    const gIdx = groups().findIndex((g) => g.key === row.key)
    if (gIdx >= 0) {
      openEditPage(gIdx + 1, row.key)
    }
  }

  const handleToggleLit = (kind: 'kept' | 'short') => {
    if (sheet() === 'edit') setSheet(null)
    setToggleLit((prev) => (prev === kind ? null : kind))
  }

  // Slide column up while Edit sheet is open and re-measure live whenever keyboard or sheet height changes.
  createEffect(() => {
    const isEdit = sheet() === 'edit'
    const g = activeGroup()
    const l = props.store.primaryLayout()
    if (!isEdit || !g) {
      setShiftY(0)
      return
    }

    const rowIdx = l.rows.findIndex((r) => r.key === g.key)
    if (rowIdx < 0 || (l.rows[rowIdx]?.tokens ?? 0) <= 0) {
      setShiftY(0)
      return
    }

    const measure = () => {
      if (sheet() !== 'edit') return
      const canvas = stageHandle?.getCanvas()
      if (!canvas || !editPanelEl) return
      const canvasRect = canvas.getBoundingClientRect()
      const panelRect = editPanelEl.getBoundingClientRect()
      if (canvasRect.height <= 0 || panelRect.height <= 0) return

      const bottomV = measureGroupBottomV(l, rowIdx, canvasRect.width / canvasRect.height, 'none')
      if (bottomV === null) {
        setShiftY(0)
        return
      }
      const live = readLiveTranslateY(columnEl, shiftY())
      const unshiftedTop = canvasRect.top - live
      const rowBottom = unshiftedTop + bottomV * canvasRect.height
      const ceiling = panelRect.top - 12
      const nextShift = rowBottom > ceiling ? Math.round(ceiling - rowBottom) : 0
      setShiftY(nextShift)
    }

    let raf = 0
    const queue = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    queue()
    window.visualViewport?.addEventListener('resize', queue)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(queue) : null
    if (ro && editPanelEl) ro.observe(editPanelEl)

    onCleanup(() => {
      cancelAnimationFrame(raf)
      window.visualViewport?.removeEventListener('resize', queue)
      ro?.disconnect()
    })
  })

  const copy = createMemo(() => {
    const inp = props.store.input()
    const l = layout()
    const base = phoneCopy(inp, l, props.store.isExample())
    const ro = liveReadout()
    if (ro && props.playing && !l.isEmpty && l.scale === 'income') {
      const s = ro.stepped
      if (s.isShort) {
        return { ...base, tone: 'short' as const, alpha: s.alpha }
      }
      return {
        claim: `${s.standingCount} still standing`,
        sub:
          inp.display === 'shares'
            ? base.sub
            : formatPhoneKeptSub(s.remainingMoney, l.income, inp, l.lead, props.store.isExample()),
        tone: 'kept' as const,
        alpha: s.alpha,
      }
    }
    return { ...base, alpha: 1 }
  })
  const compactClaim = () => copy().claim.length > 17

  const editTitle = () => {
    const g = activeGroup()
    return g ? g.label : 'Income'
  }

  const editSubtitle = () => {
    const g = activeGroup()
    if (!g) return undefined
    const row = props.store.primaryLayout().rows.find((r) => r.key === g.key)
    const count = row ? row.tokens : 0
    return `${count} of 100`
  }

  const editStatusLine = createMemo(() => {
    if (props.store.isExample()) return 'Example card'
    const l = props.store.primaryLayout()
    const c = props.store.input().currency
    if (l.isEmpty) return '100 blank coins'
    if (l.scale !== 'income') return `${formatMoneyWhole(l.spent[l.lead], c)} spent`
    const left = l.kept[l.lead]
    if (left < 0) return `${formatMoneyWhole(Math.abs(left), c)} short`
    return `${formatMoneyWhole(left, c)} left`
  })

  const handleColumnClick = (e: MouseEvent) => {
    if (sheet() === 'edit') {
      const target = e.target as HTMLElement | null
      if (!target?.closest('canvas, button')) {
        setSheet(null)
      }
    }
  }

  return (
    <div class={styles.mobileShell} data-test-id="where-it-went-mobile">
      <div
        ref={columnEl}
        class={styles.mobileColumn}
        style={{ transform: shiftY() !== 0 ? `translateY(${shiftY()}px)` : undefined }}
        on:click={handleColumnClick}
      >
        <header class={styles.mobileHeader}>
          <a href="/" class={styles.mobileMarkLink} aria-label="Open Token Circles app">
            <LogoMark size={24} />
          </a>
          <Show when={props.shell} fallback={<h1 class={styles.mobileTitle}>Where It Went</h1>}>
            <CardSwitch
              active={WHERE_IT_WENT}
              compact
              onNavigate={(r) => props.shell?.navigate(r)}
              onPreload={(r) => props.shell?.preload(r)}
            />
          </Show>
          <button
            ref={optionsBtnEl}
            type="button"
            class={styles.mobileIconBtn}
            data-test-id="wiw-options-btn"
            aria-label="Card options"
            aria-haspopup="dialog"
            onClick={() => {
              returnKey = 'options'
              setToggleLit(null)
              setSheet('options')
            }}
          >
            <DeckGlyph name="sliders" size={24} />
          </button>
        </header>

        <main class={styles.mobileMain}>
          <div class={styles.mobileClaimBlock}>
            <p
              class={styles.mobileClaim}
              classList={{
                [styles.mobileClaimCompact]: compactClaim(),
                [styles.mobileClaimKept]: copy().tone === 'kept',
                [styles.mobileClaimShort]: copy().tone === 'short',
              }}
              style={{ opacity: props.playing ? copy().alpha : undefined }}
              data-test-id="wiw-claim"
            >
              {copy().claim}
            </p>
            <p
              class={styles.mobileSub}
              style={{
                opacity:
                  props.playing && props.store.input().display === 'amounts'
                    ? copy().alpha
                    : undefined,
              }}
              data-test-id="wiw-sub"
            >
              {copy().sub}
            </p>
          </div>

          <div class={styles.mobileStageArea}>
            <div class={styles.mobileTrayWrap}>
              <Stage
                store={props.store}
                view="tray"
                lit={lit()}
                onPickCell={handlePickCell}
                onShownLayout={(l) => setShownLayout(l)}
                onFrameReadout={(ro) => setLiveReadout(ro)}
                playing={props.playing}
                setPlaying={props.setPlaying}
                reducedMotion={props.reducedMotion}
                setReducedMotion={props.setReducedMotion}
                onBind={(handle) => {
                  stageHandle = handle
                }}
              />
            </div>

            <KeyGrid
              store={props.store}
              layout={layout()}
              liveReadout={props.playing ? liveReadout() : null}
              toggleLit={toggleLit()}
              activeGroupKey={activeGroupKey()}
              onEditGroup={(idx, key) => {
                openEditPage(idx + 1, key)
              }}
              onEditIncome={() => {
                openEditPage(0, 'income')
              }}
              onOpenAdd={() => {
                returnKey = 'add'
                setToggleLit(null)
                setSheet('add')
              }}
              onToggleLit={handleToggleLit}
              onKeyRowRef={(key, el) => {
                if (el) keyRowRefs.set(key, el)
                else keyRowRefs.delete(key)
              }}
            />

            <Show when={props.shell && buildKeptHandoff(props.store)}>
              {(h) => {
                const alreadyIn = () => Boolean(props.shell?.hasKeptInJar(h().id))
                const label = () =>
                  alreadyIn()
                    ? 'In the jar'
                    : props.store.input().display === 'shares'
                      ? 'Put Kept in the jar'
                      : `Put ${formatMoneyWhole(h().cents, h().currency)} in the jar`
                return (
                  <button
                    type="button"
                    class={styles.keptHandoffBtn}
                    data-test-id="wiw-put-in-jar"
                    onClick={() => props.shell?.sendKeptToJar(h())}
                  >
                    {label()}
                  </button>
                )
              }}
            </Show>
          </div>
        </main>

        <div class={styles.mobileShareBar}>
          <button
            ref={shareBtnEl}
            type="button"
            class={styles.mobileShareBtn}
            data-test-id="wiw-share-btn"
            aria-haspopup="dialog"
            onClick={() => {
              if (props.store.primaryLayout().isEmpty) {
                openEditPage(0, 'share')
              } else {
                returnKey = 'share'
                setToggleLit(null)
                setSheet('share')
              }
            }}
          >
            {props.store.primaryLayout().isEmpty ? 'Add income' : 'Share card'}
          </button>
        </div>
      </div>

      {/* 1. Edit bottom sheet (always mounted for synchronous iOS keyboard focus; scrim-less) */}
      <BottomSheet
        open={sheet() === 'edit'}
        title={editTitle()}
        subtitle={editSubtitle()}
        testId="wiw-edit-sheet"
        scrim={false}
        keepMounted
        compact
        returnTo={resolveReturnEl}
        panelRef={(el) => {
          editPanelEl = el
        }}
        onClose={() => setSheet(null)}
        footer={
          <div class={styles.editSheetFooter}>
            <button
              type="button"
              class={deck.btnSecondary}
              data-test-id="wiw-back"
              disabled={editPage() <= 0}
              onClick={() => {
                stepEdit(-1)
              }}
            >
              Back
            </button>
            <button
              type="button"
              class={deck.btnSecondary}
              data-test-id="wiw-next"
              disabled={editPage() >= groups().length}
              onClick={() => {
                stepEdit(1)
              }}
            >
              Next
            </button>
            <span class={styles.editSheetStatus}>{editStatusLine()}</span>
            <button
              type="button"
              class={deck.btnPrimary}
              data-test-id="wiw-done"
              onClick={() => setSheet(null)}
            >
              Done
            </button>
          </div>
        }
      >
        <div style={{ display: editPage() === 0 ? 'block' : 'none' }}>
          <IncomeRow
            store={props.store}
            compact
            inputRef={(el) => {
              incomeInputEl = el
            }}
            onEnter={() => {
              stepEdit(1)
            }}
          />
        </div>
        <Index each={groups()}>
          {(group, idx) => (
            <GroupEditor
              store={props.store}
              group={group()}
              active={editPage() === idx + 1}
              compact
              expandedItems={editing.expandedItems()}
              onToggleItem={editing.toggleSubItem}
              onOpenItem={editing.openSubItem}
              onFieldRef={(el) => {
                editing.setFieldRef(idx, el)
              }}
              onEnterNext={handleEnterNext}
            />
          )}
        </Index>
      </BottomSheet>

      {/* 2. Add group bottom sheet */}
      <BottomSheet
        open={sheet() === 'add'}
        title="Add group"
        testId="wiw-add-sheet"
        returnTo={resolveReturnEl}
        onClose={() => setSheet(null)}
      >
        <AddGroupList
          store={props.store}
          layout={props.store.primaryLayout()}
          onPickGroup={(idx, itemKey) => {
            const gKey = groups()[idx]?.key ?? 'add'
            openEditPage(idx + 1, gKey, itemKey)
          }}
        />
      </BottomSheet>

      {/* 3. Options bottom sheet */}
      <BottomSheet
        open={sheet() === 'options'}
        title="Card options"
        testId="wiw-options-sheet"
        returnTo={resolveReturnEl}
        onClose={() => setSheet(null)}
      >
        <OptionsSheet
          store={props.store}
          look={props.look}
          onBeforeLookReveal={(next) => stageHandle?.redrawLook(next)}
          playing={props.playing}
          reducedMotion={props.reducedMotion}
          onTogglePlay={() => stageHandle?.togglePlay()}
          onClose={() => setSheet(null)}
        />
      </BottomSheet>

      {/* 4. Share bottom sheet */}
      <BottomSheet
        open={sheet() === 'share'}
        title="Share card"
        testId="wiw-share-sheet"
        returnTo={resolveReturnEl}
        onClose={() => setSheet(null)}
      >
        <Show when={stageHandle}>
          {(handle) => (
            <ShareSheet
              store={props.store}
              getRenderer={() => handle().getRenderer()}
              ensureReady={() => handle().ensureReady()}
            />
          )}
        </Show>
      </BottomSheet>
    </div>
  )
}
