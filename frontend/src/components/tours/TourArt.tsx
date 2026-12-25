/**
 * Pure geometric SVG icons and micro-diagrams for the redesigned Tours & Guides modal.
 * Zero external assets and zero emojis; all strokes and fills derive from theme tokens.
 */
import { Match, Switch } from 'solid-js'
import type { MoneyGuideId } from './tourPathData'

export function BrandOrbitMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.25" stroke="var(--primary)" stroke-width="1.6" opacity="0.7" />
      <circle cx="12" cy="12" r="5" stroke="var(--primary)" stroke-width="1.75" />
      <circle cx="18.6" cy="5.8" r="2.1" fill="var(--primary)" />
    </svg>
  )
}

export function CheckMarkIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 8.2L6.6 11.3L12.8 5"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12h14m-5-5l5 5-5 5"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export function MasterCrestIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6" opacity="0.55" />
      <circle cx="12" cy="12" r="5.5" stroke="currentColor" stroke-width="1.75" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
      <circle cx="18.3" cy="6.4" r="1.4" fill="currentColor" />
    </svg>
  )
}

export function TourNodeIcon(props: { readonly id: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <Switch fallback={<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="1.75" />}>
        <Match when={props.id === 'dashboard'}>
          <rect
            x="4"
            y="4"
            width="6.5"
            height="6.5"
            rx="1.5"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <rect
            x="13.5"
            y="4"
            width="6.5"
            height="6.5"
            rx="1.5"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <rect
            x="4"
            y="13.5"
            width="6.5"
            height="6.5"
            rx="1.5"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <rect
            x="13.5"
            y="13.5"
            width="6.5"
            height="6.5"
            rx="1.5"
            stroke="currentColor"
            stroke-width="1.75"
          />
        </Match>
        <Match when={props.id === 'accounts'}>
          <rect
            x="3.5"
            y="5.5"
            width="17"
            height="13"
            rx="2.5"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <path d="M3.5 10h17" stroke="currentColor" stroke-width="1.75" />
          <circle cx="8" cy="14.5" r="1.1" fill="currentColor" />
        </Match>
        <Match when={props.id === 'transactions'}>
          <path
            d="M6 8.5h12m0 0l-3.2-3.2M18 8.5l-3.2 3.2M18 15.5H6m0 0l3.2-3.2M6 15.5l3.2 3.2"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.id === 'import'}>
          <path
            d="M12 4.5v10m0 0l-3.5-3.5M12 14.5l3.5-3.5M5 17.5v1a1.5 1.5 0 001.5 1.5h11a1.5 1.5 0 001.5-1.5v-1"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.id === 'categories'}>
          <path
            d="M4.5 11.2V5.5a1 1 0 011-1h5.7a1.5 1.5 0 011.06.44l7.2 7.2a1.5 1.5 0 010 2.12l-5.2 5.2a1.5 1.5 0 01-2.12 0l-7.2-7.2a1.5 1.5 0 01-.44-1.06z"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linejoin="round"
          />
          <circle cx="8.7" cy="8.7" r="1.2" fill="currentColor" />
        </Match>
        <Match when={props.id === 'budgets'}>
          <path
            d="M12 4.5A7.5 7.5 0 1019.5 12H12V4.5z"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linejoin="round"
          />
          <path
            d="M14.5 4.8A7.5 7.5 0 0119.2 9.5H14.5V4.8z"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.id === 'bills'}>
          <rect
            x="4.5"
            y="5.5"
            width="15"
            height="14"
            rx="2"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <path
            d="M8.5 3.5v3M15.5 3.5v3M4.5 10h15M8.5 14h3M8.5 17h7"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
        </Match>
        <Match when={props.id === 'counterparties'}>
          <circle cx="9.2" cy="9" r="3" stroke="currentColor" stroke-width="1.75" />
          <path
            d="M4.2 18.5c.6-2.7 2.5-4.2 5-4.2s4.4 1.5 5 4.2"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
          <circle cx="16.2" cy="9.6" r="2.2" stroke="currentColor" stroke-width="1.6" />
          <path
            d="M15.8 14.3c1.9.3 3.4 1.6 3.9 4"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </Match>
        <Match when={props.id === 'goals'}>
          <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.75" />
          <circle cx="12" cy="12" r="4.3" stroke="currentColor" stroke-width="1.75" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" />
        </Match>
        <Match when={props.id === 'loans'}>
          <path
            d="M4.5 18.5h15M6.5 15.5V10m4 5.5V8m4 7.5v-4.5m3.5 4.5V6.5"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
          <path
            d="M6.5 7l11.5 5.5"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-dasharray="2 2.5"
            stroke-linecap="round"
          />
        </Match>
        <Match when={props.id === 'portfolio'}>
          <path
            d="M4.5 17.5l4.8-5.2 3.6 2.8 6.6-8.1"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <path
            d="M15.5 7h4v4"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.id === 'analytics'}>
          <path
            d="M5 19V13M10 19V9M15 19v-7M20 19V6"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </Match>
        <Match when={props.id === 'progress'}>
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.6" opacity="0.5" />
          <circle cx="12" cy="12" r="5" stroke="currentColor" stroke-width="1.75" />
          <circle cx="17.8" cy="6.8" r="1.7" fill="currentColor" />
        </Match>
        <Match when={props.id === 'retirement'}>
          <path
            d="M4.5 16.5h15M7 16.5a5 5 0 0110 0M12 5v2.5M6.8 8.3l1.7 1.7M17.2 8.3l-1.7 1.7"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
        </Match>
        <Match when={props.id === 'calculators'}>
          <rect
            x="5.5"
            y="3.5"
            width="13"
            height="17"
            rx="2"
            stroke="currentColor"
            stroke-width="1.75"
          />
          <rect
            x="8.2"
            y="6.2"
            width="7.6"
            height="3.2"
            rx="0.8"
            stroke="currentColor"
            stroke-width="1.5"
          />
          <circle cx="9.2" cy="12.8" r="1" fill="currentColor" />
          <circle cx="12" cy="12.8" r="1" fill="currentColor" />
          <circle cx="14.8" cy="12.8" r="1" fill="currentColor" />
          <circle cx="9.2" cy="16.2" r="1" fill="currentColor" />
          <circle cx="12" cy="16.2" r="1" fill="currentColor" />
          <circle cx="14.8" cy="16.2" r="1" fill="currentColor" />
        </Match>
        <Match when={props.id === 'settings'}>
          <circle cx="12" cy="12" r="3.1" stroke="currentColor" stroke-width="1.75" />
          <path
            d="M12 4v2.1M12 17.9V20M4 12h2.1M17.9 12H20M6.3 6.3l1.5 1.5M16.2 16.2l1.5 1.5M17.7 6.3l-1.5 1.5M7.8 16.2l-1.5 1.5"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
        </Match>
      </Switch>
    </svg>
  )
}

/**
 * Bespoke geometric SVG micro-diagrams for Money Basics cards.
 * Full wide recessed diagram on desktop; crisp compact emblem on mobile.
 */
export function MoneyBasicsDiagram(props: {
  readonly id: MoneyGuideId
  readonly compact?: boolean
}) {
  return (
    <Switch>
      <Match when={props.compact}>
        <svg width="36" height="36" viewBox="0 0 44 44" fill="none" aria-hidden="true">
          <Switch>
            <Match when={props.id === 'net-worth'}>
              <defs>
                <radialGradient id="mb-nw-assets-sm" cx="38%" cy="35%" r="68%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.42" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.14" />
                </radialGradient>
                <radialGradient id="mb-nw-liab-sm" cx="62%" cy="35%" r="68%">
                  <stop offset="0%" stop-color="var(--expense)" stop-opacity="0.4" />
                  <stop offset="100%" stop-color="var(--expense)" stop-opacity="0.12" />
                </radialGradient>
              </defs>
              <circle
                cx="16.5"
                cy="20"
                r="9.5"
                fill="url(#mb-nw-assets-sm)"
                stroke="var(--primary)"
                stroke-width="1.5"
              />
              <circle
                cx="27.5"
                cy="20"
                r="9.5"
                fill="url(#mb-nw-liab-sm)"
                stroke="var(--expense)"
                stroke-width="1.5"
              />
              <line
                x1="11"
                y1="33.5"
                x2="33"
                y2="33.5"
                stroke="var(--border-floating)"
                stroke-width="1.3"
                stroke-linecap="round"
              />
              <polygon
                points="22,33.5 19.5,37.2 24.5,37.2"
                fill="var(--border-floating)"
                opacity="0.85"
              />
            </Match>
            <Match when={props.id === 'budgets'}>
              <defs>
                <clipPath id="mb-bud-bar-sm">
                  <rect x="5" y="18" width="34" height="9" rx="3" />
                </clipPath>
              </defs>
              <path
                d="M5 14.5V13h34v1.5"
                stroke="var(--border-floating)"
                stroke-width="1.1"
                opacity="0.7"
              />
              <g clip-path="url(#mb-bud-bar-sm)">
                <rect x="5" y="18" width="16.5" height="9" fill="var(--primary)" />
                <rect
                  x="22.8"
                  y="18"
                  width="8.4"
                  height="9"
                  fill="color-mix(in srgb, var(--primary) 42%, var(--income))"
                />
                <rect x="32.5" y="18" width="6.5" height="9" fill="var(--accent-warm)" />
              </g>
            </Match>
            <Match when={props.id === 'emergency-fund'}>
              <defs>
                <radialGradient id="mb-ef-core-sm" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.4" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.1" />
                </radialGradient>
              </defs>
              <circle cx="22" cy="22" r="15.5" stroke="var(--ring-track)" stroke-width="1.25" />
              <circle
                cx="22"
                cy="22"
                r="10.5"
                fill="var(--primary)"
                fill-opacity="0.08"
                stroke="var(--primary)"
                stroke-width="1.4"
                stroke-opacity="0.62"
              />
              <circle
                cx="22"
                cy="22"
                r="5.5"
                fill="url(#mb-ef-core-sm)"
                stroke="var(--primary)"
                stroke-width="1.75"
              />
              <circle cx="22" cy="22" r="1.4" fill="var(--primary)" />
            </Match>
            <Match when={props.id === 'loans'}>
              <defs>
                <linearGradient id="mb-loans-area-sm" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.02" />
                </linearGradient>
              </defs>
              <path d="M7 12c11 0 21 5 30 21H7V12z" fill="url(#mb-loans-area-sm)" />
              <path
                d="M7 12c11 0 21 5 30 21"
                stroke="var(--primary)"
                stroke-width="1.8"
                stroke-linecap="round"
              />
              <path
                d="M7 12c8 2 14 9 19 21"
                stroke="color-mix(in srgb, var(--primary) 42%, var(--income))"
                stroke-width="1.5"
                stroke-dasharray="3 2.2"
                stroke-linecap="round"
              />
              <path
                d="M7 10v23.5h31"
                stroke="var(--border-floating)"
                stroke-width="1.1"
                opacity="0.65"
              />
            </Match>
            <Match when={props.id === 'investments'}>
              {/* Top-left: Stocks & ETFs */}
              <path
                d="M11.6 27.6 A 12 12 0 0 1 21.2 10.0"
                stroke="var(--primary)"
                stroke-width="5"
                stroke-linecap="butt"
              />
              {/* Top-right: Real Estate */}
              <path
                d="M22.8 10.0 A 12 12 0 0 1 33.7 24.7"
                stroke="color-mix(in srgb, var(--primary) 42%, var(--income))"
                stroke-width="5"
                stroke-linecap="butt"
              />
              {/* Bottom-right: Gold & Metals */}
              <path
                d="M33.2 26.2 A 12 12 0 0 1 23.0 34.0"
                stroke="var(--accent-warm)"
                stroke-width="5"
                stroke-linecap="butt"
              />
              {/* Bottom-left: Cash & Bonds */}
              <path
                d="M21.4 34.0 A 12 12 0 0 1 12.2 28.9"
                stroke="color-mix(in srgb, var(--text-secondary) 75%, var(--ring-track))"
                stroke-width="5"
                stroke-linecap="butt"
              />
            </Match>
            <Match when={props.id === 'seven-circles'}>
              <circle cx="22" cy="22" r="15.5" stroke="var(--ring-track)" stroke-width="1.1" />
              <circle cx="22" cy="22" r="12.5" stroke="var(--ring-track)" stroke-width="1.1" />
              <circle cx="22" cy="22" r="9.5" stroke="var(--ring-track)" stroke-width="1.1" />
              <circle
                cx="22"
                cy="22"
                r="6.5"
                stroke="var(--primary)"
                stroke-width="1.15"
                opacity="0.6"
              />
              <circle
                cx="22"
                cy="22"
                r="3.5"
                stroke="var(--primary)"
                stroke-width="1.25"
                opacity="0.85"
              />
              <path
                d="M22 6.5 A 15.5 15.5 0 0 1 33.0 33.0"
                stroke="var(--accent-warm)"
                stroke-width="2.1"
                stroke-linecap="round"
              />
              <circle cx="33.0" cy="33.0" r="1.9" fill="var(--accent-warm)" />
            </Match>
          </Switch>
        </svg>
      </Match>
      <Match when={!props.compact}>
        <svg viewBox="0 0 240 104" fill="none" width="100%" height="104" aria-hidden="true">
          <Switch>
            <Match when={props.id === 'net-worth'}>
              <defs>
                <radialGradient id="mb-nw-assets" cx="38%" cy="35%" r="68%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.38" />
                  <stop offset="65%" stop-color="var(--primary)" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.12" />
                </radialGradient>
                <radialGradient id="mb-nw-liab" cx="62%" cy="35%" r="68%">
                  <stop offset="0%" stop-color="var(--expense)" stop-opacity="0.36" />
                  <stop offset="65%" stop-color="var(--expense)" stop-opacity="0.2" />
                  <stop offset="100%" stop-color="var(--expense)" stop-opacity="0.1" />
                </radialGradient>
                <radialGradient id="mb-nw-glow" cx="50%" cy="44%" r="48%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.1" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0" />
                </radialGradient>
              </defs>
              <ellipse cx="120" cy="46" rx="88" ry="42" fill="url(#mb-nw-glow)" />
              <circle
                cx="92"
                cy="45"
                r="32"
                fill="url(#mb-nw-assets)"
                stroke="var(--primary)"
                stroke-width="1.65"
              />
              <circle
                cx="148"
                cy="45"
                r="32"
                fill="url(#mb-nw-liab)"
                stroke="var(--expense)"
                stroke-width="1.65"
              />
              <text
                x="88"
                y="48.5"
                text-anchor="middle"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                Assets
              </text>
              <text
                x="152"
                y="48.5"
                text-anchor="middle"
                fill="var(--expense-text)"
                font-size="9.5"
                font-weight="600"
              >
                Liabilities
              </text>
              <line
                x1="64"
                y1="85.5"
                x2="176"
                y2="85.5"
                stroke="var(--border-floating)"
                stroke-width="1.25"
                stroke-linecap="round"
                opacity="0.85"
              />
              <polygon
                points="120,86 115.5,93.5 124.5,93.5"
                fill="var(--primary)"
                fill-opacity="0.28"
                stroke="var(--border-floating)"
                stroke-width="1.15"
                stroke-linejoin="round"
              />
            </Match>
            <Match when={props.id === 'budgets'}>
              <defs>
                <clipPath id="mb-bud-bar">
                  <rect x="26" y="40" width="188" height="19" rx="5" />
                </clipPath>
                <linearGradient id="mb-bud-needs" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--primary)" />
                  <stop offset="100%" stop-color="color-mix(in srgb, var(--primary) 72%, #000)" />
                </linearGradient>
                <linearGradient id="mb-bud-plans" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stop-color="color-mix(in srgb, var(--primary) 38%, var(--income))"
                  />
                  <stop
                    offset="100%"
                    stop-color="color-mix(in srgb, var(--primary) 54%, var(--income))"
                  />
                </linearGradient>
                <linearGradient id="mb-bud-savings" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--accent-warm)" />
                  <stop offset="100%" stop-color="var(--warning)" />
                </linearGradient>
              </defs>
              <text
                x="120"
                y="24"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                Income
              </text>
              <path
                d="M26 35V31.5H214V35"
                stroke="var(--border-floating)"
                stroke-width="1.05"
                opacity="0.65"
              />
              <g clip-path="url(#mb-bud-bar)">
                <rect x="26" y="40" width="91" height="19" fill="url(#mb-bud-needs)" />
                <rect x="119.5" y="40" width="48" height="19" fill="url(#mb-bud-plans)" />
                <rect x="170" y="40" width="44" height="19" fill="url(#mb-bud-savings)" />
                <line
                  x1="26"
                  y1="40.8"
                  x2="214"
                  y2="40.8"
                  stroke="#ffffff"
                  stroke-opacity="0.18"
                  stroke-width="1"
                />
              </g>
              <text
                x="71.5"
                y="76"
                text-anchor="middle"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                Needs
              </text>
              <text
                x="143.5"
                y="76"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="600"
              >
                Plans
              </text>
              <text
                x="192"
                y="76"
                text-anchor="middle"
                fill="var(--warning-text)"
                font-size="10"
                font-weight="600"
              >
                Savings
              </text>
            </Match>
            <Match when={props.id === 'emergency-fund'}>
              <defs>
                <radialGradient id="mb-ef-core" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.38" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.12" />
                </radialGradient>
                <radialGradient id="mb-ef-mid" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.16" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.04" />
                </radialGradient>
              </defs>
              {/* Concentric rings centered at (98, 52) with r = 39, 27, 15 */}
              <circle
                cx="98"
                cy="52"
                r="39"
                fill="var(--primary)"
                fill-opacity="0.03"
                stroke="var(--ring-track)"
                stroke-width="1.3"
              />
              <circle
                cx="98"
                cy="52"
                r="27"
                fill="url(#mb-ef-mid)"
                stroke="var(--primary)"
                stroke-width="1.5"
                stroke-opacity="0.58"
              />
              <circle
                cx="98"
                cy="52"
                r="15"
                fill="url(#mb-ef-core)"
                stroke="var(--primary)"
                stroke-width="1.9"
              />
              <circle cx="98" cy="52" r="2.2" fill="var(--primary)" />

              {/* Mathematically aligned horizontal leaders anchored on each exact ring circumference */}
              <line
                x1="107"
                y1="40"
                x2="152"
                y2="40"
                stroke="var(--primary)"
                stroke-width="1"
                stroke-opacity="0.7"
              />
              <circle cx="107" cy="40" r="2.3" fill="var(--primary)" />
              <text
                x="157"
                y="43.5"
                text-anchor="start"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                1m
              </text>

              <line
                x1="124.7"
                y1="56"
                x2="152"
                y2="56"
                stroke="var(--primary)"
                stroke-width="1"
                stroke-opacity="0.5"
              />
              <circle cx="124.7" cy="56" r="2.2" fill="var(--primary)" fill-opacity="0.78" />
              <text
                x="157"
                y="59.5"
                text-anchor="start"
                fill="var(--text)"
                font-size="10"
                font-weight="500"
              >
                3m
              </text>

              <line
                x1="131.5"
                y1="72"
                x2="152"
                y2="72"
                stroke="var(--border-floating)"
                stroke-width="1"
                stroke-opacity="0.7"
              />
              <circle cx="131.5" cy="72" r="2.1" fill="var(--border-floating)" />
              <text
                x="157"
                y="75.5"
                text-anchor="start"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                6m
              </text>
            </Match>
            <Match when={props.id === 'loans'}>
              <defs>
                <linearGradient id="mb-loans-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.02" />
                </linearGradient>
                <linearGradient id="mb-loans-saved" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.05" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.24" />
                </linearGradient>
              </defs>
              {/* Shaded area under Standard curve + highlighted wedge saved by Extra pay */}
              <path d="M26 22 C 92 22, 162 36, 208 84 L 26 84 Z" fill="url(#mb-loans-area)" />
              <path
                d="M26 22 C 92 22, 162 36, 208 84 L 158 84 C 124 45, 78 26, 26 22 Z"
                fill="url(#mb-loans-saved)"
              />
              <path
                d="M26 16V84H214"
                stroke="var(--border-floating)"
                stroke-width="1.15"
                opacity="0.55"
              />
              <path
                d="M26 22 C 92 22, 162 36, 208 84"
                stroke="var(--primary)"
                stroke-width="2"
                stroke-linecap="round"
              />
              <path
                d="M26 22 C 78 26, 124 45, 158 84"
                stroke="color-mix(in srgb, var(--primary) 42%, var(--income))"
                stroke-width="1.85"
                stroke-dasharray="4 3"
                stroke-linecap="round"
              />
              <circle
                cx="158"
                cy="84"
                r="2.6"
                fill="color-mix(in srgb, var(--primary) 42%, var(--income))"
              />
              <circle cx="208" cy="84" r="2.3" fill="var(--primary)" opacity="0.75" />
              <text
                x="176"
                y="34"
                text-anchor="middle"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                Standard
              </text>
              <text
                x="96"
                y="68"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                Extra pay
              </text>
            </Match>
            <Match when={props.id === 'investments'}>
              {/* Subtle inner orbital guide ring */}
              <circle
                cx="120"
                cy="52"
                r="18.5"
                stroke="var(--border)"
                stroke-width="1"
                opacity="0.65"
              />
              {/* Top-Left (241 deg -> 357 deg): Stocks & ETFs */}
              <path
                d="M97.26 64.60 A 26 26 0 0 1 118.64 26.04"
                stroke="var(--primary)"
                stroke-width="10.5"
                stroke-linecap="butt"
              />
              {/* Top-Right (3 deg -> 103 deg): Real Estate */}
              <path
                d="M121.36 26.04 A 26 26 0 0 1 145.33 57.85"
                stroke="color-mix(in srgb, var(--primary) 42%, var(--income))"
                stroke-width="10.5"
                stroke-linecap="butt"
              />
              {/* Bottom-Right (109 deg -> 175 deg): Gold & Metals */}
              <path
                d="M144.58 60.46 A 26 26 0 0 1 122.27 77.90"
                stroke="var(--accent-warm)"
                stroke-width="10.5"
                stroke-linecap="butt"
              />
              {/* Bottom-Left (181 deg -> 235 deg): Cash & Bonds */}
              <path
                d="M119.55 78.00 A 26 26 0 0 1 98.70 66.91"
                stroke="color-mix(in srgb, var(--text-secondary) 75%, var(--ring-track))"
                stroke-width="10.5"
                stroke-linecap="butt"
              />

              {/* Quadrant labels with matching color dots */}
              <circle cx="85" cy="25.5" r="2.6" fill="var(--primary)" />
              <text
                x="79"
                y="29"
                text-anchor="end"
                fill="var(--text-secondary)"
                font-size="9.5"
                font-weight="500"
              >
                Stocks &amp; ETFs
              </text>

              <circle
                cx="155"
                cy="25.5"
                r="2.6"
                fill="color-mix(in srgb, var(--primary) 42%, var(--income))"
              />
              <text
                x="161"
                y="29"
                text-anchor="start"
                fill="var(--text-secondary)"
                font-size="9.5"
                font-weight="500"
              >
                Real Estate
              </text>

              <circle
                cx="85"
                cy="78.5"
                r="2.6"
                fill="color-mix(in srgb, var(--text-secondary) 75%, var(--ring-track))"
              />
              <text
                x="79"
                y="82"
                text-anchor="end"
                fill="var(--text-secondary)"
                font-size="9.5"
                font-weight="500"
              >
                Cash &amp; Bonds
              </text>

              <circle cx="155" cy="78.5" r="2.6" fill="var(--accent-warm)" />
              <text
                x="161"
                y="82"
                text-anchor="start"
                fill="var(--text-secondary)"
                font-size="9.5"
                font-weight="500"
              >
                Gold &amp; Metals
              </text>
            </Match>
            <Match when={props.id === 'seven-circles'}>
              <defs>
                <radialGradient id="mb-7c-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.16" />
                  <stop offset="65%" stop-color="var(--primary)" stop-opacity="0.03" />
                  <stop offset="100%" stop-color="var(--primary)" stop-opacity="0" />
                </radialGradient>
              </defs>
              <circle cx="120" cy="52" r="40" fill="url(#mb-7c-glow)" />
              {/* Seven evenly spaced observatory rings (step = 5.5px) */}
              <circle
                cx="120"
                cy="52"
                r="39"
                stroke="var(--ring-track)"
                stroke-width="1.1"
                opacity="0.85"
              />
              <circle
                cx="120"
                cy="52"
                r="33.5"
                stroke="var(--ring-track)"
                stroke-width="1.1"
                opacity="0.85"
              />
              <circle
                cx="120"
                cy="52"
                r="28"
                stroke="var(--ring-track)"
                stroke-width="1.1"
                opacity="0.85"
              />
              <circle
                cx="120"
                cy="52"
                r="22.5"
                stroke="var(--ring-track)"
                stroke-width="1.1"
                opacity="0.9"
              />
              <circle
                cx="120"
                cy="52"
                r="17"
                stroke="var(--primary)"
                stroke-width="1.15"
                opacity="0.45"
              />
              <circle
                cx="120"
                cy="52"
                r="11.5"
                stroke="var(--primary)"
                stroke-width="1.2"
                opacity="0.65"
              />
              <circle
                cx="120"
                cy="52"
                r="6"
                stroke="var(--primary)"
                stroke-width="1.3"
                opacity="0.88"
              />
              {/* Luminous warm-gold progress arc sweeping the outermost ring */}
              <path
                d="M120 13 A 39 39 0 0 1 147.6 79.6"
                stroke="var(--accent-warm)"
                stroke-width="5.5"
                stroke-linecap="round"
                opacity="0.18"
              />
              <path
                d="M120 13 A 39 39 0 0 1 147.6 79.6"
                stroke="var(--accent-warm)"
                stroke-width="2.3"
                stroke-linecap="round"
              />
              <circle cx="147.6" cy="79.6" r="2.8" fill="var(--accent-warm)" />
            </Match>
          </Switch>
        </svg>
      </Match>
    </Switch>
  )
}
