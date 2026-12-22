/** A key nobody else has: a random UUID, or 128 random bits before iOS 15.4. */
export function newKey(): string {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID()
  return [...cryptoApi.getRandomValues(new Uint32Array(4))].map((n) => n.toString(36)).join('-')
}
