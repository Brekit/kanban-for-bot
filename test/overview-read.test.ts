// Reading the overview: one slow or failing read never holds the page, and nothing a bot was read
// well for is lost. Fake runners print what Orca does.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { overviewFor } from '../src/worker/door-data'
import { discovery } from '../src/worker/discovery'
import type { FoundBot } from '../src/worker/discovery'
import { limited, memo } from '../src/worker/read-bot'
import { overviewReader } from '../src/worker/read-overview'

const NOW = Date.now()
afterEach(() => vi.useRealTimers())
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const found = (name: string, extra: Partial<FoundBot> = {}): FoundBot => ({
  host: { key: 'local', label: 'Here', args: [] },
  bot: { id: 'id-' + name, name, agent: 'claude', paused: false, specialty: null, server: null },
  ...extra,
})
const item = (n: number, status = 'needs_you', extra: Record<string, unknown> = {}) => ({
  number: n,
  uid: 'u' + n,
  title: 'Item ' + n,
  status,
  lastActivityAt: NOW,
  ...extra,
})
const ps = (state = 'working') => ({
  worktrees: [
    {
      worktreeId: 'h',
      displayName: 'home',
      bot: 'Nova',
      botHome: true,
      agents: [{ orcaSessionId: 'c1', state, updatedAt: new Date(NOW).toISOString() }],
    },
  ],
})

type Fake = (args: string[]) => unknown
function reader(fake: Fake, options = {}) {
  const run = async (args: string[]) => fake(args)
  return overviewReader(memo(run), () => undefined, { deadlineMs: 150, retryMs: 400, ...options })
}
const verb = (args: string[]) =>
  args
    .filter((a) => !a.startsWith('-'))
    .slice(0, 3)
    .join(' ')
const base = (args: string[]): unknown => {
  const v = verb(args)
  if (v === 'worktree ps') return ps()
  if (v === 'bot item list') return { items: [item(1)], nextCursor: null }
  if (v === 'bot chats') return { chats: [{ id: 'c1', title: 'Home', home: true }] }
  if (v === 'bot work list') return { items: [] }
  throw Error('unexpected ' + args.join(' '))
}

describe('what is lost when a read fails', () => {
  it('says live state is unavailable when worktree ps fails, and reuses the last good agents', async () => {
    let psFails = false
    const read = reader(
      (args) => {
        if (verb(args) === 'worktree ps' && psFails) throw Error('Timed out')
        return base(args)
      },
      { retryMs: 0 },
    )
    const first = await read([found('Nova')])
    expect(first.bots[0]!.live).toBeUndefined()
    expect(first.bots[0]!.agents[0]!.state).toBe('working')
    psFails = true
    // The 4 s cache of the good answer runs out, and the shared answer of one second with it.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 5_000)
    const second = await read([found('Nova')])
    const b = second.bots[0]!
    expect(b.ok).toBe(true)
    expect(b.live).toMatchObject({ ok: false, lastOkAt: expect.any(Number) })
    expect(b.agents[0]!.state).toBe('working')
    expect(b.needs).toHaveLength(1)
  })

  it('marks live as unavailable with no agents when worktree ps never worked', async () => {
    const read = reader((args) => {
      if (verb(args) === 'worktree ps') throw Error('Command failed')
      return base(args)
    })
    const b = (await read([found('Nova')])).bots[0]!
    expect(b.live).toEqual({ ok: false })
    expect(b.ok).toBe(true)
  })

  it('keeps the questions when chats or the work list fail, or one item does not parse', async () => {
    for (const bad of ['bot chats', 'bot work list']) {
      const b = (
        await reader((args) => {
          if (verb(args) === bad) throw Error('Timed out')
          return base(args)
        })([found('Nova')])
      ).bots[0]!
      expect(b).toMatchObject({ ok: true })
      expect(b.needs).toHaveLength(1)
      expect(b.agents.some((a) => a.kind === 'home')).toBe(true)
    }
    const skipped = (
      await reader((args) =>
        verb(args) === 'bot item list'
          ? { items: [item(1), item(2, 'snoozed'), { number: 3, status: 'needs_you', title: null }], nextCursor: null }
          : base(args),
      )([found('Nova')])
    ).bots[0]!
    expect(skipped.ok).toBe(true)
    expect(skipped.needs.map((n) => n.number)).toEqual([1])
    expect(skipped.cut).toBe(true)
  })

  it('says the list is cut when there are more items than pages, and takes counts from the CLI', async () => {
    let page = 0
    const b = (
      await reader((args) =>
        verb(args) === 'bot item list'
          ? { items: [item(++page)], nextCursor: 'c' + page, counts: { needs_you: 1500, in_progress: 3 } }
          : base(args),
      )([found('Nova')])
    ).bots[0]!
    expect(b.cut).toBe(true)
    expect(b.counts).toMatchObject({ needs_you: 1500, in_progress: 3 })
    const plain = (await reader(base)([found('Nova')])).bots[0]!
    expect(plain.cut).toBeUndefined()
    const truncated = (
      await reader((args) => (verb(args) === 'worktree ps' ? { ...ps(), truncated: true } : base(args)))([
        found('Nova'),
      ])
    ).bots[0]!
    expect(truncated.cut).toBe(true)
  })
})

describe('a read that hangs', () => {
  it('answers with the other bots at the deadline, and does not wait again on the next poll', async () => {
    const hang = (args: string[]) => args.includes('--bot=Tern') && verb(args) === 'bot item list'
    const read = reader((args) => (hang(args) ? new Promise(() => undefined) : base(args)), { retryMs: 5000 })
    const t0 = Date.now()
    const first = await read([found('Nova'), found('Tern')])
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(first.bots.map((b) => b.ok)).toEqual([true, false])
    await sleep(1100)
    const t1 = Date.now()
    const second = await read([found('Nova'), found('Tern')])
    expect(Date.now() - t1).toBeLessThan(100)
    expect(second.bots.map((b) => b.ok)).toEqual([true, false])
  })

  it('does not wait for a computer whose worktree ps hangs longer than the deadline', async () => {
    const read = reader((args) => (verb(args) === 'worktree ps' ? new Promise(() => undefined) : base(args)))
    const t0 = Date.now()
    const b = (await read([found('Nova')])).bots[0]!
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(b).toMatchObject({ ok: true, live: { ok: false } })
  })

  it('keeps what a bot was last read to say, with the time and the computer, while a newer read fails', async () => {
    let frozen = false
    const read = reader(
      (args) => (frozen && verb(args) === 'bot item list' ? new Promise(() => undefined) : base(args)),
      {
        retryMs: 5,
      },
    )
    const nova = found('Nova', { host: { key: 'srv', label: 'Studio', args: ['--environment=Studio'] } })
    const before = (await read([nova])).bots[0]!
    expect(before).toMatchObject({ ok: true, host: 'Studio' })
    expect(before.needs.map((n) => n.number)).toEqual([1])
    frozen = true
    // The cached item list is older than its ten seconds, so the next read has to ask again.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 40_000)
    const during = (await read([nova])).bots[0]!
    expect(during.ok).toBe(false)
    expect(during.lastOkAt).toBeGreaterThan(0)
    expect(during.host).toBe('Studio')
    // The question and the count are still there, from the last good read.
    expect(during.needs.map((n) => n.number)).toEqual([1])
    expect(during.counts.needs_you).toBe(before.counts.needs_you)
  })

  it('shows a bot from the last roster of a computer that stopped answering as unreadable', async () => {
    const read = reader(base)
    const out = await read([found('Nova', { offline: { lastOkAt: NOW - 60_000 } })])
    expect(out.bots[0]).toMatchObject({ ok: false, lastOkAt: NOW - 60_000 })
  })
})

describe('memo', () => {
  it('shares a read in flight beyond its ttl, and counts the age from when it settled', async () => {
    let runs = 0
    const read = memo(async () => {
      runs++
      await sleep(120)
      return runs
    })
    const a = read(['x'], 50)
    await sleep(80)
    const b = read(['x'], 50)
    expect(await a).toBe(1)
    expect(await b).toBe(1)
    expect(runs).toBe(1)
    await sleep(10)
    await read(['x'], 50)
    expect(runs).toBe(1)
    await sleep(60)
    await read(['x'], 50)
    expect(runs).toBe(2)
  })

  it('reads again for a caller that wants it fresh, whatever time another stored it with', async () => {
    let runs = 0
    const read = memo(async () => ++runs)
    await read(['items'], 10_000)
    await read(['items'], 10_000)
    expect(runs).toBe(1)
    expect(await read(['items'], 0)).toBe(2)
  })
})

describe('discovery', () => {
  const rosterOf = (names: string[]) => ({
    bots: names.map((n) => ({ id: 'id-' + n, name: n, agent: 'claude', paused: false })),
  })
  it('keeps the last roster of a computer that stops answering, and is not held up by it', async () => {
    let down = false
    const run = async (args: string[]) => {
      const v = verb(args)
      if (v === 'environment list') return { environments: [{ id: 'env-1', name: 'Mini' }] }
      if (v === 'bot list' && args.includes('--environment=env-1'))
        return down ? new Promise(() => undefined) : rosterOf(['Remote'])
      if (v === 'bot list') return rosterOf(['Local'])
      throw Error('unexpected')
    }
    const d = discovery(run, () => undefined, 100)
    expect((await d.all(true)).map((f) => f.bot.name)).toEqual(['Local', 'Remote'])
    down = true
    d.forget()
    const t0 = Date.now()
    const list = await d.all(true)
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(list.map((f) => [f.bot.name, !!f.offline])).toEqual([
      ['Local', false],
      ['Remote', true],
    ])
    expect(list[1]!.offline!.lastOkAt).toBeGreaterThan(0)
  })

  it('warns on missing rosters, including first read, retains known bots and clears on recovery', async () => {
    let bad = true
    const d = discovery(async (args) => {
      if (verb(args) === 'environment list') return { environments: [{ id: 'env-1', name: 'Mini' }] }
      if (!args.includes('--environment=env-1')) return rosterOf([])
      if (bad) throw Error('unavailable')
      return rosterOf(['Remote'])
    }, () => undefined)
    const read = async () => {
      d.forget()
      return overviewFor({ discovery: d, overviews: overviewReader(async () => ({ items: [], worktrees: [], chats: [] }), () => undefined) })
    }
    await expect(read()).resolves.toMatchObject({ incomplete: true, bots: [] })
    bad = false
    await expect(read()).resolves.toMatchObject({ bots: [{ name: 'Remote', ok: true }] })
    bad = true
    await expect(read()).resolves.toMatchObject({ incomplete: true, bots: [{ name: 'Remote', ok: false }] })
    bad = false
    expect((await read()).incomplete).toBeUndefined()
  })

  it('shares one limit of four with the readers it is given', async () => {
    let active = 0
    let peak = 0
    const run = async () => {
      active++
      peak = Math.max(peak, active)
      await sleep(20)
      active--
      return { environments: [], bots: [] }
    }
    const limit = limited(run)
    const read = memo(run, limit)
    const d = discovery(limit)
    await Promise.all([...Array.from({ length: 6 }, (_, i) => read(['x', String(i)], 0)), d.all(), d.all()])
    expect(peak).toBeLessThanOrEqual(4)
  })
})

describe('the board warnings', () => {
  it('carry fixed words, and Orca’s message only goes to the log', async () => {
    const { readBot } = await import('../src/worker/read-bot')
    const run = async (args: string[]) => {
      const v = verb(args)
      if (v === 'bot item list') return { items: [], nextCursor: null }
      throw Error('RAWTEXT could not run at /Users/secret/place')
    }
    const logs: string[] = []
    const snapshot = await readBot(memo(run), found('Nova'), 'today', (m) => logs.push(m))
    expect(snapshot.warnings.length).toBe(3)
    expect(JSON.stringify(snapshot.warnings)).not.toMatch(/RAWTEXT|secret/)
    expect(logs.join('\n')).toMatch(/RAWTEXT/)
  })
})
