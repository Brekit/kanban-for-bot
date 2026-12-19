// A slow read of the bots does not hold the plugin tab's page: it is given the last finished read after 8 s.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OverviewContent } from '../src/core/overview'
import { liveContent } from '../src/worker/overview-live'

const content = (n: number) => ({ bots: [], others: n }) as unknown as OverviewContent
afterEach(() => vi.useRealTimers())

describe('liveContent', () => {
  it('waits for the very first read however long it takes, then answers a slow one from the last', async () => {
    vi.useFakeTimers()
    let release: (c: OverviewContent) => void = () => undefined
    let calls = 0
    const get = liveContent(() => {
      calls++
      return calls === 1 ? Promise.resolve(content(1)) : new Promise<OverviewContent>((r) => (release = r))
    }, 8_000)
    expect((await get()).content).toEqual(content(1))
    const second = get()
    await vi.advanceTimersByTimeAsync(8_001)
    expect((await second).content).toEqual(content(1))
    // The slow read is still the one in flight: a third ask shares it and does not start another.
    const third = get()
    expect(calls).toBe(2)
    release(content(2))
    expect((await third).content).toEqual(content(2))
  })
  it('says when the read it answers with finished, so a page can tell how old its data is', async () => {
    vi.useFakeTimers()
    let clock = 1_000
    let release: (c: OverviewContent) => void = () => undefined
    let calls = 0
    const get = liveContent(
      () => (++calls === 1 ? Promise.resolve(content(1)) : new Promise<OverviewContent>((r) => (release = r))),
      8_000,
      () => clock,
    )
    expect((await get()).at).toBe(1_000)
    clock = 50_000
    const slow = get()
    await vi.advanceTimersByTimeAsync(8_001)
    // The slow read has not finished: the answer is the old read, with the old time.
    expect(await slow).toEqual({ content: content(1), at: 1_000 })
    clock = 60_000
    release(content(2))
    await vi.advanceTimersByTimeAsync(1)
    const next = get()
    await vi.advanceTimersByTimeAsync(8_001)
    expect((await next).at).toBe(60_000)
  })
  it('hands a failed read on as it is, and reads again next time', async () => {
    let calls = 0
    const get = liveContent(async () => {
      calls++
      if (calls === 1) throw Error('cannot read')
      return content(3)
    })
    await expect(get()).rejects.toThrow('cannot read')
    expect((await get()).content).toEqual(content(3))
  })
})
