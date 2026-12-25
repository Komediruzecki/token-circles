/**
 * What the app says to the drawn ground (core/ground.ts): nothing it calls may fail or wait while the
 * ground has not loaded, and nothing on the ground may move while a view transition holds the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  composeOn,
  groundHeld,
  groundIsDrawn,
  holdGround,
  lightDialog,
  prepareGround,
  stageLine,
  swapGround,
} from '../ground'
import type { DrawnGround, StageLine } from '../ground'

const line = (): StageLine => ({
  line: document.createElement('div'),
  box: document.createElement('div'),
  today: () => 0.5,
})

let ground: { [K in keyof DrawnGround]: ReturnType<typeof vi.fn> }
let remove: () => void

const draw = () => {
  remove = groundIsDrawn(ground as unknown as DrawnGround)
}

beforeEach(() => {
  ground = {
    prepare: vi.fn(() => Promise.resolve()),
    swap: vi.fn(),
    look: vi.fn(),
    dialog: vi.fn(),
  }
  remove = () => {}
})

afterEach(() => {
  remove()
  vi.useRealTimers()
})

describe('before the ground is drawn', () => {
  it('takes everything the app says, and holds nothing up', async () => {
    await prepareGround('dusk')
    swapGround()
    lightDialog(document.createElement('div'), true)
    composeOn(line())()
    holdGround()()
    expect(groundHeld()).toBe(false)
  })

  it('keeps the line for the ground to read once it is there', () => {
    const month = line()
    const leave = composeOn(month)
    draw()
    expect(stageLine()).toBe(month)
    leave()
    expect(stageLine()).toBeNull()
    expect(ground.look).toHaveBeenCalledOnce()
  })
})

describe('the drawn ground', () => {
  it('hears of a line that comes and one that goes', () => {
    draw()
    const leave = composeOn(line())
    leave()
    expect(ground.look).toHaveBeenCalledTimes(2)
  })

  it("keeps the next page's line when the last page's leaves after it came", () => {
    draw()
    const leaveOld = composeOn(line())
    const next = line()
    const leaveNext = composeOn(next)
    leaveOld()
    expect(stageLine()).toBe(next)
    leaveNext()
  })

  it('stands still until the last transition has let go, each counted once', () => {
    draw()
    const first = holdGround()
    const second = holdGround()
    first()
    first()
    expect(groundHeld()).toBe(true)
    expect(ground.look).not.toHaveBeenCalled()
    second()
    expect(groundHeld()).toBe(false)
    expect(ground.look).toHaveBeenCalledOnce()
  })

  it('keeps a theme change waiting 160 ms at most', async () => {
    vi.useFakeTimers()
    ground.prepare.mockReturnValue(new Promise(() => {}))
    draw()
    let ready = false
    void prepareGround('patina').then(() => {
      ready = true
    })
    await vi.advanceTimersByTimeAsync(150)
    expect(ready).toBe(false)
    await vi.advanceTimersByTimeAsync(20)
    expect(ready).toBe(true)
    expect(ground.prepare).toHaveBeenCalledWith('patina')
  })

  it('says nothing more to a ground that was taken away', () => {
    draw()
    remove()
    swapGround()
    expect(ground.swap).not.toHaveBeenCalled()
  })
})
