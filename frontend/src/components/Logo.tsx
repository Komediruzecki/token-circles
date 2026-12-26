import { createUniqueId } from 'solid-js'

/**
 * Token Circles brand mark ("Orbit"): luminous core, open orbital ring,
 * one warm dawn satellite. Same vector as the landing site nav glyph.
 */

/** The mark's parts round its centre, in a box of 96. A switch that is on is drawn from the same
    numbers (SwitchFace.tsx), so a new mark changes it too. */
export const MARK = {
  orbit: 37,
  ring: { r: 25, stroke: 3.6, dash: '118 28', turn: -24 },
  core: 10.5,
  satellite: { x: 26, y: -27, r: 4.5 },
}

interface LogoProps {
  size?: number
}

export function LogoMark(props: LogoProps) {
  const size = () => props.size ?? 28
  const gradientId = `tc-mark-${createUniqueId()}`
  const gradientRef = `url(#${gradientId})`
  return (
    <svg viewBox="0 0 96 96" width={size()} height={size()} role="img" aria-label="Token Circles">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#93b4ff" />
          <stop offset="1" stop-color="#3b6fe0" />
        </linearGradient>
      </defs>
      <circle
        cx="48"
        cy="48"
        r={MARK.orbit}
        fill="none"
        stroke={gradientRef}
        stroke-width="2.8"
        opacity="0.4"
      />
      <circle
        cx="48"
        cy="48"
        r={MARK.ring.r}
        fill="none"
        stroke={gradientRef}
        stroke-width={MARK.ring.stroke}
        opacity="0.75"
        stroke-dasharray={MARK.ring.dash}
        transform={`rotate(${MARK.ring.turn} 48 48)`}
      />
      <circle cx="48" cy="48" r={MARK.core} fill={gradientRef} />
      <circle
        cx={48 + MARK.satellite.x}
        cy={48 + MARK.satellite.y}
        r={MARK.satellite.r}
        fill="var(--accent-warm, #f0a860)"
      />
    </svg>
  )
}
