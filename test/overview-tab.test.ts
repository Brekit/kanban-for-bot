// The plugin tab's Agents view: the Demo setting, and a computer that cannot be run at all.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OrcaWorkerApi } from 'orca/worker'
import { start } from './activate'

const calls: string[][] = []
let fail: string | null = null
vi.mock('../src/worker/cli', () => ({
  runner: () => async (args: string[]) => {
    calls.push(args)
    if (fail) throw Error(fail)
    return { environments: [], bots: [], worktrees: [], items: [], chats: [] }
  },
}))

type Handler = (input: never, meta: { panel: { id: string } }) => Promise<unknown>
function fakeOrca(settings: Record<string, unknown>) {
  const handlers = new Map<string, Handler>()
  const api = {
    settings: { get: async () => settings, onDidChange: () => undefined },
    log: () => undefined,
    panels: { handle: (name: string, fn: Handler) => handlers.set(name, fn), post: () => undefined },
    host: { call: async () => null },
    commands: { register: () => undefined },
    events: { on: () => undefined },
  }
  return {
    api: api as unknown as OrcaWorkerApi,
    ask: (input: unknown, id = 'p1') => handlers.get('overview.get')!(input as never, { panel: { id } }),
    block: () => handlers.get('answer.block')!({} as never, { panel: { id: 'p1' } }),
  }
}

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  calls.length = 0
  fail = null
})

describe('overview.get in the plugin tab', () => {
  it('answers with demo data and runs no orca when the Demo setting is on', async () => {
    const orca = fakeOrca({ demo: true })
    stop = await start(orca.api)
    const before = calls.length
    const reply = (await orca.ask({ since: null })) as { overview: { answers: { why: string }; bots: unknown[] } }
    expect(reply.overview.answers.why).toBe('demo')
    expect(reply.overview.bots.length).toBeGreaterThan(0)
    expect(calls.length).toBe(before)
  })

  it('a block from an Orca tab lasts through polls and leaves a new panel available', async () => {
    const orca = fakeOrca({ answers: true })
    stop = await start(orca.api)
    await expect(orca.ask({})).resolves.toMatchObject({ overview: { answers: { mode: 'choices', until: expect.any(Number) } } })
    await orca.ask({}, 'p2')
    await orca.block()
    for (const id of ['p1', 'p2'])
      await expect(orca.ask({}, id)).resolves.toMatchObject({ overview: { answers: { mode: 'off', why: 'read_only' } } })
    await expect(orca.ask({}, 'p3')).resolves.toMatchObject({ overview: { answers: { mode: 'choices' } } })
  })

  it('marks an incomplete first read instead of claiming there are no questions', async () => {
    const orca = fakeOrca({})
    stop = await start(orca.api)
    fail = 'Cannot find the orca command line tool'
    await expect(orca.ask({ since: null })).resolves.toMatchObject({ overview: { bots: [], incomplete: true } })
  })
})
