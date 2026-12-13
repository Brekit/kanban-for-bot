// A laptop paired as a client of an Orca server ("Studio") where the bots live. What is
// reproduced here is what Orca 1.4.288's sources say such a client sees:
// - the worker runs on the laptop, with the laptop's home folder;
// - `workspace.list` is the laptop's own catalog and has no row for Studio's workspaces;
// - `workspace.readContext` still names the focused Studio workspace by its `folder:` id, and
//   the window opens files in it by that id;
// - the laptop's `orca bot list` mirrors Studio's bots with `server.on`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaWorkerApi } from 'orca/worker'
import { BOT_ID } from './fixtures'

const HOME_ID = 'folder:00000000-0000-4000-8000-000000000001'
const SERVER_HOME = '/Users/server-user/.orca/bots/nova'

const cli = {
  environments: [{ id: 'env-studio', name: 'Studio' }] as { id: string; name: string }[] | Error,
  missing: false,
  /** Whether the laptop's own `bot list` mirrors Studio's bots, and whether Studio has any yet. */
  mirror: true,
  created: true,
  calls: [] as string[][],
  /** What the setup terminal on Studio replies to `ensure`. */
  ensure: { ok: true } as Record<string, unknown>,
}
const serverPs = {
  worktrees: [
    {
      worktreeId: HOME_ID,
      bot: 'Nova',
      botHome: true,
      path: SERVER_HOME,
      displayName: 'Nova',
      hostId: 'local',
      agents: [],
    },
  ],
}
const laptopPs = {
  worktrees: [
    {
      worktreeId: 'repo-1::/Users/laptop-user/code/site',
      path: '/Users/laptop-user/code/site',
      displayName: 'site',
      agents: [],
    },
  ],
}
function answer(args: string[]): unknown {
  cli.calls.push(args)
  // As long as the real message, which lists every folder it searched.
  if (cli.missing)
    throw Error(
      `Cannot find the orca command line tool (looked in ${Array.from({ length: 12 }, (_, i) => `/Users/laptop-user/folder-${i}/bin`).join(', ')}).`,
    )
  const at = args.indexOf('--environment')
  const env = at >= 0 ? args[at + 1] : null
  const cmd = args
    .filter((a) => !a.startsWith('-'))
    .slice(0, 3)
    .join(' ')
  if (cmd.startsWith('environment list')) {
    if (cli.environments instanceof Error) throw cli.environments
    return { environments: cli.environments }
  }
  if (cmd.startsWith('bot list')) {
    if (env && env !== 'Studio' && !(cli.environments as { id: string }[]).some((e) => e.id === env))
      throw Error(`Unknown Orca server in --environment ${env}.`)
    if (env) return { bots: cli.created ? [{ id: BOT_ID, name: 'Nova' }] : [] }
    const mirrored = cli.mirror && cli.created
    return {
      bots: mirrored ? [{ id: BOT_ID, name: 'Nova', server: { name: 'Studio', on: 'Studio' } }] : [],
      unreachable: [],
    }
  }
  if (cmd.startsWith('worktree ps')) return env ? serverPs : laptopPs
  if (cmd.startsWith('bot item list')) return { items: [], nextCursor: null }
  if (cmd.startsWith('terminal create')) return { terminal: { handle: 'term-1', hostPlatform: 'linux' } }
  if (cmd.startsWith('terminal read'))
    return {
      terminal: { status: 'running', tail: [`KFB[${Buffer.from(JSON.stringify(cli.ensure)).toString('base64')}]BFK`] },
    }
  if (cmd.startsWith('terminal close')) return {}
  throw Error('unexpected command: ' + args.join(' '))
}
vi.mock('../src/worker/cli', () => ({
  runner: (_configured: unknown, log: (l: string) => void) => async (args: string[]) => {
    try {
      return answer(args)
    } catch (error) {
      log(`cli: orca ${args.join(' ')} failed: ${String(error)}`)
      throw error
    }
  },
}))

function laptop(options: { editorOpen?: Error } = {}) {
  const commands = new Map<string, () => Promise<unknown>>()
  const host: [string, Record<string, unknown>][] = []
  const logs: string[] = []
  const api = {
    settings: { get: async () => ({}), onDidChange: () => undefined },
    log: (line: string) => logs.push(line),
    panels: { handle: () => undefined, post: () => undefined },
    commands: { register: (name: string, fn: () => Promise<unknown>) => commands.set(name, fn) },
    events: { on: () => undefined },
    host: {
      call: async (name: string, params: Record<string, unknown>) => {
        host.push([name, params])
        // Orca's own limits (plugin-status-bar-item-contribution.ts, plugin-host-api.ts).
        if (
          name === 'statusBar.update' &&
          (String(params.text ?? '').length > 64 || String(params.tooltip ?? '').length > 256)
        )
          throw Error('statusBar.update: too big')
        if (
          name === 'notifications.show' &&
          (String(params.title).length > 120 || String(params.body ?? '').length > 1000)
        )
          throw Error('notifications.show: too big')
        if (name === 'workspace.readContext')
          return { workspaceId: HOME_ID, displayName: 'Nova', branch: '', terminals: [] }
        // The laptop's own catalog: Studio's workspaces are not in it.
        if (name === 'workspace.list')
          return {
            workspaces: [
              {
                id: 'repo-1::/Users/laptop-user/code/site',
                path: '/Users/laptop-user/code/site',
                hostId: null,
                kind: 'worktree',
              },
            ],
          }
        if (name === 'editor.open' && options.editorOpen) throw options.editorOpen
        if (name === 'notifications.show') return { delivered: false }
        return { opened: true }
      },
    },
  }
  return { api: api as unknown as OrcaWorkerApi, commands, host, logs }
}

describe('on a laptop paired with an Orca server', () => {
  let stop: (() => void) | undefined
  const home = process.env.HOME
  beforeEach(() => {
    process.env.HOME = '/Users/laptop-user'
    cli.environments = [{ id: 'env-studio', name: 'Studio' }]
    cli.missing = false
    cli.mirror = true
    cli.created = true
    cli.calls.length = 0
    cli.ensure = { ok: true }
  })
  afterEach(() => {
    stop?.()
    process.env.HOME = home
  })
  const start = async (m: ReturnType<typeof laptop>) => {
    stop = await (await import('../src/worker/index')).default(m.api, async () => undefined)
    return (command = 'kanban-for-bot.tab') => m.commands.get(command)!()
  }

  it('opens the board in the focused bot home on Studio by its folder id, without workspace.list', async () => {
    const m = laptop()
    const result = await (await start(m))()
    expect(result).toBe("Opened Nova's board.")
    expect(m.host.filter(([n]) => n === 'workspace.open' || n === 'editor.open')).toEqual([
      ['workspace.open', { workspaceId: HOME_ID }],
      ['editor.open', { workspaceId: HOME_ID, path: 'Tasks.botboard' }],
    ])
    expect(m.host.some(([n]) => n === 'workspace.list')).toBe(false)
    // Read on Studio, never on the laptop's own catalog. The board file is made there, through a
    // terminal in the bot's home that is closed again, before the window is asked to open it.
    const create = cli.calls.find((a) => a[0] === 'terminal' && a[1] === 'create')!
    expect(create).toContain('env-studio')
    expect(create[create.indexOf('--worktree') + 1]).toBe(HOME_ID)
    expect(cli.calls.some((a) => a[0] === 'terminal' && a[1] === 'close')).toBe(true)
    expect(cli.calls.filter((a) => a[0] === 'worktree').every((a) => a.includes('--environment'))).toBe(true)
    expect(m.logs).toContain(`open: home ${SERVER_HOME} is workspace ${HOME_ID}`)
    expect(m.logs).toContain('open: editor.open ok')
  })

  it('reaches Studio through the roster mirror when the environment list has nothing', async () => {
    cli.environments = []
    const m = laptop()
    expect(await (await start(m))()).toBe("Opened Nova's board.")
    expect(cli.calls.some((a) => a[0] === 'worktree' && a.join(' ').includes('--environment Studio'))).toBe(true)
    expect(m.logs).toContain('discovery: Nova lives on Studio; reached with --environment Studio')
  })

  it('finds a bot created a moment ago, without waiting for what it read before to expire', async () => {
    cli.created = false
    const m = laptop()
    const run = await start(m)
    expect(String(await run())).toContain('Found no bots')
    cli.created = true
    expect(await run()).toBe("Opened Nova's board.")
  })

  it('follows a server that was paired again under another id', async () => {
    cli.mirror = false
    const m = laptop()
    const run = await start(m)
    expect(await run()).toBe("Opened Nova's board.")
    cli.environments = [{ id: 'env-studio-again', name: 'Studio' }]
    expect(await run()).toBe("Opened Nova's board.")
    expect(cli.calls.filter((a) => a[0] === 'terminal' && a[1] === 'create').at(-1)).toContain('env-studio-again')
  })

  it('ends a quoted cause with one period', async () => {
    cli.created = false
    cli.environments = Error('Orca is not running.')
    const result = String(await (await start(laptop()))())
    expect(result).toContain('Orca is not running.')
    expect(result).not.toContain('..')
  })

  it('does not ask the window to open a board file that could not be made on Studio', async () => {
    cli.ensure = { ok: false, error: 'EACCES: permission denied' }
    const m = laptop()
    const result = String(await (await start(m))())
    expect(result).toMatch(/Could not create .*Tasks.botboard for Nova on Studio: EACCES/)
    expect(m.host.some(([n]) => n === 'editor.open')).toBe(false)
  })

  it('says why in the status bar, the log and a notification when the CLI is missing', async () => {
    cli.missing = true
    const m = laptop()
    const result = String(await (await start(m))('kanban-for-bot.web'))
    expect(result).toMatch(/Found no bots.*Cannot find the orca command line tool/)
    const bar = m.host.filter(([n]) => n === 'statusBar.update').at(-1)![1]
    expect(bar).toMatchObject({ text: 'Kanban for Bot: could not open', tone: 'danger', icon: 'error' })
    expect(String(bar.tooltip)).toContain('Cannot find the orca command line tool')
    expect(m.host.some(([n, p]) => n === 'notifications.show' && String(p.body).includes('Cannot find'))).toBe(true)
    expect(m.logs.some((l) => l.startsWith('failed: Found no bots'))).toBe(true)
    expect(m.logs).toContain('notifications.show: the system did not show the notification')
    expect(m.logs.filter((l) => l.includes('too big'))).toEqual([])
  })

  it('names the failed step when the window refuses to open the file', async () => {
    const m = laptop({ editorOpen: Error('This window does not list folder:00000000') })
    const result = String(await (await start(m))())
    expect(result).toContain('Tasks.botboard')
    expect(result).toContain('This window does not list')
    expect(m.logs).toContain('open: editor.open failed: This window does not list folder:00000000')
    expect(m.host.filter(([n]) => n === 'statusBar.update').at(-1)![1]).toMatchObject({ tone: 'danger' })
  })
})
