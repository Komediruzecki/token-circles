/**
 * How Settings, Account says the account signs in (signInMethod.ts), from /api/auth/me.
 */
import { describe, expect, it } from 'vitest'
import { signInMethod } from '../signInMethod'

describe('signInMethod', () => {
  it('says nothing until /api/auth/me has answered', () => {
    expect(signInMethod(null)).toBeNull()
    expect(signInMethod(undefined)).toBeNull()
  })

  it('names what is there: a password, Google, or both', () => {
    expect(signInMethod({ auth_provider: 'password', has_password: 1 })).toEqual({
      words: 'Email and password',
      hasPassword: true,
    })
    expect(signInMethod({ auth_provider: 'google', has_password: 0 })).toEqual({
      words: 'Google',
      hasPassword: false,
    })
    // Linking Google keeps the password: either signs in.
    expect(signInMethod({ auth_provider: 'google', has_password: 1 })).toEqual({
      words: 'Google or password',
      hasPassword: true,
    })
    expect(signInMethod({ auth_provider: 'google', has_password: true })?.hasPassword).toBe(true)
  })

  it('falls back to auth_provider when an older Worker sends no has_password', () => {
    expect(signInMethod({ auth_provider: 'google' })).toEqual({
      words: 'Google',
      hasPassword: false,
    })
    expect(signInMethod({ auth_provider: 'password' })).toEqual({
      words: 'Email and password',
      hasPassword: true,
    })
  })
})
