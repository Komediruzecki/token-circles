/**
 * `promise`'s value, or `fallback` once `ms` pass without one, or when it rejects.
 *
 * For the browser calls a recovery path makes (service worker registrations, Cache Storage,
 * IndexedDB) that normally answer at once and on some browsers never answer at all. A button that
 * awaits one without a bound is a button that does nothing.
 */
export function boundedWait<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise<T | F>((resolve) => {
    const timer = setTimeout(() => {
      resolve(fallback)
    }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback)
      }
    )
  })
}
