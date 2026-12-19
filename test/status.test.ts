import type { OrcaWorkerApi } from 'orca/worker'
import { describe, expect, it } from 'vitest'
import type { Discovery, FoundBot } from '../src/worker/discovery'
import { needsYouStatus } from '../src/worker/status'
import { FOUND } from './answer-fixtures'
import { item } from './fixtures'

describe('Needs you while computers disappear and recover', () => {
  it('disambiguates Nova, then clears both buttons and discards late results throughout a demo', async () => {
    const updates: { text: string; tooltip: string }[] = []
    const orca = { host: { call: async (_: string, value: (typeof updates)[number]) => updates.push(value) } }
    const a = { ...FOUND, host: { key: 'local', label: 'Host-A', args: [] } }
    const b = { bot: { ...FOUND.bot, id: 'b' }, host: { key: 'b', label: 'Host-B', args: [] } }
    const discovery = { all: async () => [a, b], problems: () => [] }
    let gate = Promise.resolve()
    const status = needsYouStatus(orca as unknown as OrcaWorkerApi, async () => {
      await gate
      return { items: [{ ...item(41, 'needs_you'), title: 'Control title' }] }
    }, discovery as unknown as Discovery, () => undefined)
    await status.refresh()
    for (const host of ['Host-A', 'Host-B']) expect(updates.at(-1)!.tooltip).toContain('Nova · ' + host + ' #41 Control title')
    let finish!: () => void
    gate = new Promise((resolve) => (finish = resolve))
    const late = status.refresh()
    await Promise.resolve()
    status.setDemo(true)
    finish()
    await expect(late).resolves.toEqual([])
    await status.alert('old error', 'Control title')
    expect(status.current()).toEqual([])
    expect(updates).toHaveLength(3)
    expect(updates.slice(-2).every((u) => u.tooltip.includes('Demo data'))).toBe(true)
    status.setDemo(false)
    await status.refresh()
    expect(JSON.stringify(updates.slice(1))).not.toMatch(/Control title|Nova|Host-/)
  })

  it('distinguishes partial, stale, unavailable and confirmed empty counts', async () => {
    const updates: { text: string; tone: string; tooltip: string }[] = []
    const orca = { host: { call: async (_: string, value: (typeof updates)[number]) => updates.push(value) } }
    const remote = { host: { key: 'other', label: 'Other', args: ['--environment=other'] }, bot: { ...FOUND.bot, id: 'second' } }
    let found: FoundBot[] = []
    let down = true
    let broken = false
    const discovery = {
      all: async (keep: boolean) => {
        expect(keep).toBe(true)
        return found
      },
      problems: () => down ? ['failed'] : [],
    }
    const status = needsYouStatus(orca as unknown as OrcaWorkerApi, async (args) => {
      if (broken && args.includes('--environment=other')) throw Error('unreachable')
      return { items: Array.from({ length: 3 }, (_, i) => item(i + 1, 'needs_you')) }
    }, discovery as unknown as Discovery, () => undefined)
    const update = async () => {
      await status.refresh()
      return updates.at(-1)!
    }
    expect(await update()).toMatchObject({ text: 'Needs you ? · incomplete', tone: 'warning' })
    found = [FOUND]
    expect((await update()).text).toBe('Needs you 3 · incomplete')
    down = false
    found = [FOUND, remote]
    expect((await update()).text).toBe('Needs you 6')
    broken = true
    expect((await update()).text).toBe('Needs you 6 · incomplete')
    down = true
    found = found.map((f) => ({ ...f, offline: {} }))
    expect((await update()).text).toBe('Needs you 6 · incomplete')
    expect(status.current()).toHaveLength(6)
    broken = down = false
    found = [FOUND, remote]
    expect((await update()).text).toBe('Needs you 6')
    found = []
    expect(await update()).toMatchObject({ text: 'Needs you 0', tone: 'neutral' })
  })
})
