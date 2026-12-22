import { createUniqueId, For, Show } from 'solid-js'
import { CARD_PALETTES, METAL_KEPT, mixHex, scaleHex } from './tones'
import type { TokenFaceSpec } from './faces'
import type { ThemePolarity } from './model'
import type { Metal } from './tones'

/**
 * Miniature struck metal coin for the phone key, Add sheet, and desktop filled tiles.
 * Uses a single continuous diagonal-gradient rim stroke matching `paintCoin()`.
 */
export function KeyCoin(props: {
  metal: Metal | 'empty'
  theme: ThemePolarity
  face?: TokenFaceSpec
  size?: number
  class?: string
}) {
  const size = () => props.size ?? 20
  const gradId = `wiw-coin-${createUniqueId()}`

  const colors = () => {
    if (props.metal === 'empty') return null
    const pal = CARD_PALETTES[props.theme]
    const base = pal.metals[props.metal]
    const ink = pal.inks[props.metal]
    return {
      base,
      ink,
      lit: mixHex(base, '#FFFFFF', 0.35),
      shade: scaleHex(base, 0.62),
    }
  }

  return (
    <svg
      class={props.class}
      width={size()}
      height={size()}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <Show
        when={colors()}
        fallback={<circle cx="12" cy="12" r="10.2" stroke="var(--border)" stroke-width="1.4" />}
      >
        {(c) => (
          <>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color={c().lit} />
                <stop offset="50%" stop-color={c().base} />
                <stop offset="100%" stop-color={c().shade} />
              </linearGradient>
            </defs>
            <circle cx="12" cy="12" r="11" fill={c().base} />
            <circle cx="12" cy="12" r="10.4" stroke={`url(#${gradId})`} stroke-width="1.2" />
            <Show when={props.metal === METAL_KEPT}>
              <circle
                cx="12"
                cy="12"
                r="6.2"
                stroke={c().shade}
                stroke-width="1.1"
                stroke-opacity="0.7"
              />
              <circle
                cx="12"
                cy="12"
                r="5.3"
                stroke={c().lit}
                stroke-width="0.9"
                stroke-opacity="0.65"
              />
            </Show>
            <Show when={props.face}>
              {(face) => (
                <g transform="translate(5.28 5.28) scale(0.56)">
                  <Show when={face().fillPath}>
                    <path d={face().fillPath} fill={c().ink} fill-rule="evenodd" />
                  </Show>
                  <Show when={face().strokePath}>
                    <path
                      d={face().strokePath}
                      stroke={c().ink}
                      stroke-width={face().strokeWidth ?? 3}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      fill="none"
                    />
                  </Show>
                  <Show when={face().dots}>
                    <For each={face().dots}>
                      {([x, y, r]) => <circle cx={x} cy={y} r={r} fill={c().ink} />}
                    </For>
                  </Show>
                </g>
              )}
            </Show>
          </>
        )}
      </Show>
    </svg>
  )
}
