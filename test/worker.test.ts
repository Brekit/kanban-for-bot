import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Snapshot } from '../src/core/model'
import * as f from './fixtures'
import { start } from './activate'

const calls: string[][] = []
// Every CLI read the worker makes, answered from the fixtures. Anything that would write fails.
function answer(args: string[]): unknown {
  calls.push(args)
  const has = (flag: string, value?: string) => {
    return args.some((a) => (value === undefined ? a === flag || a.startsWith(flag + '=') : a === `${flag}=${value}`))
  }
  const cmd = args
    .filter((a) => !a.startsWith('-'))
    .slice(0, 3)
    .join(' ')
  if (cmd.startsWith('environment list')) return { environments: [] }
  if (cmd.startsWith('bot list')) return f.roster
  // The roster's other bot is a paired server's; it has no items here.
  if (cmd.startsWith('bot item list') && has('--bot', 'Mirror')) return { items: [], nextCursor: null }
  if (cmd.startsWith('bot item list')) {
    if (has('--status', 'needs_you'))
      return { items: f.openItems.items.filter((i) => i.status === 'needs_you'), nextCursor: null }
    if (has('--status', 'done,canceled')) return f.closedItems
    return f.openItems
  }
  if (cmd.startsWith('bot chats')) return f.chats
  if (cmd.startsWith('bot work list')) return f.work
  if (cmd.startsWith('worktree ps')) return f.worktrees
  if (cmd.startsWith('orchestration worker-show')) return f.workerShow
  if (cmd.startsWith('orchestration task-list')) return f.taskList
  if (cmd.startsWith('orchestration gate-list')) return f.gateList
  throw Error('unexpected command: ' + args.join(' '))
}
vi.mock('../src/worker/cli', () => ({ runner: () => async (args: string[]) => answer(args) }))

type Handler = (input: never, meta: { panel: { id: string } }) => Promise<unknown>
function fakeOrca(settings: Record<string, unknown> = {}) {
  let changed = () => {}
  const handlers = new Map<string, Handler>()
  const commands = new Map<string, () => Promise<unknown>>()
  const posts: [string, unknown][] = []
  const hostCalls: [string, unknown][] = []
  const api = {
    settings: { get: async () => ({ ...settings }), onDidChange: (listener: () => void) => (changed = listener) },
    log: () => undefined,
    panels: {
      handle: (name: string, fn: Handler) => handlers.set(name, fn),
      post: (name: string, data: unknown) => posts.push([name, data]),
    },
    host: {
      call: async (name: string, data: Record<string, unknown>) => {
        hostCalls.push([name, data])
        if (
          name === 'statusBar.update' &&
          (String(data.text ?? '').length > 64 || String(data.tooltip ?? '').length > 256)
        )
          throw Error('statusBar.update: too big')
        return null
      },
    },
    commands: { register: (name: string, fn: () => Promise<unknown>) => commands.set(name, fn) },
    events: { on: () => undefined },
  }
  const request = (name: string, input: unknown, id = 'p1') => handlers.get(name)!(input as never, { panel: { id } })
  const setDemo = async (demo: boolean) => {
    settings.demo = demo
    changed()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return { api: api as unknown as OrcaWorkerApi, request, commands, posts, hostCalls, setDemo }
}

describe('worker', () => {
  let stop: (() => void) | undefined
  beforeEach(() => {
    calls.length = 0
  })
  afterEach(() => stop?.())

  it('reads one bot’s board: items, chats, workspaces and orchestration, all read-only', async () => {
    const orca = fakeOrca()
    stop = await start(orca.api)
    const reply = (await orca.request('board.get', { botId: f.BOT_ID, bot: 'Nova', range: 'all' })) as {
      snapshot: Snapshot
    }
    const s = reply.snapshot
    expect(s.tasks.map((t) => t.number).sort()).toEqual([60, 70, 80, 84, 85, 86, 87])
    const live = s.tasks.find((t) => t.number === 84)!.workers.find((w) => w.ref === 'dsp_b')!
    expect(live.workspace?.name).toBe('sync-round')
    expect(live.workspace?.children[0]?.agents[0]?.state).toBe('blocked')
    expect(live.orchestration?.deps[0]?.title).toBe('Migrate DB')
    expect(s.chats.map((c) => c.id)).toContain('chat-front')
    expect(orca.posts.some(([name]) => name === 'board.changed')).toBe(true)
    const verbs = calls.map((a) =>
      a
        .filter((x) => !x.startsWith('-'))
        .slice(0, 3)
        .join(' '),
    )
    expect(
      verbs.every((v) =>
        /^(environment list|bot list|bot item list|bot chats|bot work list|worktree ps|orchestration (worker-show|task-list|gate-list))/.test(
          v,
        ),
      ),
    ).toBe(true)
  })

  it('opens Orca’s own item view for an answer, and the status bar counts what needs you', async () => {
    const opened: string[] = []
    const orca = fakeOrca()
    stop = await start(orca.api, async (url) => void opened.push(url))
    const text = await orca.request('board.open', { botId: f.BOT_ID, bot: 'Nova', kind: 'item', number: 85 })
    expect(opened).toEqual([`orca://bot/${f.BOT_ID}?botItem=85`])
    expect(String(text)).toMatch(/#85/)
    await vi.waitFor(() => expect(orca.hostCalls.some(([n]) => n === 'statusBar.update')).toBe(true))
    const bar = orca.hostCalls.find(([n]) => n === 'statusBar.update')![1] as {
      text: string
      tooltip: string
      tone: string
    }
    expect(bar).toMatchObject({ text: 'Needs you 1', tone: 'warning' })
    expect(bar.tooltip).toContain('Nova #85')
    // One question waiting: the command goes straight to it.
    await orca.commands.get('kanban-for-bot.needs-you')!()
    expect(opened.at(-1)).toBe(`orca://bot/${f.BOT_ID}?botItem=85`)
  })

  it('serves demo data without touching the CLI for the board', async () => {
    const orca = fakeOrca({ demo: true })
    stop = await start(orca.api)
    const reply = (await orca.request('board.get', { botId: 'x', bot: 'Demo bot', range: 'week' })) as {
      snapshot: Snapshot
    }
    expect(reply.snapshot.demo).toBe(true)
    expect(reply.snapshot.bot.name).toBe('Nova')
    expect(reply.snapshot.bot.id).toBe('demo-nova')
    expect(calls.filter((a) => a[0] === 'bot')).toEqual([])
  })

  it('retires the cached board and the old panel when switching into and back out of demo', async () => {
    const orca = fakeOrca({ answers: true })
    stop = await start(orca.api)
    const board = { botId: f.BOT_ID, bot: 'Nova', range: 'today' }
    await expect(orca.request('board.get', board)).resolves.toMatchObject({ snapshot: { bot: { id: f.BOT_ID } } })
    await orca.setDemo(true)
    expect(orca.posts.at(-1)).toEqual(['board.changed', { botId: '', rev: '', demo: true }])
    const before = calls.length
    await orca.request('board.refresh', board)
    await expect(orca.request('board.get', board)).resolves.toMatchObject({ demo: true, snapshot: { bot: { id: 'demo-nova' } } })
    await orca.setDemo(false)
    await expect(orca.request('board.mode', {})).resolves.toEqual({ demo: true })
    await expect(orca.request('overview.get', {})).resolves.toMatchObject({ overview: { answers: { why: 'demo' } } })
    await expect(orca.request('board.open', { ...board, kind: 'item', number: 85 })).resolves.toMatch(/^Demo/)
    await expect(orca.request('answer.send', {})).resolves.toMatchObject({ status: 403, body: { code: 'demo' } })
    expect(calls).toHaveLength(before)
    expect(orca.hostCalls.slice(-2).every(([, data]) => JSON.stringify(data).includes('Open Kanban'))).toBe(true)
    await expect(orca.request('board.mode', {}, 'new')).resolves.toEqual({ demo: false })
    await expect(orca.request('board.get', board, 'new')).resolves.toMatchObject({ snapshot: { bot: { id: f.BOT_ID } } })
  })

  it('serves demo data for a board file that asks for it, with the setting off', async () => {
    const orca = fakeOrca()
    stop = await start(orca.api)
    const reply = (await orca.request('board.get', {
      botId: 'demo-fast-developer',
      bot: 'Fast Developer',
      demo: true,
      range: 'week',
    })) as { snapshot: Snapshot }
    expect(reply.snapshot.demo).toBe(true)
    expect(reply.snapshot.bot.name).toBe('Fast Developer')
    expect(calls.filter((a) => a[0] === 'bot' && a[1] === 'item' && a.includes('Fast Developer'))).toEqual([])
    expect(
      String(
        await orca.request('board.open', {
          botId: 'demo-fast-developer',
          bot: 'Fast Developer',
          demo: true,
          kind: 'item',
          number: 101,
        }),
      ),
    ).toMatch(/^Demo/)
  })

  it('sends a big board in byte-safe chunks that join back exactly', async () => {
    const big = {
      ...f.openItems,
      items: f.openItems.items.map((i) => ({ ...i, description: 'Описание 😀 '.repeat(40_000) })),
    }
    const orca = fakeOrca()
    stop = await start(orca.api)
    const original = f.openItems.items
    ;(f.openItems as { items: unknown[] }).items = big.items
    try {
      const reply = (await orca.request('board.get', { botId: f.BOT_ID, bot: 'Nova', range: 'all', fresh: true })) as {
        rev: string
        chunks: number
      }
      expect(reply.chunks).toBeGreaterThan(1)
      const parts: string[] = []
      for (let index = 0; index < reply.chunks; index++) {
        const { data } = (await orca.request('board.chunk', { rev: reply.rev, index })) as { data: string }
        expect(Buffer.byteLength(JSON.stringify({ output: { data } }))).toBeLessThan(1024 * 1024)
        parts.push(data)
      }
      const snapshot = JSON.parse(parts.join('')) as Snapshot
      expect(snapshot.tasks.find((t) => t.number === 84)!.description).toBe(big.items[0]!.description)
    } finally {
      f.openItems.items = original
    }
  })
})
