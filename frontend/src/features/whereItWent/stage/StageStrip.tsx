import { For, Show } from 'solid-js'
import { cardCopy } from '../copy'
import { CARD_PALETTES } from '../tones'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'

/**
 * Compact 56px phone sticky strip shown via IntersectionObserver once the full card preview
 * scrolls above the fold or the mobile editor sheet opens.
 */
export function StageStrip(props: { store: CardStore; visible: boolean; onJumpTop: () => void }) {
  const inp = () => props.store.input()
  const layout = () => props.store.primaryLayout()
  const copy = () => cardCopy(inp(), layout())
  const pal = () => CARD_PALETTES[inp().theme]

  const cellColor = (kind: 'blank' | 'spent' | 'kept' | 'short', rowIndex: number): string => {
    const p = pal()
    if (kind === 'kept') return p.kept
    if (kind === 'short') return p.short
    if (kind === 'blank') return p.blankToken
    const row = layout().rows[rowIndex]
    return p.tones[row?.tone ?? 0]
  }

  return (
    <button
      type="button"
      class={styles.stageStrip}
      classList={{ [styles.stageStripVisible]: props.visible }}
      aria-hidden={!props.visible}
      tabIndex={props.visible ? 0 : -1}
      onClick={props.onJumpTop}
    >
      <svg class={styles.miniTray} viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
        <rect
          x="0.5"
          y="0.5"
          width="39"
          height="39"
          rx="4"
          fill={pal().trayBody}
          stroke={pal().trayBezel}
          stroke-width="1"
        />
        <For each={layout().cells}>
          {(cell) => (
            <circle
              cx={3.8 + cell.col * 3.6}
              cy={3.8 + cell.row * 3.6}
              r="1.35"
              fill={cellColor(cell.kind, cell.rowIndex)}
            />
          )}
        </For>
      </svg>

      <span class={styles.stripText}>
        <span class={styles.stripHeadline}>{copy().leftHeadline}</span>
        <Show when={copy().rightHeadline}>
          <span
            class={styles.stripClaim}
            classList={{
              [styles.stripClaimKept]: copy().rightTone === 'kept',
              [styles.stripClaimShort]: copy().rightTone === 'short',
            }}
          >
            {copy().rightHeadline}
          </span>
        </Show>
      </span>
    </button>
  )
}
