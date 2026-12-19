// What the Agents page says about each agent, from what `orca` says; and how cheaply it is read.
import { describe, expect, it } from 'vitest'
import { chatInfos, liveAgents, type LiveAgent } from '../src/core/agents'
import { demoOverview } from '../src/core/demo-overview'
import type { Task } from '../src/core/model'
import { task } from '../src/core/normalize'
import { buildBot, counterOf, MAX_ROWS, stateOf, type BotData, type BotInput } from '../src/core/overview'
import { limited, memo } from '../src/worker/read-bot'
import { finishOverview, overviewReader } from '../src/worker/read-overview'
import type { FoundBot } from '../src/worker/discovery'

const NOW = 1_800_000_000_000
const MIN = 60_000

const live = (over: Partial<LiveAgent> = {}): LiveAgent => ({
  sessionId: null,
  workspaceId: 'w1',
  workspaceName: 'ws',
  bot: 'Nova',
  home: false,
  title: 'Agent',
  agent: 'codex',
  state: 'working',
  mode: null,
  startedAt: NOW - 30 * MIN,
  updatedAt: NOW - MIN,
  tool: null,
  said: null,
  interrupted: false,
  outcome: null,
  children: 0,
  ...over,
})
const item = (number: number, status: string, extra: Record<string, unknown> = {}): Task =>
  task({ number, uid: 'u' + number, title: 'Item ' + number, status, lastActivityAt: NOW - number * MIN, ...extra })
const data = (over: Partial<BotData> = {}): BotData => ({
  tasks: [],
  chats: [],
  work: new Map(),
  agents: [],
  truncated: false,
  ...over,
})
const ref = { id: 'b1', hostKey: 'local', name: 'Nova', agent: 'claude', paused: false, specialty: null }
const bot = (d: BotData | null, extra: Partial<BotInput> = {}) => buildBot({ ref, data: d, ...extra }, NOW)

describe('what an agent is doing', () => {
  it('follows the table, one rule at a time', () => {
    expect(stateOf(null, true, false, NOW)).toBe('needs_you')
    expect(stateOf(live({ state: 'blocked' }), false, false, NOW)).toBe('needs_orca')
    expect(stateOf(live({ state: 'waiting' }), false, false, NOW)).toBe('needs_orca')
    expect(stateOf(live(), false, false, NOW)).toBe('working')
    expect(stateOf(live({ updatedAt: NOW - 10 * MIN }), false, false, NOW)).toBe('working')
    expect(stateOf(live({ updatedAt: NOW - 10 * MIN - 1 }), false, false, NOW)).toBe('quiet')
    expect(stateOf(live({ mode: 'monitoring' }), false, false, NOW)).toBe('watching')
    expect(stateOf(null, false, true, NOW)).toBe('waiting')
    expect(stateOf(live({ state: 'done', outcome: 'error' }), false, false, NOW)).toBe('failed')
    expect(stateOf(live({ interrupted: true }), false, false, NOW)).toBe('interrupted')
    expect(stateOf(live({ state: 'done', outcome: 'cancellation' }), false, false, NOW)).toBe('interrupted')
    expect(stateOf(live({ state: 'done', outcome: 'success' }), false, false, NOW)).toBe('done')
    expect(stateOf(null, false, false, NOW)).toBe('idle')
  })

  it('counts each state under one filter', () => {
    expect(counterOf('needs_orca')).toBe('needs')
    expect(counterOf('quiet')).toBe('working')
    expect(counterOf('watching')).toBe('waiting')
    expect(counterOf('never_started')).toBe('failed')
    expect(counterOf('interrupted')).toBe('failed')
  })
})

describe('the agents of a bot', () => {
  const chats = [
    {
      id: 'home',
      title: 'Home',
      home: true,
      lastActivityAt: NOW - 90 * MIN,
      lastAsked: null,
      lastSaid: 'Done for today',
    },
    { id: 'c1', title: 'Web app', home: false, lastActivityAt: NOW - 5 * MIN, lastAsked: null, lastSaid: null },
    { id: 'c2', title: 'Old chat', home: false, lastActivityAt: NOW - 9 * 60 * MIN, lastAsked: null, lastSaid: null },
  ]

  it('has the Home row always, chats with a live agent or an open item, and no other chat', () => {
    const b = bot(
      data({
        chats,
        tasks: [item(7, 'in_progress', { chat: { id: 'c1', kind: 'chat', title: 'Web app' } })],
        agents: [live({ sessionId: 'c1', tool: { name: 'Bash', input: 'ls' } })],
      }),
    )
    expect(b.agents.map((a) => a.key)).toEqual(['chat:c1', 'chat:home'])
    expect(b.agents[0]).toMatchObject({ state: 'working', item: { number: 7 }, tool: { name: 'Bash', input: 'ls' } })
    expect(b.agents[1]).toMatchObject({ kind: 'home', state: 'idle', said: 'Done for today' })
  })

  it('puts the workers of an open item under its chat and tells never started, failed and finished', () => {
    const links = [
      { kind: 'dispatch', ref: 'w-a', title: 'A', state: 'working' },
      { kind: 'dispatch', ref: 'w-b', title: 'B', state: 'failed', reason: 'Out of disk', settledAt: NOW - 2 * MIN },
      { kind: 'dispatch', ref: 'w-c', title: 'C', neverStarted: true, state: 'unknown' },
      { kind: 'dispatch', ref: 'w-d', title: 'D', state: 'completed', settledAt: NOW - 5 * 60 * MIN },
    ]
    const b = bot(
      data({
        chats,
        tasks: [item(7, 'in_progress', { chat: { id: 'c1', kind: 'chat', title: 'Web app' }, links })],
        work: new Map([['w-a', { workspace: 'ws', progress: null, agent: 'codex' }]]),
        agents: [live({ sessionId: 'c1' }), live({ workspaceName: 'ws', title: 'A', tool: { name: 'Edit', input: 'a.ts' } })],
      }),
    )
    const byKey = Object.fromEntries(b.agents.map((a) => [a.key, a]))
    expect(byKey['worker:w-a']).toMatchObject({ parent: 'chat:c1', state: 'working', tool: { name: 'Edit' } })
    expect(byKey['worker:w-b']).toMatchObject({ state: 'failed', reason: 'Out of disk' })
    expect(byKey['worker:w-c']).toMatchObject({ state: 'never_started' })
    // Finished over an hour ago: one line, not a row.
    expect(byKey['worker:w-d']).toBeUndefined()
    expect(b.earlier).toBe(1)
    // The workers follow their chat, what is live first, before the next chat.
    expect(b.agents.map((a) => a.key)).toEqual(['chat:c1', 'worker:w-a', 'worker:w-b', 'worker:w-c', 'chat:home'])
  })

  it('keeps 12 rows and says how many more; shows other agents of this bot from the last day only', () => {
    const agents = Array.from({ length: 20 }, (_, i) =>
      live({ sessionId: 's' + i, workspaceId: 'w' + i, workspaceName: 'n' + i, updatedAt: NOW - (i + 1) * MIN }),
    )
    const stale = live({ sessionId: 'old', workspaceId: 'wold', updatedAt: NOW - 25 * 60 * MIN })
    const b = bot(data({ chats: [chats[0]!], agents: [...agents, stale] }))
    expect(b.agents).toHaveLength(MAX_ROWS)
    expect(b.more).toBe(21 - MAX_ROWS)
    expect(b.agents.some((a) => a.key === 'agent:old')).toBe(false)
  })

  it('lists questions oldest first with their event ids, and keeps one that has decisions but no text', () => {
    const q = (eventId: string, decisions: unknown[]) => ({ eventId, text: '', decisions })
    const b = bot(
      data({
        tasks: [
          item(1, 'needs_you', {
            lastActivityAt: NOW - MIN,
            lastEventId: 'e9',
            version: 4,
            question: q('e9', [{ question: 'Which?', replies: [{ label: 'A' }] }]),
          }),
          item(2, 'needs_you', { lastActivityAt: NOW - 50 * MIN, question: null }),
        ],
      }),
    )
    expect(b.needs.map((n) => n.number)).toEqual([2, 1])
    expect(b.needs[1]).toMatchObject({ version: 4, lastEventId: 'e9', question: { eventId: 'e9', text: '' } })
    expect(b.counts.needs_you).toBe(2)
  })

  it('trims what it sends: titles 120, said and asked 200, tool input 80, question text 8000', () => {
    const long = 'x'.repeat(9000)
    const b = bot(
      data({
        chats: [{ ...chats[0]!, lastAsked: long, lastSaid: null }],
        tasks: [item(1, 'needs_you', { title: long, question: { text: long, decisions: [] } })],
        agents: [live({ sessionId: 'home', tool: { name: 'Bash', input: long }, said: long })],
      }),
    )
    expect(b.needs[0]!.title.length).toBe(120)
    expect(b.needs[0]!.question!.text.length).toBe(8000)
    expect(b.agents[0]!.tool!.input.length).toBe(80)
    expect(b.agents[0]!.said!.length).toBe(200)
    expect(b.agents[0]!.asked!.length).toBe(200)
  })

  it('says so when a bot cannot be read, without its error text', () => {
    expect(bot(null, { error: 'unreadable', lastOkAt: NOW - 3 * MIN })).toMatchObject({
      ok: false,
      error: 'unreadable',
      lastOkAt: NOW - 3 * MIN,
      agents: [],
    })
  })
})

describe('reading it all, cheaply', () => {
  const found = (name: string, id: string): FoundBot =>
    ({
      host: { key: 'local', label: 'Here', args: [] },
      bot: { id, name, agent: 'claude', paused: false, specialty: null, server: null },
    }) as FoundBot
  function fakeRun() {
    const calls: { args: string[]; at: number }[] = []
    let active = 0
    let peak = 0
    const run = async (args: string[]) => {
      calls.push({ args, at: Date.now() })
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 15))
      active--
      if (args[0] === 'worktree')
        return {
          worktrees: [
            {
              worktreeId: 'w1',
              displayName: 'ws',
              bot: 'Nova',
              agents: [{ orcaSessionId: 'c1', state: 'working', updatedAt: NOW, conversationName: 'Chat' }],
            },
            { worktreeId: 'w2', displayName: 'free', agents: [{ state: 'working' }] },
          ],
        }
      if (args[1] === 'item')
        return {
          items: [{ number: 1, uid: 'u1', title: 'T', status: 'needs_you', lastActivityAt: NOW }],
          nextCursor: null,
        }
      if (args[1] === 'chats') return { chats: [{ id: 'c1', title: 'Chat', home: true }] }
      if (args[1] === 'work') return { items: [] }
      throw Error('unexpected ' + args.join(' '))
    }
    return { run, calls, peak: () => peak }
  }

  it('runs at most four orca at once and one worktree ps per computer, however many bots', async () => {
    const fake = fakeRun()
    const read = overviewReader(memo(fake.run), () => undefined)
    const bots = Array.from({ length: 8 }, (_, i) => found(i === 0 ? 'Nova' : 'Bot' + i, 'id' + i))
    const overview = await read(bots)
    expect(overview.bots).toHaveLength(8)
    expect(overview.others).toBe(1)
    expect(fake.calls.filter((c) => c.args[0] === 'worktree')).toHaveLength(1)
    expect(fake.peak()).toBeLessThanOrEqual(4)
    expect(fake.calls.some((c) => c.args.includes('--since=24h'))).toBe(true)
  })

  it('shares one computation between viewers, and keeps each cache tier for its time', async () => {
    const fake = fakeRun()
    const read = overviewReader(memo(fake.run), () => undefined)
    const bots = [found('Nova', 'id0')]
    await Promise.all([read(bots), read(bots), read(bots)])
    expect(fake.calls.length).toBe(4)
    await read(bots)
    expect(fake.calls.length).toBe(4)
  })

  it('does not let one unreadable bot fail the others', async () => {
    const fake = fakeRun()
    const failing = async (args: string[]) => {
      if (args.some((a) => a === '--bot=Bad')) throw Error('Command failed: orca bot item list --bot=Bad #k=SECRET')
      return fake.run(args)
    }
    const logs: string[] = []
    const overview = await overviewReader(memo(failing), (l) => logs.push(l))([found('Nova', 'a'), found('Bad', 'b')])
    expect(overview.bots.map((b) => b.ok)).toEqual([true, false])
    expect(JSON.stringify(overview)).not.toMatch(/Command failed|SECRET/)
  })

  it('hashes the content without the clock, and answers "unchanged" for a page that has it', () => {
    const content = demoOverview(NOW)
    const a = finishOverview(content, { version: 'v', answers: { mode: 'off' }, now: 1 })
    const b = finishOverview(content, { version: 'v', answers: { mode: 'off' }, now: 999 })
    expect(a.rev).toBe(b.rev)
    expect(finishOverview(content, { version: 'v', answers: { mode: 'off' }, since: a.rev })).toMatchObject({
      unchanged: true,
      bots: [],
    })
    expect(finishOverview(content, { version: 'v', answers: { mode: 'off' }, since: 'old' }).bots).toHaveLength(4)
  })

  it('parses the shapes of worktree ps and chats', () => {
    const agents = liveAgents({
      truncated: true,
      worktrees: [
        {
          worktreeId: 'w',
          displayName: 'n',
          bot: 'Nova',
          botHome: true,
          agents: [
            {
              orcaSessionId: 's',
              state: 'working',
              workingMode: 'monitoring',
              toolName: 'Bash',
              toolInput: 'ls',
              children: [{}, {}],
              mainAgent: { outcome: 'success' },
            },
            // A subagent: no session of its own, counted in its parent's children.
            { parentPaneKey: 'p', state: 'working' },
            // A dispatched worker: Orca gives it a parentPaneKey too, but also its own session and title.
            { parentPaneKey: 'p', orcaSessionId: 'dispatched', taskTitle: 'Build it', state: 'working' },
          ],
        },
      ],
    })
    expect(agents.truncated).toBe(true)
    expect(agents.agents.map((a) => a.sessionId)).toEqual(['s', 'dispatched'])
    expect(agents.agents[0]).toMatchObject({
      mode: 'monitoring',
      tool: { name: 'Bash', input: 'ls' },
      children: 2,
      home: true,
      outcome: 'success',
    })
    expect(
      chatInfos({
        chats: [
          { id: 'a', home: true, closed: false, lastSaid: 'Hi' },
          { id: 'b', closed: true },
        ],
      }),
    ).toEqual([{ id: 'a', title: 'Home', home: true, lastActivityAt: null, lastAsked: null, lastSaid: 'Hi' }])
  })

  it('limits any runner', async () => {
    let active = 0
    let peak = 0
    const run = limited(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 3))
      active--
      return null
    }, 2)
    await Promise.all(Array.from({ length: 9 }, () => run([])))
    expect(peak).toBe(2)
  })
})
