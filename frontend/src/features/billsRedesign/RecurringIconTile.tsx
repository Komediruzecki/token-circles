/**
 * Shared theme-aware icon tile and SVG glyph renderer for bills and subscriptions.
 *
 * Uses one consistent flat surface (var(--bg-secondary) with 1px solid var(--border)) across
 * Orbit satellites, Calendar mini-tiles, List rows, and Detail drawers. Monochrome brands
 * inherit var(--text-primary) in both Orbit Dark and Dawn Light; chromatic brands switch
 * cleanly between contrast-verified darkColor and lightColor tokens via CSS custom properties.
 */
import { matchBrand } from '../subscriptionBrands'
import styles from './RecurringIconTile.module.css'
import type { JSX } from 'solid-js'

export interface RecurringIconItem {
  name: string
  type?: string | null
  autopay?: boolean | number | null
  category_name?: string | null
}

export interface RecurringIconTileProps {
  item: RecurringIconItem
  size?: 'mini' | 'sm' | 'lg'
  paid?: boolean
  title?: string
  testId?: string
}

/** Semantic monochrome line icon for non-branded utilities and regular bills. */
function BillFallbackGlyph(props: {
  name: string
  autopay?: boolean | number | null
}): JSX.Element {
  const lower = props.name.toLowerCase()
  if (/fiber|internet|wifi|broadband|telecom|mobile|phone/.test(lower)) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M5 12.5a10 10 0 0114 0M8.5 16a5.5 5.5 0 017 0" />
        <circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (/power|electric|energy|hydro|gas/.test(lower)) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M13 2.5L4.5 13.5h6.5l-1 8 8.5-11h-6.5l1-8z" />
      </svg>
    )
  }
  if (/water|municipal|sewer/.test(lower)) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3.2C8.5 8 6 11.4 6 14.5a6 6 0 0012 0c0-3.1-2.5-6.5-6-11.3z" />
      </svg>
    )
  }
  if (/gym|fitness|club|sport|yoga/.test(lower)) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M6.5 8v8M17.5 8v8M4 10v4M20 10v4M6.5 12h11" />
      </svg>
    )
  }
  if (/rent|mortgage|housing|hoa|lease/.test(lower)) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5.5 9.5V20h13V9.5" />
      </svg>
    )
  }
  if (props.autopay) {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M4 4v5h5M20 20v-5h-5" />
        <path d="M20 9A8 8 0 005.6 5.6L4 9M4 15a8 8 0 0014.4 3.4L20 15" />
      </svg>
    )
  }
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.9"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M9 12h6M9 16h6M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z" />
    </svg>
  )
}

export function resolveRecurringIcon(item: RecurringIconItem): {
  tone: 'mono' | 'color'
  darkColor: string
  lightColor: string
  isKnownBrand: boolean
  renderGlyph: () => JSX.Element
} {
  const brand = matchBrand(item.name)
  if (brand.displayName) {
    return {
      tone: brand.tone,
      darkColor: brand.darkColor,
      lightColor: brand.lightColor,
      isKnownBrand: true,
      renderGlyph: () => brand.icon() as JSX.Element,
    }
  }
  if ((item.type || 'bill') === 'subscription') {
    return {
      tone: 'mono',
      darkColor: brand.darkColor,
      lightColor: brand.lightColor,
      isKnownBrand: false,
      renderGlyph: () => brand.icon() as JSX.Element,
    }
  }
  return {
    tone: 'mono',
    darkColor: brand.darkColor,
    lightColor: brand.lightColor,
    isKnownBrand: false,
    renderGlyph: () => <BillFallbackGlyph name={item.name} autopay={item.autopay} />,
  }
}

export function RecurringBrandSvgGlyph(props: {
  item: RecurringIconItem
  size?: number
}): JSX.Element {
  const resolved = () => resolveRecurringIcon(props.item)
  const size = () => props.size ?? 16
  return (
    <g
      class={resolved().tone === 'color' ? styles.glyphColor : styles.glyphMono}
      style={
        resolved().tone === 'color'
          ? {
              '--brand-dark': resolved().darkColor,
              '--brand-light': resolved().lightColor,
            }
          : undefined
      }
    >
      <svg width={size()} height={size()} viewBox="0 0 22 22">
        {resolved().renderGlyph()}
      </svg>
    </g>
  )
}

export default function RecurringIconTile(props: RecurringIconTileProps) {
  const resolved = () => resolveRecurringIcon(props.item)
  const sizeClass = () => {
    const s = props.size ?? 'sm'
    if (s === 'mini') return styles.mini
    if (s === 'lg') return styles.lg
    return styles.sm
  }

  return (
    <span
      class={`${styles.tile} ${sizeClass()}`}
      classList={{
        [styles.tileColor]: resolved().tone === 'color',
        [styles.paid]: props.paid === true,
      }}
      style={
        resolved().tone === 'color'
          ? {
              '--brand-dark': resolved().darkColor,
              '--brand-light': resolved().lightColor,
            }
          : undefined
      }
      data-brand-tone={resolved().tone}
      data-test-id={props.testId}
      title={props.title}
      aria-hidden={props.title ? undefined : 'true'}
    >
      {resolved().renderGlyph()}
    </span>
  )
}
