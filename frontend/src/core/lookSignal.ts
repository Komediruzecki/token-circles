/**
 * Prototype only: the look in use (data-look on <html>), as a signal, for the parts that draw
 * differently under a look (the coin stacks in BarChart). Null under the two base themes.
 */
import { createRoot, createSignal } from 'solid-js'

const read = () =>
  typeof document === 'undefined' ? null : document.documentElement.getAttribute('data-look')

export const lookId = createRoot(() => {
  const [id, setId] = createSignal(read())
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    new MutationObserver(() => setId(read())).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-look'],
    })
  }
  return id
})
