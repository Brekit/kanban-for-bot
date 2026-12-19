// @vitest-environment happy-dom
// "Send answer" wakes up 800 ms after the last change to the answer, by the real clock and real timers:
// not after seconds. (The other guard tests move a fake clock; this one waits.)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GUARD_MS } from '../src/core/answer'
import { page } from './answer-page-fixtures'

afterEach(() => vi.restoreAllMocks())

describe('the guard of Send answer on a real clock', () => {
  it('is grey for 800 ms and then enabled by itself, with no other redraw, within a second of the pick', async () => {
    // The fixture moves a fake clock; here it must not.
    vi.spyOn(vi, 'useFakeTimers').mockReturnValue(vi)
    vi.spyOn(vi, 'setSystemTime').mockReturnValue(vi)
    const p = page()
    const t0 = Date.now()
    p.click(p.options()[0]!)
    expect(p.send().disabled).toBe(true)
    while (p.send().disabled && Date.now() - t0 < 3_000) await new Promise((r) => setTimeout(r, 20))
    const took = Date.now() - t0
    expect(p.send().disabled).toBe(false)
    expect(took).toBeGreaterThanOrEqual(GUARD_MS - 50)
    expect(took).toBeLessThan(GUARD_MS + 400)
  })
})
