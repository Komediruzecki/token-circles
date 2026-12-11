/**
 * The redesign gate (core/redesignGate.ts): one switch for the Orbit rail and type v2.
 *
 * 1. Production build: open only with VITE_ENABLE_REDESIGN=true. Nothing in the browser counts.
 * 2. Any other build: localStorage.tc_redesign '1' opens it and '0' closes it. A link carrying
 *    ?redesign=1 or ?redesign=0 sets that choice first, and it stays for later loads.
 * 3. Then VITE_ENABLE_REDESIGN 'true' or 'false'.
 * 4. Then open in mode `dev` (the deployed dev build, PR previews), closed elsewhere
 *    (`pnpm dev` and the E2E server run `development`, vitest runs `test`).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideRedesign, REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY } from '../redesignGate'

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_ENABLE_REDESIGN', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  localStorage.clear()
  document.documentElement.removeAttribute(REDESIGN_ATTRIBUTE)
})

describe('rule 1: the production build', () => {
  it('is closed unless VITE_ENABLE_REDESIGN is true', () => {
    vi.stubEnv('MODE', 'production')
    expect(decideRedesign()).toBe(false)
    vi.stubEnv('VITE_ENABLE_REDESIGN', 'false')
    expect(decideRedesign()).toBe(false)
    vi.stubEnv('VITE_ENABLE_REDESIGN', '1')
    expect(decideRedesign()).toBe(false)
    vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
    expect(decideRedesign()).toBe(true)
  })

  it('cannot be switched from the browser', () => {
    vi.stubEnv('MODE', 'production')
    localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
    expect(decideRedesign()).toBe(false)
    vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
    localStorage.setItem(REDESIGN_STORAGE_KEY, '0')
    expect(decideRedesign()).toBe(true)
  })
})

describe('rule 2: localStorage.tc_redesign in any other build', () => {
  it("opens with '1' and closes with '0', over the variable and the mode", () => {
    for (const mode of ['dev', 'development', 'test']) {
      vi.stubEnv('MODE', mode)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'false')
      localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
      expect(decideRedesign(), mode).toBe(true)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
      localStorage.setItem(REDESIGN_STORAGE_KEY, '0')
      expect(decideRedesign(), mode).toBe(false)
    }
  })

  it('ignores any other value', () => {
    vi.stubEnv('MODE', 'development')
    for (const value of ['true', 'yes', '', ' 1']) {
      localStorage.setItem(REDESIGN_STORAGE_KEY, value)
      expect(decideRedesign(), JSON.stringify(value)).toBe(false)
    }
    vi.stubEnv('MODE', 'dev')
    localStorage.setItem(REDESIGN_STORAGE_KEY, 'false')
    expect(decideRedesign()).toBe(true)
  })

  it('falls through when storage cannot be read', () => {
    vi.stubEnv('MODE', 'dev')
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    try {
      expect(decideRedesign()).toBe(true)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'false')
      expect(decideRedesign()).toBe(false)
    } finally {
      getItem.mockRestore()
    }
  })
})

describe('rule 2: the link switch, ?redesign=1 or ?redesign=0', () => {
  const visit = (search: string) => {
    window.history.replaceState(null, '', `/${search}#dashboard`)
  }

  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('opens with ?redesign=1 and keeps the choice for later loads without it', () => {
    for (const mode of ['dev', 'development', 'test']) {
      localStorage.clear()
      vi.stubEnv('MODE', mode)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'false')
      visit('?redesign=1')
      expect(decideRedesign(), mode).toBe(true)
      expect(localStorage.getItem(REDESIGN_STORAGE_KEY), mode).toBe('1')
      visit('')
      expect(decideRedesign(), mode).toBe(true)
    }
  })

  it('closes with ?redesign=0 over a stored 1, and keeps that too', () => {
    vi.stubEnv('MODE', 'dev')
    localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
    visit('?demo=mid&redesign=0')
    expect(decideRedesign()).toBe(false)
    expect(localStorage.getItem(REDESIGN_STORAGE_KEY)).toBe('0')
    visit('')
    expect(decideRedesign()).toBe(false)
  })

  it('ignores any other value, leaving the stored choice as it was', () => {
    vi.stubEnv('MODE', 'development')
    for (const value of ['true', 'yes', '', '2', ' 1', 'open']) {
      localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
      visit(`?redesign=${encodeURIComponent(value)}`)
      expect(decideRedesign(), JSON.stringify(value)).toBe(true)
      expect(localStorage.getItem(REDESIGN_STORAGE_KEY), JSON.stringify(value)).toBe('1')
    }
    localStorage.clear()
    visit('?redesign=on')
    expect(decideRedesign()).toBe(false)
    expect(localStorage.getItem(REDESIGN_STORAGE_KEY)).toBeNull()
  })

  it('still decides when storage cannot be written', () => {
    vi.stubEnv('MODE', 'development')
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      visit('?redesign=1')
      expect(decideRedesign()).toBe(true)
    } finally {
      setItem.mockRestore()
    }
  })

  it('is not read by a production build, which stores nothing', () => {
    vi.stubEnv('MODE', 'production')
    visit('?redesign=1')
    expect(decideRedesign()).toBe(false)
    expect(localStorage.getItem(REDESIGN_STORAGE_KEY)).toBeNull()
    vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
    visit('?redesign=0')
    expect(decideRedesign()).toBe(true)
    expect(localStorage.getItem(REDESIGN_STORAGE_KEY)).toBeNull()
  })
})

describe('rule 3: VITE_ENABLE_REDESIGN', () => {
  it("decides when storage says nothing: 'true' opens, 'false' closes", () => {
    for (const mode of ['dev', 'development', 'test']) {
      vi.stubEnv('MODE', mode)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
      expect(decideRedesign(), mode).toBe(true)
      vi.stubEnv('VITE_ENABLE_REDESIGN', 'false')
      expect(decideRedesign(), mode).toBe(false)
    }
  })
})

describe('rule 4: the mode', () => {
  it('is open in mode dev and closed in development and test', () => {
    vi.stubEnv('MODE', 'dev')
    expect(decideRedesign()).toBe(true)
    vi.stubEnv('MODE', 'development')
    expect(decideRedesign()).toBe(false)
    vi.stubEnv('MODE', 'test')
    expect(decideRedesign()).toBe(false)
  })
})

describe('REDESIGN_CAN_OPEN: whether the gate can open in this build at all', () => {
  // A constant, read as the module loads, the way a build folds it.
  const load = async () => {
    vi.resetModules()
    return import('../redesignGate')
  }

  afterEach(() => {
    vi.resetModules()
  })

  it('is false only in a production build without VITE_ENABLE_REDESIGN=true', async () => {
    vi.stubEnv('MODE', 'production')
    for (const flag of ['', 'false', '1']) {
      vi.stubEnv('VITE_ENABLE_REDESIGN', flag)
      expect((await load()).REDESIGN_CAN_OPEN, `production, ${flag}`).toBe(false)
    }
    vi.stubEnv('VITE_ENABLE_REDESIGN', 'true')
    expect((await load()).REDESIGN_CAN_OPEN, 'production, true').toBe(true)
    for (const mode of ['dev', 'development', 'test']) {
      vi.stubEnv('MODE', mode)
      for (const flag of ['', 'false', 'true']) {
        vi.stubEnv('VITE_ENABLE_REDESIGN', flag)
        expect((await load()).REDESIGN_CAN_OPEN, `${mode}, ${flag}`).toBe(true)
      }
    }
  })

  it('is true wherever the gate opens, stored choice included', async () => {
    for (const mode of ['production', 'dev', 'development', 'test']) {
      vi.stubEnv('MODE', mode)
      for (const flag of ['', 'false', 'true']) {
        vi.stubEnv('VITE_ENABLE_REDESIGN', flag)
        for (const stored of [null, '1', '0']) {
          localStorage.clear()
          if (stored !== null) localStorage.setItem(REDESIGN_STORAGE_KEY, stored)
          const gate = await load()
          const where = `${mode}, ${flag}, ${stored}`
          if (gate.decideRedesign()) expect(gate.REDESIGN_CAN_OPEN, where).toBe(true)
        }
      }
    }
  })
})

describe('read once at boot', () => {
  const load = async () => {
    vi.resetModules()
    return import('../redesignGate')
  }

  afterEach(() => {
    vi.resetModules()
  })

  it('keeps the first answer until a reload', async () => {
    vi.stubEnv('MODE', 'development')
    localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
    const gate = await load()
    expect(gate.redesignShown()).toBe(true)
    localStorage.setItem(REDESIGN_STORAGE_KEY, '0')
    expect(gate.redesignShown()).toBe(true)
    const reloaded = await load()
    expect(reloaded.redesignShown()).toBe(false)
  })

  it('marks <html> with data-redesign when open', async () => {
    vi.stubEnv('MODE', 'development')
    localStorage.setItem(REDESIGN_STORAGE_KEY, '1')
    const gate = await load()
    gate.applyRedesignGate()
    expect(document.documentElement.hasAttribute(REDESIGN_ATTRIBUTE)).toBe(true)
  })

  it('leaves <html> unmarked when closed', async () => {
    vi.stubEnv('MODE', 'development')
    document.documentElement.setAttribute(REDESIGN_ATTRIBUTE, '')
    const gate = await load()
    gate.applyRedesignGate()
    expect(document.documentElement.hasAttribute(REDESIGN_ATTRIBUTE)).toBe(false)
  })

  it('reads each variable as import.meta.env.X, so the production build folds the gate', () => {
    // `const env = import.meta.env` makes Vite inline the whole env object and keeps the
    // localStorage read in the production bundle (measured on the 10 Dec build).
    const source = readFileSync(resolve(import.meta.dirname, '../redesignGate.ts'), 'utf8')
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/import\.meta\.env(?!\.[A-Z_]+)/)
  })

  it('is applied in index.tsx before the app renders', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../index.tsx'), 'utf8')
    const apply = source.indexOf('applyRedesignGate()')
    const render = source.indexOf('render(() =>')
    expect(apply).toBeGreaterThan(-1)
    expect(render).toBeGreaterThan(-1)
    expect(apply).toBeLessThan(render)
  })
})
