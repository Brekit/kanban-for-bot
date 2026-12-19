// The look at the question before an answer is sent does not wait on an Orca that does not answer.
import { describe, expect, it, vi } from 'vitest'
import { within } from '../src/worker/answers'

describe('within', () => {
  it('gives up on work that does not finish in time', async () => {
    vi.useFakeTimers()
    const result = within(1000, new Promise<string>(() => undefined)).then(
      () => 'done',
      (e: Error) => e.message,
    )
    await vi.advanceTimersByTimeAsync(1001)
    expect(await result).toBe('Orca did not answer in time')
    vi.useRealTimers()
  })
  it('hands back what finished in time', async () => {
    expect(await within(1000, Promise.resolve(7))).toBe(7)
  })
})
