/** The month line's dot, as it goes along the line to today, with the line lit behind it. */
import { curveAt } from '../../components/dividerMotion'
import { EASE } from '../../core/motion'

/**
 * Takes the dot from the line's start to today, and lights the line behind it on the same clock, so
 * the two move as one. It holds its start through the delay. Resolves on arrival.
 */
export function goToToday(
  dot: HTMLElement,
  line: HTMLElement,
  lit: HTMLElement,
  today: number,
  delay: number
) {
  if (typeof dot.animate !== 'function') return Promise.resolve()
  const width = line.clientWidth
  const end = curveAt(today, width)
  const steps = 24
  const frames = Array.from({ length: steps + 1 }, (_, i): Keyframe => {
    const at = curveAt((today * i) / steps, width)
    return {
      transform: `translate(${(at.x - end.x).toFixed(2)}px, ${(at.y - end.y).toFixed(2)}px)`,
      offset: i / steps,
    }
  })
  const timing: KeyframeAnimationOptions = {
    duration: 620,
    delay,
    easing: EASE.standard,
    fill: 'backwards',
  }
  lit.animate(
    [
      { clipPath: 'inset(-6px 100% -6px 0)' },
      { clipPath: `inset(-6px ${((1 - today) * 100).toFixed(3)}% -6px 0)` },
    ],
    timing
  )
  return dot.animate(frames, timing).finished
}
