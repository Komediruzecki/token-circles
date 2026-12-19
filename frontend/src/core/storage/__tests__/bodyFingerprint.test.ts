/**
 * The fingerprint a transaction's key is bound to (shared/bodyFingerprint.ts): SHA-256 over the
 * create body as canonical JSON, without its key. Plain JavaScript, so it must match the standard
 * vectors and crypto.subtle exactly.
 */
import { describe, expect, it } from 'vitest'
import { bodyFingerprint, canonicalJson, sha256Hex } from '../../../../../shared/bodyFingerprint'

async function subtleHex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('sha256Hex', () => {
  it('matches the FIPS 180-4 vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
    )
  })

  it('matches crypto.subtle across block edges and multi-byte text', async () => {
    for (const text of [
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'Kava 4,50 € ž',
      'x'.repeat(1000),
    ]) {
      expect(sha256Hex(text)).toBe(await subtleHex(text))
    }
  })
})

describe('bodyFingerprint', () => {
  const body = { description: 'Market run', amount: 23.5, notes: '', split: [{ a: 1, b: null }] }

  it('reads the same body the same, whatever its key order and its client_key', () => {
    const reordered = {
      split: [{ b: null, a: 1 }],
      notes: '',
      amount: 23.5,
      description: 'Market run',
    }
    expect(bodyFingerprint({ ...body, client_key: 'first-key-0001' })).toBe(
      bodyFingerprint({ ...reordered, client_key: 'other-key-0002' })
    )
    expect(bodyFingerprint(body)).toBe(sha256Hex(canonicalJson(body)))
  })

  it('tells a changed value apart', () => {
    expect(bodyFingerprint({ ...body, amount: 32.5 })).not.toBe(bodyFingerprint(body))
    expect(bodyFingerprint({ ...body, notes: null })).not.toBe(bodyFingerprint(body))
  })

  it('writes canonical JSON with sorted keys and no undefined fields', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [2, undefined] } })).toBe(
      '{"a":{"c":[2,null]},"b":1}'
    )
  })
})
