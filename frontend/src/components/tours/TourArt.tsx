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
 * Full wide banner on desktop; crisp compact emblem on mobile.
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
              <circle
                cx="17"
                cy="20"
                r="9.5"
                fill="var(--primary-bg)"
                stroke="var(--primary)"
                stroke-width="1.6"
              />
              <circle
                cx="27"
                cy="20"
                r="9.5"
                fill="var(--danger-bg)"
                stroke="var(--expense)"
                stroke-width="1.6"
              />
              <path
                d="M12 34h20M22 31l-2.5 3h5L22 31z"
                stroke="var(--text-secondary)"
                stroke-width="1.4"
                stroke-linejoin="round"
              />
            </Match>
            <Match when={props.id === 'budgets'}>
              <rect x="6" y="17" width="16" height="9" rx="2.5" fill="var(--primary)" />
              <rect x="23.5" y="17" width="8.5" height="9" rx="2" fill="var(--transfer)" />
              <rect x="33.5" y="17" width="5.5" height="9" rx="2" fill="var(--accent-warm)" />
              <path
                d="M6 12.5h33"
                stroke="var(--text-secondary)"
                stroke-width="1.3"
                stroke-dasharray="2 2.5"
                opacity="0.65"
              />
            </Match>
            <Match when={props.id === 'emergency-fund'}>
              <circle cx="22" cy="22" r="15" stroke="var(--ring-track)" stroke-width="1.4" />
              <circle
                cx="22"
                cy="22"
                r="10"
                stroke="var(--primary)"
                stroke-width="1.5"
                opacity="0.65"
              />
              <circle
                cx="22"
                cy="22"
                r="5"
                fill="var(--primary-bg)"
                stroke="var(--primary)"
                stroke-width="1.8"
              />
            </Match>
            <Match when={props.id === 'loans'}>
              <path
                d="M7 13c11 0 21 5 30 19"
                stroke="var(--primary)"
                stroke-width="1.8"
                stroke-linecap="round"
              />
              <path
                d="M7 13c8 2 15 9 20 19"
                stroke="var(--transfer)"
                stroke-width="1.6"
                stroke-dasharray="3 2.5"
                stroke-linecap="round"
              />
              <path d="M7 33h30" stroke="var(--border-floating)" stroke-width="1.2" />
            </Match>
            <Match when={props.id === 'investments'}>
              <circle cx="22" cy="22" r="12" stroke="var(--ring-track)" stroke-width="4.5" />
              <circle
                cx="22"
                cy="22"
                r="12"
                stroke="var(--primary)"
                stroke-width="4.5"
                stroke-dasharray="30 46"
                stroke-dashoffset="0"
              />
              <circle
                cx="22"
                cy="22"
                r="12"
                stroke="var(--transfer)"
                stroke-width="4.5"
                stroke-dasharray="18 58"
                stroke-dashoffset="-32"
              />
              <circle
                cx="22"
                cy="22"
                r="12"
                stroke="var(--accent-warm)"
                stroke-width="4.5"
                stroke-dasharray="14 62"
                stroke-dashoffset="-52"
              />
            </Match>
            <Match when={props.id === 'seven-circles'}>
              <circle cx="22" cy="22" r="15.5" stroke="var(--ring-track)" stroke-width="1.2" />
              <circle cx="22" cy="22" r="12.5" stroke="var(--ring-track)" stroke-width="1.2" />
              <circle
                cx="22"
                cy="22"
                r="9.5"
                stroke="var(--primary)"
                stroke-width="1.3"
                opacity="0.7"
              />
              <circle cx="22" cy="22" r="6.5" stroke="var(--primary)" stroke-width="1.4" />
              <circle cx="22" cy="22" r="3.5" stroke="var(--primary)" stroke-width="1.4" />
              <path
                d="M22 6.5A15.5 15.5 0 0137.5 22"
                stroke="var(--accent-warm)"
                stroke-width="2"
                stroke-linecap="round"
              />
            </Match>
          </Switch>
        </svg>
      </Match>
      <Match when={!props.compact}>
        <svg viewBox="0 0 240 96" fill="none" width="100%" height="96" aria-hidden="true">
          <Switch>
            <Match when={props.id === 'net-worth'}>
              <circle
                cx="94"
                cy="42"
                r="28"
                fill="var(--primary-bg)"
                stroke="var(--primary)"
                stroke-width="1.75"
              />
              <circle
                cx="146"
                cy="42"
                r="28"
                fill="var(--danger-bg)"
                stroke="var(--expense)"
                stroke-width="1.75"
              />
              <text
                x="89"
                y="45"
                text-anchor="middle"
                fill="var(--text)"
                font-size="10"
                font-weight="600"
              >
                Assets
              </text>
              <text
                x="151"
                y="45"
                text-anchor="middle"
                fill="var(--text)"
                font-size="9.5"
                font-weight="600"
              >
                Liabilities
              </text>
              <line
                x1="72"
                y1="78"
                x2="168"
                y2="78"
                stroke="var(--border-floating)"
                stroke-width="1.4"
              />
              <polygon points="120,78 115,86 125,86" fill="var(--border-floating)" />
            </Match>
            <Match when={props.id === 'budgets'}>
              <text
                x="120"
                y="23"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                Income
              </text>
              <line
                x1="32"
                y1="30"
                x2="208"
                y2="30"
                stroke="var(--border-floating)"
                stroke-width="1"
                opacity="0.7"
              />
              <rect x="32" y="39" width="90" height="16" rx="4" fill="var(--primary)" />
              <rect x="125" y="39" width="44" height="16" rx="4" fill="var(--transfer)" />
              <rect x="172" y="39" width="36" height="16" rx="4" fill="var(--accent-warm)" />
              <text
                x="77"
                y="72"
                text-anchor="middle"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                Needs
              </text>
              <text
                x="147"
                y="72"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                Plans
              </text>
              <text
                x="190"
                y="72"
                text-anchor="middle"
                fill="var(--warning-text)"
                font-size="10"
                font-weight="600"
              >
                Savings
              </text>
            </Match>
            <Match when={props.id === 'emergency-fund'}>
              <circle cx="106" cy="48" r="34" stroke="var(--ring-track)" stroke-width="1.5" />
              <circle
                cx="106"
                cy="48"
                r="23"
                stroke="var(--primary)"
                stroke-width="1.6"
                opacity="0.65"
              />
              <circle
                cx="106"
                cy="48"
                r="12"
                fill="var(--primary-bg)"
                stroke="var(--primary)"
                stroke-width="1.9"
              />
              <text
                x="106"
                y="51.5"
                text-anchor="middle"
                fill="var(--text)"
                font-size="9.5"
                font-weight="600"
              >
                1m
              </text>
              <text x="135" y="69" fill="var(--text-secondary)" font-size="9.5" font-weight="500">
                3m
              </text>
              <text x="148" y="42" fill="var(--text-secondary)" font-size="9.5" font-weight="500">
                6m
              </text>
            </Match>
            <Match when={props.id === 'loans'}>
              <line
                x1="28"
                y1="80"
                x2="212"
                y2="80"
                stroke="var(--border-floating)"
                stroke-width="1.2"
              />
              <path
                d="M32 22 C 95 22, 160 36, 204 79"
                stroke="var(--primary)"
                stroke-width="2"
                stroke-linecap="round"
              />
              <path
                d="M32 22 C 82 26, 128 45, 162 79"
                stroke="var(--transfer)"
                stroke-width="1.8"
                stroke-dasharray="4 3.5"
                stroke-linecap="round"
              />
              <text
                x="174"
                y="34"
                text-anchor="middle"
                fill="var(--primary-text)"
                font-size="10"
                font-weight="600"
              >
                Standard
              </text>
              <text
                x="108"
                y="65"
                text-anchor="middle"
                fill="var(--text-secondary)"
                font-size="10"
                font-weight="500"
              >
                Extra pay
              </text>
            </Match>
            <Match when={props.id === 'investments'}>
              <circle cx="120" cy="48" r="24" stroke="var(--ring-track)" stroke-width="9" />
              <circle
                cx="120"
                cy="48"
                r="24"
                stroke="var(--primary)"
                stroke-width="9"
                stroke-dasharray="58 94"
                stroke-dashoffset="0"
              />
              <circle
                cx="120"
                cy="48"
                r="24"
                stroke="var(--transfer)"
                stroke-width="9"
                stroke-dasharray="36 116"
                stroke-dashoffset="-61"
              />
              <circle
                cx="120"
                cy="48"
                r="24"
                stroke="var(--accent-warm)"
                stroke-width="9"
                stroke-dasharray="28 124"
                stroke-dashoffset="-100"
              />
              <text x="74" y="29" text-anchor="end" fill="var(--text-secondary)" font-size="10">
                ETFs
              </text>
              <text x="166" y="29" text-anchor="start" fill="var(--text-secondary)" font-size="10">
                Stocks
              </text>
              <text x="74" y="72" text-anchor="end" fill="var(--text-secondary)" font-size="10">
                Cash
              </text>
              <text x="166" y="72" text-anchor="start" fill="var(--text-secondary)" font-size="10">
                Bonds
              </text>
            </Match>
            <Match when={props.id === 'seven-circles'}>
              <circle cx="120" cy="48" r="35" stroke="var(--ring-track)" stroke-width="1.2" />
              <circle cx="120" cy="48" r="30" stroke="var(--ring-track)" stroke-width="1.2" />
              <circle cx="120" cy="48" r="25" stroke="var(--ring-track)" stroke-width="1.2" />
              <circle
                cx="120"
                cy="48"
                r="20"
                stroke="var(--primary)"
                stroke-width="1.3"
                opacity="0.6"
              />
              <circle
                cx="120"
                cy="48"
                r="15"
                stroke="var(--primary)"
                stroke-width="1.4"
                opacity="0.75"
              />
              <circle cx="120" cy="48" r="10" stroke="var(--primary)" stroke-width="1.5" />
              <circle cx="120" cy="48" r="5" stroke="var(--primary)" stroke-width="1.5" />
              <path
                d="M120 13 A 35 35 0 0 1 151 64"
                stroke="var(--accent-warm)"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            </Match>
          </Switch>
        </svg>
      </Match>
    </Switch>
  )
}
