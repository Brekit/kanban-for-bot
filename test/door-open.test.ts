// Which link the Orca tab gets: the plugin's own door first, and the read door when the tab does
// not reach it. The commands and answers are those of Orca 1.4.313's tab commands.
import { describe, expect, it, vi } from 'vitest'
import type { OrcaWorkerApi } from 'orca/worker'
import type { FoundBot } from '../src/worker/discovery'
import { argsOf, TabCommandError, type TabRunner } from '../src/worker/tab'
import type { OpenWhere } from '../src/worker/browser-tab'
import { webCommands } from '../src/worker/web-commands'

const HOME = 'id:repo-1::/work/site'
const BOARD = 'http://100.64.0.7:47615'
const DOOR = 'http://127.0.0.1:47616'
const TICKET = 'Z'.repeat(43)
const found = {
  host: { key: 'local', label: 'Studio', args: [] },
  bot: { id: 'bot-1', name: 'Nova' },
} as unknown as FoundBot

function setup(
  exchanged: boolean,
  doorUp = true,
  opts: {
    demo?: boolean
    server?: boolean
    /** Orca has no workspace in front. */
    nothingInFront?: boolean
    /** A server's folder that is no bot's home is in front: this computer's catalog does not list it either. */
    folder?: boolean
    where?: OpenWhere
    ownFails?: boolean | string
    float?: { ok: boolean; text: string }
  } = {},
) {
  const calls: string[][] = []
  const tabs: { browserPageId: string; url: string }[] = []
  const tab: TabRunner = async (verb, flags) => {
    calls.push(argsOf(verb, flags).slice(0, -1))
    const cmd = verb.join(' ')
    // This computer's own catalog does not list a paired server's workspace.
    if (cmd === 'tab list' && (opts.server || opts.folder) && !flags.environment)
      throw new TabCommandError('selector_not_found')
    if (cmd === 'tab list') return { tabs }
    if (cmd === 'tab create') {
      tabs.push({ browserPageId: 'page-1', url: String(flags.url) })
      return { browserPageId: 'page-1' }
    }
    if (cmd === 'goto') tabs[0]!.url = String(flags.url)
    return {}
  }
  const logs: string[] = []
  const web = {
    open: vi.fn(async () => ({ origin: BOARD, key: 'SECRET', started: false })),
    stop: async () => undefined,
  }
  const waits: number[] = []
  const own: string[] = []
  const opened: string[] = []
  const notes: string[] = []
  const updates: { text: string; tone: string; tooltip: string }[] = []
  const ended: string[] = []
  const floats: string[] = []
  let issued = 0
  const boards = webCommands({
    orca: {
      log: () => undefined,
      host: {
        call: async (name: string, arg?: { body?: string }) => {
          if (name === 'statusBar.update') updates.push(arg as unknown as (typeof updates)[number])
          if (name === 'notifications.show') {
            notes.push(String(arg?.body))
            return { delivered: false }
          }
          if (name === 'workspace.readContext') return { workspaceId: opts.nothingInFront ? null : HOME.slice(3) }
          return null
        },
      },
    } as unknown as OrcaWorkerApi,
    web: web as never,
    read: async (args) => ({
      worktrees: args.includes('--environment=studio') ? [{ worktreeId: HOME.slice(3) }] : [],
    }),
    discovery: {
      forget: () => undefined,
      hosts: async () => [{ key: 'studio', label: 'Studio', args: ['--environment=studio'] }],
      all: async () => [found],
      find: async () => found,
      problems: () => [],
    } as never,
    status: { clearAlert: () => undefined },
    opener: async (url) => void opened.push(url),
    ...(opts.float ? { float: async () => (floats.push('float'), opts.float!) } : {}),
    ownTab: async (f) => {
      if (opts.ownFails) throw Error(typeof opts.ownFails === 'string' ? opts.ownFails : 'no home workspace')
      own.push(f.bot.id)
    },
    tab,
    memory: new Map(),
    door: () =>
      doorUp
        ? {
            origin: DOOR,
            pingKey: 'k'.repeat(64),
            issue: () => (issued++, { ticket: TICKET, id: `abc${issued}` }),
            end: (id: string) => void ended.push(id),
            exchanged: async (_id, ms) => (waits.push(ms), exchanged),
          }
        : null,
    where: () => opts.where ?? 'orca',
    log: (l) => logs.push(l),
    demo: () => opts.demo === true,
    defaultBot: () => '',
    report: async (error) => {
      const message = error instanceof Error ? error.message : String(error)
      notes.push(message)
      return message
    },
  })
  return { boards, updates, calls, tabs, logs, web, waits, own, opened, notes, ended, floats, issued: () => issued }
}

describe('the Orca tab and the local door', () => {
  it('omits the live selection and computer from demo links and status hints on both routes', async () => {
    const local = setup(true, true, { demo: true })
    await local.boards.open(found)
    expect(local.tabs[0]!.url).toBe(`${DOOR}/#t=${TICKET}&demo=1`)
    const browser = setup(false, false, { where: 'browser', demo: true })
    await browser.boards.open(found)
    expect(browser.opened[0]).toMatch(/&demo=1$/)
    expect(browser.opened[0]).not.toContain('bot-1')
    expect(JSON.stringify([...local.updates, ...browser.updates])).not.toMatch(/Studio|Nova/)
  })

  it('opens the tab on the door with a ticket, and stays there when the ticket is traded', async () => {
    const t = setup(true)
    expect(await t.boards.open(found)).toBe('Opened the Kanban page in an Orca tab.')
    expect(t.tabs[0]!.url).toBe(`${DOOR}/#t=${TICKET}&bot=bot-1`)
    expect(t.calls.some((a) => a[0] === 'goto')).toBe(false)
    expect(t.waits[0]).toBeGreaterThanOrEqual(1_000)
    expect(t.waits[0]).toBeLessThanOrEqual(10_000)
    expect(t.logs).toContain('web: the Orca tab reached the local door')
    expect(t.logs.join('\n')).not.toContain(TICKET)
    expect(t.logs.join('\n')).not.toContain('SECRET')
  })

  it('ends the session of the page a new press replaces, and never one that was not traded', async () => {
    const t = setup(true)
    await t.boards.open(found)
    expect(t.ended).toEqual([])
    await t.boards.open(found)
    expect(t.ended).toEqual(['abc1'])
    await t.boards.open(found)
    expect(t.ended).toEqual(['abc1', 'abc2'])
    const none = setup(false)
    await none.boards.open(found)
    await none.boards.open(found)
    expect(none.ended).toEqual([])
  })

  it('takes the same tab to the read door when the ticket is not traded in time', async () => {
    const t = setup(false)
    expect(await t.boards.open(found)).toContain('Opened the Kanban page in an Orca tab (read-only).')
    const go = t.calls.find((a) => a[0] === 'goto')!
    expect(go).toContain('--page=page-1')
    expect(go).toContain(`--url=${BOARD}/#k=SECRET&bot=bot-1`)
    expect(t.calls.filter((a) => a[1] === 'create')).toHaveLength(1)
    expect(t.tabs).toHaveLength(1)
    expect(t.logs).toContain('web: the Orca tab did not reach the local door; taking it to the read door')
    expect(t.logs.join('\n')).not.toContain('SECRET')
    expect(t.logs.join('\n')).not.toContain(TICKET)
  })

  it('uses the read door as before when the plugin has no door', async () => {
    const t = setup(true, false)
    await t.boards.open(found)
    expect(t.tabs[0]!.url).toBe(`${BOARD}/#k=SECRET&bot=bot-1`)
  })

  describe('the workspace in front and the openIn setting', () => {
    it('opens the plugin’s own tab, with no door and no browser tab, when the workspace in front is on a paired server', async () => {
      const t = setup(true, true, { server: true })
      expect(await t.boards.open(found)).toContain('plugin’s own tab')
      expect(t.own).toEqual(['bot-1'])
      expect(t.issued()).toBe(0)
      expect(t.calls.some((a) => a[1] === 'create')).toBe(false)
      expect(t.web.open).not.toHaveBeenCalled()
      expect(t.opened).toEqual([])
    })
    it('uses the door in a browser tab when the workspace in front is the desktop’s own', async () => {
      const t = setup(true, true, { server: false })
      await t.boards.open(found)
      expect(t.own).toEqual([])
      expect(t.issued()).toBe(1)
      expect(t.tabs[0]!.url).toBe(`${DOOR}/#t=${TICKET}&bot=bot-1`)
    })
    it('openIn = tab: always the plugin’s own tab, even with a local workspace in front', async () => {
      const t = setup(true, true, { where: 'tab' })
      expect(await t.boards.open(found)).toContain('plugin’s own tab')
      expect(t.own).toEqual(['bot-1'])
      expect(t.issued()).toBe(0)
      expect(t.calls).toEqual([])
    })
    it('openIn = browser: the system browser, no tab of any kind', async () => {
      const t = setup(true, true, { where: 'browser', server: true })
      expect(await t.boards.open(found)).toContain('Opened the Kanban page in the browser (read-only).')
      expect(t.opened).toEqual([`${BOARD}/#k=SECRET&bot=bot-1`])
      expect(t.own).toEqual([])
      expect(t.calls).toEqual([])
    })
    it('falls back to the read link in the browser, saying why, when the own tab cannot be opened for a server workspace', async () => {
      const t = setup(true, true, { server: true, ownFails: true })
      const text = await t.boards.open(found)
      expect(t.opened).toEqual([`${BOARD}/#k=SECRET&bot=bot-1`])
      expect(text).toContain('(read-only)')
      expect(text).toContain('plugin’s own tab')
    })
    it('puts the cause into the result and the notification, in plain words, with no code, path or key', async () => {
      const t = setup(true, true, {
        server: true,
        ownFails:
          "Could not create Tasks.botboard for Nova on Studio: EACCES: permission denied, open '/home/dev/.orca/bots/nova/Tasks.botboard'",
      })
      const text = await t.boards.open(found)
      const note = t.notes.find((n) => n.includes('opened read-only')) ?? ''
      for (const said of [text, note]) {
        expect(said).toContain('cannot be written to')
        expect(said).toContain('Tasks.botboard could not be created')
        expect(said).not.toMatch(/EACCES|\/home\/dev|SECRET/)
      }
      expect(text).toContain('Nova on Studio')
      expect(note).toContain('To answer a bot from the board')
    })
    it('says the cause when openIn = tab and the tab cannot be made, and when the text of the cause is another', async () => {
      const t = setup(true, true, {
        where: 'tab',
        ownFails: 'Orca on Studio lists no home workspace for Nova. Open the bot once in Orca there.',
      })
      expect(await t.boards.open(found)).toBe(
        'The plugin’s own tab could not be opened: Orca on Studio lists no home workspace for Nova. Open the bot once in Orca there.',
      )
    })
    it('says why a read-only page opened, in the result and once in a notification', async () => {
      const t = setup(false)
      const text = await t.boards.open(found)
      expect(text).toContain('To answer a bot from the board, use the plugin’s own tab')
      expect(t.notes.filter((n) => n.includes('opened read-only'))).toHaveLength(1)
      await t.boards.open(found)
      expect(t.notes.filter((n) => n.includes('opened read-only'))).toHaveLength(1)
    })
  })
})

describe('openIn = float', () => {
  it('opens the floating window and nothing else when the window takes the page', async () => {
    const t = setup(true, true, {
      where: 'float',
      float: { ok: true, text: 'Opened the Kanban page in the floating window.' },
    })
    expect(await t.boards.open(found)).toBe('Opened the Kanban page in the floating window.')
    expect(t.floats).toEqual(['float'])
    expect(t.calls).toEqual([])
    expect(t.issued()).toBe(0)
    expect(t.opened).toEqual([])
  })

  it('does what orca does, and says why, when the window cannot be used', async () => {
    const t = setup(true, true, {
      where: 'float',
      float: { ok: false, text: 'The floating window is only available on macOS.' },
    })
    const text = await t.boards.open(found)
    expect(text).toContain('The floating window is only available on macOS.')
    expect(text).toContain('Opened the Kanban page in an Orca tab.')
    expect(t.tabs[0]!.url).toContain(`${DOOR}/#t=`)
    expect(t.notes.some((n) => n.includes('only available on macOS'))).toBe(true)
  })

  it('does the same on a paired server: its plugin tab, with the reason in front', async () => {
    const t = setup(true, true, {
      where: 'float',
      server: true,
      float: {
        ok: false,
        text: 'Kanban Float is not installed on this Mac: the Kanban for Bot page on GitHub says how to build it.',
      },
    })
    const text = await t.boards.open(found)
    expect(text).toContain('not installed')
    expect(text).toContain('plugin’s own tab')
    expect(t.own).toEqual(['bot-1'])
  })

  it('keeps a visible reason through repeated openings when the system drops notifications', async () => {
    for (const t of [
      setup(true, true, { where: 'float', float: { ok: false, text: 'Kanban Float has not shown the page yet.' } }),
      setup(true, true, { server: true, ownFails: 'EACCES' }),
    ]) {
      for (let i = 0; i < 2; i++) {
        await t.boards.open(found)
        const update = t.updates.at(-1)!
        expect(update.text).toMatch(/Float did not respond|no write access/)
        expect(update.tooltip).toMatch(/not shown|cannot be written/)
        expect(update.tooltip).not.toMatch(/SECRET|EACCES|\/home\//)
      }
      expect(t.notes).toHaveLength(1)
    }
  })

  it('reports just one error when both Float and the fallback fail', async () => {
    for (const server of [true, false]) {
      const t = setup(false, true, {
        where: 'float',
        server,
        ownFails: true,
        float: { ok: false, text: 'Kanban Float has not shown the page yet.' },
      })
      t.web.open.mockRejectedValueOnce(Error('Board unavailable'))
      expect(await t.boards.open(found)).toBe('Board unavailable')
      expect(t.notes).toEqual(['Board unavailable'])
    }
  })

  it('restores a neutral button with current text and tooltip after success on each route', async () => {
    for (const where of ['tab', 'orca', 'browser', 'float'] as const) {
      const t = setup(true, true, { where, float: { ok: true, text: 'Window opened.' } })
      await t.boards.open(found)
      expect(t.updates.at(-1)).toMatchObject({ text: 'Kanban', tone: 'neutral', tooltip: 'Open Kanban for Bot' })
    }
  })

  it('says it once as a notification, and every time in the result', async () => {
    const t = setup(true, true, { where: 'float', float: { ok: false, text: 'Reason.' } })
    await t.boards.open(found)
    await t.boards.open(found)
    expect(t.notes.filter((n) => n === 'Reason.')).toHaveLength(1)
  })

  it('without a hand-over at all behaves as orca and says so', async () => {
    const t = setup(true, true, { where: 'float' })
    expect(await t.boards.open(found)).toContain('The floating window is not available here.')
  })
})

describe('the two places nobody could produce on the pair', () => {
  it('a server folder that is no bot’s home in front: the bot found without the focus, in the plugin’s own tab, no door', async () => {
    const t = setup(true, true, { folder: true })
    const text = await t.boards.open()
    expect(text).toBe('Opened the Kanban page in the plugin’s own tab.')
    expect(t.own).toEqual(['bot-1'])
    expect(t.issued()).toBe(0)
    expect(t.tabs).toEqual([])
    expect(t.opened).toEqual([])
  })

  it('no workspace in front: the plugin’s own tab (it switches to the bot’s home itself), no door and no browser', async () => {
    const t = setup(true, true, { nothingInFront: true })
    const text = await t.boards.open()
    expect(text).toBe('Opened the Kanban page in the plugin’s own tab.')
    expect(t.own).toEqual(['bot-1'])
    expect(t.issued()).toBe(0)
    expect(t.calls).toEqual([])
    expect(t.opened).toEqual([])
    expect(t.logs.some((l) => l.includes('no workspace is in front'))).toBe(true)
  })

  it('no workspace in front and the own tab cannot be made: the read link in the browser, with the cause', async () => {
    const t = setup(true, true, { nothingInFront: true, ownFails: 'Orca on Studio lists no home workspace for Nova.' })
    const text = await t.boards.open()
    expect(text).toContain('(read-only)')
    expect(text).toContain('Orca on Studio lists no home workspace for Nova')
    expect(t.opened).toEqual([`${BOARD}/#k=SECRET&bot=bot-1`])
  })
})
