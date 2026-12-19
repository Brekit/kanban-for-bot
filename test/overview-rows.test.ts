// Which rows the Agents page shows for a bot: joins to live agents, folding, the 12 places.
import { describe, expect, it } from 'vitest'
import { chatInfos, liveAgents, type LiveAgent } from '../src/core/agents'
import type { Task } from '../src/core/model'
import { demoClock, demoOverview } from '../src/core/demo-overview'
import { task } from '../src/core/normalize'
import { buildBot, MAX_ROWS, type BotData } from '../src/core/overview'
import { clip } from '../src/core/overview-rows'

const NOW = 1_800_000_000_000
const MIN = 60_000
const HOUR = 60 * MIN
const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const iso = (ago: number) => new Date(NOW - ago).toISOString()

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
const link = (ref: string, state: string, extra: Record<string, unknown> = {}) => ({
  kind: 'dispatch',
  ref,
  title: 'Worker ' + ref,
  state,
  ...extra,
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
const bot = (d: BotData) => buildBot({ ref, data: d }, NOW)
const home = { id: 'home', title: 'Home', home: true, lastActivityAt: NOW - 3 * HOUR, lastAsked: null, lastSaid: null }

describe('dispatched workers, as Orca lists them', () => {
  it('shows a working worker that carries a parentPaneKey, next to an old finished agent of its workspace', () => {
    const agents = liveAgents({
      worktrees: [
        { worktreeId: 'home-w', displayName: 'nova-home', bot: 'Nova', botHome: true, agents: [] },
        {
          worktreeId: 'w-ws',
          displayName: 'ws-build',
          bot: 'Nova',
          botHome: false,
          agents: [
            { orcaSessionId: 'old', state: 'done', updatedAt: iso(30 * HOUR), taskTitle: 'Earlier job' },
            {
              orcaSessionId: 'new',
              parentPaneKey: 'pane-1',
              taskTitle: 'Worker ref-1',
              state: 'working',
              updatedAt: iso(MIN),
              toolName: 'Bash',
              toolInput: 'ls',
            },
          ],
        },
      ],
    }).agents
    const b = bot(
      data({
        chats: [home],
        tasks: [item(1, 'in_progress', { links: [link('ref-1', 'working', { startedAt: iso(10 * MIN) })] })],
        work: new Map([['ref-1', { workspace: 'ws-build', progress: null, agent: null }]]),
        agents,
      }),
    )
    const worker = b.agents.find((a) => a.key === 'worker:ref-1')
    expect(worker).toMatchObject({ state: 'working', tool: { name: 'Bash' } })
    expect(b.earlier).toBe(0)
    expect(b.agents.some((a) => a.key.startsWith('agent:'))).toBe(false)
  })

  it('shows a link Orca calls working as working or quiet, never idle, never folded, with no live agent', () => {
    const b = bot(
      data({
        chats: [home],
        tasks: [
          item(1, 'in_progress', {
            links: [
              link('fresh', 'working', { startedAt: iso(5 * MIN) }),
              link('silent', 'working', { startedAt: iso(3 * HOUR) }),
              link('gone', 'missing', { startedAt: iso(3 * HOUR) }),
            ],
          }),
        ],
      }),
    )
    const state = (k: string) => b.agents.find((a) => a.key === 'worker:' + k)?.state
    expect(state('fresh')).toBe('working')
    expect(state('silent')).toBe('quiet')
    expect(state('gone')).toBeUndefined()
    expect(b.earlier).toBe(1)
  })

  it('reserves live fields for unique running matches and uses progress by dispatch', () => {
    const links = [link('a', 'working'), link('b', 'working')]
    const work = new Map(['a', 'b'].map((id) => [id, { workspace: 'ws', progress: 'note-' + id, agent: 'codex' }]))
    const tool = { name: 'Edit', input: 'b.ts' }
    const show = (agents: LiveAgent[]) => bot(data({ tasks: [item(1, 'in_progress', { links })], work, agents })).agents
    const rows = show([live({ title: 'Worker a', state: 'done', tool }), live({ title: 'Worker b', tool })])
    const a = rows.find((r) => r.key === 'worker:a')!
    expect(a).toMatchObject({ state: 'working', agent: 'codex', said: 'note-a' })
    expect(a.tool).toBeUndefined()
    expect(rows.find((r) => r.key === 'worker:b')!.tool).toEqual(tool)
    links[0]!.title = 'Worker b'
    const tied = show([live({ title: 'Worker b', tool })])
    expect(tied.filter((r) => r.key.startsWith('worker:')).every((r) => !r.tool)).toBe(true)
    expect(tied.find((r) => r.key.startsWith('agent:'))?.tool).toEqual(tool)
  })

  it('gives a working worker the live agent, not a completed worker of the same workspace', () => {
    const b = bot(
      data({
        chats: [home],
        tasks: [
          item(1, 'in_progress', {
            links: [
              link('a', 'completed', { settledAt: iso(40 * MIN) }),
              link('b', 'working', { startedAt: iso(20 * MIN) }),
            ],
          }),
        ],
        work: new Map([
          ['a', { workspace: 'shared', progress: null, agent: null }],
          ['b', { workspace: 'shared', progress: null, agent: null }],
        ]),
        agents: [live({ workspaceName: 'shared', title: 'Worker b', tool: { name: 'Edit', input: 'b.ts' } })],
      }),
    )
    const byKey = Object.fromEntries(b.agents.map((a) => [a.key, a]))
    expect(byKey['worker:a']!.state).toBe('done')
    expect(byKey['worker:a']!.tool).toBeUndefined()
    expect(byKey['worker:b']).toMatchObject({ state: 'working', tool: { name: 'Edit' } })
  })

  it('does not turn the finished agent of a settled worker into a second row', () => {
    const b = bot(
      data({
        chats: [home],
        tasks: [item(1, 'in_progress', { links: [link('a', 'completed', { settledAt: iso(40 * MIN) })] })],
        work: new Map([['a', { workspace: 'shared', progress: null, agent: null }]]),
        agents: [live({ workspaceName: 'shared', state: 'done', outcome: 'success', updatedAt: NOW - 40 * MIN })],
      }),
    )
    expect(b.agents.map((a) => a.key).sort()).toEqual(['chat:home', 'worker:a'])
  })
})

describe('which rows fill the 12', () => {
  it('keeps the working dispatch behind another chat with eleven completed workers', () => {
    const links = Array.from({ length: 11 }, (_, i) => link('d' + i, 'completed', { settledAt: iso(MIN) }))
    const b = bot(data({
      chats: [home, { ...home, home: false, id: 'later', lastActivityAt: NOW - MIN }],
      tasks: [
        item(1, 'needs_you', { chat: home, links }),
        item(2, 'in_progress', { chat: { id: 'later', kind: 'chat', title: 'Next' }, links: [link('live', 'working')] }),
      ],
    }))
    expect(b.agents).toHaveLength(12)
    expect(b.agents.some((r) => r.key === 'worker:live')).toBe(true)
    expect(b.more).toBe(2)
  })

  it('folds old failed and stopped rows into the earlier line and counts how many failed', () => {
    const links = [
      ...Array.from({ length: 8 }, (_, i) => link('f' + i, 'failed', { settledAt: iso(29 * HOUR) })),
      ...Array.from({ length: 4 }, (_, i) => link('s' + i, 'stopped', { settledAt: iso(29 * HOUR) })),
      link('d', 'completed', { settledAt: iso(5 * HOUR) }),
      link('w1', 'working', { startedAt: iso(20 * MIN) }),
      link('w2', 'working', { startedAt: iso(20 * MIN) }),
    ]
    const b = bot(
      data({
        chats: [home],
        tasks: [item(1, 'in_progress', { links })],
        work: new Map([
          ['w1', { workspace: 'one', progress: null, agent: null }],
          ['w2', { workspace: 'two', progress: null, agent: null }],
        ]),
        agents: [live({ workspaceName: 'one', title: null }), live({ workspaceName: 'two', title: null, workspaceId: 'w2' })],
      }),
    )
    expect(b.earlier).toBe(13)
    expect(b.earlierFailed).toBe(12)
    expect(b.more).toBe(0)
    expect(b.agents.map((a) => a.state).sort()).toEqual(['idle', 'working', 'working'])
  })

  it('keeps a recent failure, after the live rows', () => {
    const b = bot(
      data({
        chats: [home],
        tasks: [item(1, 'in_progress', { links: [link('f', 'failed', { settledAt: iso(5 * MIN) })] })],
        agents: [live({ sessionId: 'x', workspaceName: 'other' })],
      }),
    )
    expect(b.agents.map((a) => a.state)).toEqual(['working', 'failed', 'idle'])
  })

  it('never folds an agent Orca calls working, however silent', () => {
    const b = bot(
      data({
        chats: [home],
        agents: [
          live({ sessionId: 'home', updatedAt: NOW - 61 * MIN }),
          live({ sessionId: 'z', workspaceId: 'z', workspaceName: 'z', updatedAt: NOW - 5 * HOUR }),
        ],
      }),
    )
    expect(b.earlier).toBe(0)
    expect(b.agents.map((a) => a.state)).toEqual(['quiet', 'quiet'])
  })

  it('has the Home row always, also without a home chat and with 12 busier rows', () => {
    const busy = Array.from({ length: 14 }, (_, i) =>
      live({ sessionId: 's' + i, workspaceId: 'w' + i, workspaceName: 'n' + i }),
    )
    const none = bot(data({ chats: [], tasks: [item(1, 'needs_you')] }))
    expect(none.agents).toMatchObject([{ kind: 'home', state: 'idle', title: 'Home' }])
    const full = bot(data({ chats: [home], agents: busy }))
    expect(full.agents).toHaveLength(MAX_ROWS)
    expect(full.agents.some((a) => a.kind === 'home')).toBe(true)
    expect(full.more).toBe(15 - MAX_ROWS)
  })

  it('ranks watching below working and quiet, and cuts it first', () => {
    const working = Array.from({ length: 10 }, (_, i) =>
      live({ sessionId: 'w' + i, workspaceId: 'w' + i, workspaceName: 'w' + i }),
    )
    const watching = Array.from({ length: 3 }, (_, i) =>
      live({
        sessionId: 'm' + i,
        workspaceId: 'm' + i,
        workspaceName: 'm' + i,
        mode: 'monitoring',
        updatedAt: NOW - 5 * HOUR,
      }),
    )
    const quiet = live({ sessionId: 'q', workspaceId: 'q', workspaceName: 'q', updatedAt: NOW - 30 * MIN })
    const b = bot(data({ chats: [home], agents: [...watching, quiet, ...working] }))
    const states = b.agents.map((a) => a.state)
    expect(states.indexOf('quiet')).toBeGreaterThan(states.lastIndexOf('working'))
    expect(states).not.toContain('watching')
    expect(b.more).toBe(3)
    expect(b.agents.some((a) => a.kind === 'home')).toBe(true)
  })
})

describe('a question and a prompt in one chat', () => {
  it('keeps the row as needs you and marks that the agent also waits on a prompt', () => {
    const b = bot(
      data({
        chats: [chatInfos({ chats: [{ id: 'home', home: true }] })[0]!],
        tasks: [item(1, 'needs_you', { chat: { id: 'home', kind: 'home', title: 'Home' } })],
        agents: [live({ sessionId: 'home', state: 'blocked' })],
      }),
    )
    expect(b.agents[0]).toMatchObject({ state: 'needs_you', prompt: true })
  })
})

describe('trimming', () => {
  it('cuts between graphemes: not inside an emoji, not before a combining mark', () => {
    const cut = clip('x'.repeat(118) + '😀' + 'y', 120)
    expect(lone.test(cut)).toBe(false)
    expect(cut.endsWith('…')).toBe(true)
    const accent = clip('x'.repeat(118) + 'é' + 'y', 120)
    expect(accent.includes('\u0301')).toBe(false)
    const family = clip('x'.repeat(117) + '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}' + 'y', 120)
    expect(lone.test(family)).toBe(false)
    expect(clip('short', 120)).toBe('short')
  })
})

describe('the demo', () => {
  it('has the same content, and so the same rev, between polls a moment apart', () => {
    const a = JSON.stringify(demoOverview())
    expect(JSON.stringify(demoOverview(demoClock(Date.now() + 2_000)))).toBe(a)
    expect(demoClock(NOW + 5)).toBe(demoClock(NOW))
  })
})
