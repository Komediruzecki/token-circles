/**
 * Prototype: the month line's coin, one baked 3D coin (assets/coins, rendered once from the mint
 * engine). It rolls in along the line to today on its face, settles with the jar's Euler's-disk
 * spin-down (the tilt dies away as (1-u)^(1/3) while the wobble quickens as 1-(1-u)^(5/6)), then
 * leans a little toward the pointer. The frames are a strip moved by transform; the turn toward the
 * camera is the strip's frame, the nod is a small 3D tilt. Nothing runs once it is still.
 */
import { curveAt } from '../../components/dividerMotion'

export const COIN_FRAMES = 37
const STEP_DEG = 5
const SIZE = 38
const R = SIZE / 2

export interface CoinParts {
  box: HTMLElement
  window: HTMLElement
  strip: HTMLElement
}

/** Shows the coin turned by yaw (degrees, either way) and nodded by pitch (degrees). */
function pose(c: CoinParts, yaw: number, pitch: number) {
  const frame = Math.min(COIN_FRAMES - 1, Math.round(Math.abs(yaw) / STEP_DEG))
  c.strip.style.transform = `translateX(${-frame * SIZE}px)`
  c.window.style.transform = yaw < 0 ? 'scaleX(-1)' : ''
  c.box.style.transform = pitch ? `perspective(90px) rotateX(${pitch.toFixed(2)}deg)` : ''
  // A turned face catches less of the light, and only past about 18 degrees: from there it is
  // lifted as it turns (by --coin-lift-k, per look, in MonthLine.module.css), so the coin keeps
  // its face-on brightness through the swing, neither darker nor brighter. Measured on the baked
  // frames: Dusk's face holds 41% of its light at 35 degrees and needs 1.54 to get it back.
  const turn = Math.max(0, Math.min(1, (Math.abs(yaw) - 18) / 17)) ** 1.5
  c.box.style.setProperty('--coin-turn', turn.toFixed(3))
}

/**
 * Rolls the coin from the line's start to today, and lights the line behind it on the same clock,
 * so the two move as one. The coin holds its start through the delay. Resolves on arrival.
 */
export function rollIn(
  c: CoinParts,
  line: HTMLElement,
  lit: HTMLElement | null,
  today: number,
  delay: number
) {
  const host = c.box.parentElement!
  if (typeof host.animate !== 'function') return Promise.resolve()
  const w = line.clientWidth
  const end = curveAt(today, w)
  const frames: Keyframe[] = []
  const n = 24
  for (let i = 0; i <= n; i++) {
    const t = (today * i) / n
    const p = curveAt(t, w)
    const dx = p.x - end.x
    // It turns by the distance still to go over its radius: it rolls and never slides.
    frames.push({
      transform: `translate(${dx.toFixed(2)}px, ${(p.y - end.y).toFixed(2)}px) rotate(${(dx / R).toFixed(4)}rad)`,
      offset: i / n,
    })
  }
  const timing: KeyframeAnimationOptions = {
    duration: 620,
    delay,
    easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    fill: 'backwards',
  }
  lit?.animate(
    [
      { clipPath: 'inset(-6px 100% -6px 0)' },
      { clipPath: `inset(-6px ${((1 - today) * 100).toFixed(3)}% -6px 0)` },
    ],
    timing
  )
  return host.animate(frames, timing).finished
}

/**
 * The coin settles from flat: two easy swings, to about 35 degrees and then 18, 280 ms each, and
 * a little nod with them. It never turns far enough to lose its light.
 */
export function spinDown(c: CoinParts, ms = 560): Promise<void> {
  return new Promise((resolve) => {
    const t0 = window.performance.now()
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms)
      // One full sway in two halves, the second smaller, easing in and out of each.
      const half = u < 0.5 ? u * 2 : (u - 0.5) * 2
      const ease = Math.sin(Math.PI * half)
      const yaw = u < 0.5 ? 35 * ease : -18 * ease
      pose(c, yaw, yaw * 0.25)
      if (u < 1) requestAnimationFrame(step)
      else {
        pose(c, 0, 0)
        resolve()
      }
    }
    requestAnimationFrame(step)
  })
}

/** At rest the coin leans toward the pointer, a little, easing there and then stopping. */
export function followPointer(c: CoinParts): () => void {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return () => {}
  let yaw = 0
  let pitch = 0
  let toYaw = 0
  let toPitch = 0
  let raf = 0
  let last = 0
  const frame = (now: number) => {
    raf = 0
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
    last = now
    const k = 1 - Math.exp(-dt / 0.18)
    yaw += (toYaw - yaw) * k
    pitch += (toPitch - pitch) * k
    if (Math.abs(toYaw - yaw) < 0.2 && Math.abs(toPitch - pitch) < 0.2) {
      yaw = toYaw
      pitch = toPitch
      last = 0
    } else raf = requestAnimationFrame(frame)
    pose(c, yaw, pitch)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const r = c.box.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2)
    const dy = e.clientY - (r.top + r.height / 2)
    const near = Math.max(0, 1 - Math.hypot(dx, dy) / 520)
    toYaw = Math.max(-1, Math.min(1, dx / 260)) * 24 * near
    toPitch = Math.max(-1, Math.min(1, dy / 200)) * -14 * near
    if (!raf) raf = requestAnimationFrame(frame)
  }
  window.addEventListener('pointermove', onMove, { passive: true })
  return () => {
    window.removeEventListener('pointermove', onMove)
    if (raf) cancelAnimationFrame(raf)
  }
}
