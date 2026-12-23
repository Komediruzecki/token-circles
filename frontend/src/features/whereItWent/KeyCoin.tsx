import { createUniqueId, For, Show } from 'solid-js'
import { mintChipStops } from '../publicCards/mint/chips'
import { METAL_KEPT } from './tones'
import type { TokenFaceSpec } from './faces'
import type { ThemePolarity } from './model'
import type { Metal } from './tones'

/**
 * Miniature struck PBR-styled metal coin for the phone key, Add sheet, and desktop builder tiles.
 * Shares metallic linear F0 gradient stops and bare-copper Verdigris rims with `publicCards/mint/chips.ts`.
 */
export function KeyCoin(props: {
  metal: Metal | 'empty'
  theme: ThemePolarity
  face?: TokenFaceSpec
  size?: number
  class?: string
}) {
  const size = () => props.size ?? 20
  const uid = createUniqueId()
  const rimGradId = `wiw-rim-${uid}`
  const faceGradId = `wiw-face-${uid}`

  const stops = () => {
    if (props.metal === 'empty') return null
    return mintChipStops(props.metal, props.theme)
  }

  const iconColor = () => {
    const s = stops()
    if (!s) return '#100F0D'
    return props.metal === 4 || props.metal === 8 ? s.iconLit : s.iconDark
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
        when={stops()}
        fallback={<circle cx="12" cy="12" r="10.2" stroke="var(--border)" stroke-width="1.4" />}
      >
        {(s) => (
          <>
            <defs>
              <linearGradient id={rimGradId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color={s().rimLit} />
                <stop offset="48%" stop-color={s().mid} />
                <stop offset="100%" stop-color={s().rimShade} />
              </linearGradient>
              <linearGradient id={faceGradId} x1="0.1" y1="0.05" x2="0.92" y2="0.95">
                <stop offset="0%" stop-color={s().spec} />
                <stop offset="40%" stop-color={s().mid} />
                <stop offset="84%" stop-color={s().deep} />
                <stop offset="100%" stop-color={s().mid} />
              </linearGradient>
            </defs>
            <circle cx="12" cy="12" r="11.2" fill={`url(#${rimGradId})`} />
            <circle cx="12" cy="12" r="9.4" fill={`url(#${faceGradId})`} />
            <circle
              cx="12"
              cy="12"
              r="9.4"
              stroke={s().cavity}
              stroke-opacity="0.55"
              stroke-width="0.7"
            />
            <Show when={props.metal === METAL_KEPT}>
              <circle
                cx="12"
                cy="12"
                r="6.2"
                stroke={s().cavity}
                stroke-width="1.05"
                stroke-opacity="0.7"
              />
              <circle
                cx="12"
                cy="12"
                r="5.35"
                stroke={s().iconLit}
                stroke-width="0.85"
                stroke-opacity="0.6"
              />
            </Show>
            <Show when={props.face}>
              {(face) => (
                <g transform="translate(5.52 5.52) scale(0.54)">
                  <Show when={face().fillPath}>
                    <path d={face().fillPath} fill={iconColor()} fill-rule="evenodd" />
                  </Show>
                  <Show when={face().strokePath}>
                    <path
                      d={face().strokePath}
                      stroke={iconColor()}
                      stroke-width={face().strokeWidth ?? 3}
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      fill="none"
                    />
                  </Show>
                  <Show when={face().dots}>
                    <For each={face().dots}>
                      {([x, y, r]) => <circle cx={x} cy={y} r={r} fill={iconColor()} />}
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
