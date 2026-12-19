// The web board as a tab of Orca's browser: which `orca` commands run, in which workspace, and what
// the owner is told when no tab can be made. The commands and their answers are those of Orca 1.4.313.
import { describe, expect, it, vi } from 'vitest'
import { BOARD, FOLDER, fakeOrca, fakeRun, HOME, LINK, type Tab } from './tab-fixtures'
import { TabCommandError, type TabRunner } from '../src/worker/tab'
import { openInOrcaTab, openWhere, selectorOf, TabError, withoutKey } from '../src/worker/browser-tab'
import { webCommands } from '../src/worker/web-commands'
import type { FoundBot } from '../src/worker/discovery'

describe('opening the board as an Orca tab', () => {
  it('names a workspace the way the CLI selects it', () => {
    expect(selectorOf('repo-1::/Users/someone/code/site')).toBe(HOME)
    expect(selectorOf(FOLDER)).toBe(FOLDER)
    expect(selectorOf('identity:abc')).toBe('identity:abc')
    expect(withoutKey(`could not load ${LINK} now`)).toBe(`could not load ${BOARD}/#… now`)
    expect(openWhere(undefined)).toBe('orca')
    expect(openWhere('browser')).toBe('browser')
    expect(openWhere('nonsense')).toBe('orca')
  })

  it('opens a new tab in the workspace in front, with the key in the link', async () => {
    const world = fakeRun({ tabs: {}, local: [HOME] })
    expect(
      await openInOrcaTab({ orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }, LINK),
    ).toBe('opened')
    const create = world.calls.find((a) => a[0] === 'tab' && a[1] === 'create')!
    expect(create).toEqual(['tab', 'create', `--url=${LINK}`, '--focus', `--worktree=${HOME}`])
  })

  it('shows the tab it opened instead of adding another, also when Orca has not loaded it yet', async () => {
    const world = fakeRun({ tabs: {}, local: [HOME] })
    const o = { orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }
    expect(await openInOrcaTab(o, LINK)).toBe('opened')
    world.calls.length = 0
    expect(await openInOrcaTab(o, LINK)).toBe('reused')
    expect(world.summary()).toEqual(['tab list', 'tab switch'])
    expect(world.calls[1]).toEqual(['tab', 'switch', '--page=page-1', '--focus', `--worktree=${HOME}`])
    // A restored tab that is not loaded yet still exists: shown, not replaced.
    world.tabs[`|${HOME}`]![0]!.loaded = false
    world.calls.length = 0
    expect(await openInOrcaTab(o, LINK)).toBe('reused')
    expect(world.summary()).toEqual(['tab list', 'tab switch'])
  })

  it('does not compare addresses: the page takes its key out of the address, so a tab at the bare address is not trusted', async () => {
    const world = fakeRun({
      tabs: { [`|${HOME}`]: [{ browserPageId: 'page-1', url: `${BOARD}/#bot=bot-1`, loaded: true }] },
      local: [HOME],
    })
    // Opened before this plugin started (or by hand): closed, and a new one opened with this link.
    const o = { orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }
    expect(await openInOrcaTab(o, LINK)).toBe('opened')
    expect(world.summary()).toEqual(['tab list', 'tab close', 'tab create'])
    expect(world.calls[1]).toEqual(['tab', 'close', '--page=page-1', `--worktree=${HOME}`])
  })

  it('does not reuse the remembered tab once the owner has taken it to another site', async () => {
    const world = fakeRun({ tabs: {}, local: [HOME] })
    const o = { orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }
    expect(await openInOrcaTab(o, LINK)).toBe('opened')
    world.tabs[`|${HOME}`]![0]!.url = 'https://example.com/somewhere-else'
    world.calls.length = 0
    expect(await openInOrcaTab(o, LINK)).toBe('opened')
    expect(world.summary()).toEqual(['tab list', 'tab close', 'tab create'])
    expect(world.tabs[`|${HOME}`]!.map((t) => t.url)).toEqual([LINK])
  })

  it('replaces the tab when the link is another one, and opens a new one when the tab is gone', async () => {
    const world = fakeRun({ tabs: {}, local: [HOME] })
    const o = { orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }
    await openInOrcaTab(o, LINK)
    world.calls.length = 0
    expect(await openInOrcaTab(o, `${LINK}&demo=1`)).toBe('opened')
    expect(world.summary()).toEqual(['tab list', 'tab close', 'tab create'])
    // The owner closed it meanwhile.
    world.tabs[`|${HOME}`]!.length = 0
    world.calls.length = 0
    expect(await openInOrcaTab(o, `${LINK}&demo=1`)).toBe('opened')
    expect(world.summary()).toEqual(['tab list', 'tab create'])
  })

  it('does not take a tab on another address for the board', async () => {
    const world = fakeRun({
      tabs: { [`|${HOME}`]: [{ browserPageId: 'page-1', url: 'http://100.64.0.7:3000/' }] },
      local: [HOME],
    })
    expect(
      await openInOrcaTab({ orca: fakeOrca().api, tab: world.run, log: () => undefined, memory: new Map() }, LINK),
    ).toBe('opened')
  })

  it('asks the paired server when the workspace in front is one of its folders', async () => {
    const world = fakeRun({ tabs: {}, local: [HOME], servers: ['Studio'] })
    const log: string[] = []
    const o = { orca: fakeOrca(FOLDER).api, tab: world.run, log: (l: string) => log.push(l), memory: new Map() }
    expect(await openInOrcaTab(o, LINK, ['Studio'])).toBe('opened')
    expect(world.calls.at(-1)).toEqual([
      'tab',
      'create',
      `--url=${LINK}`,
      '--focus',
      `--worktree=${FOLDER}`,
      '--environment=Studio',
    ])
    // The second press finds that tab on the same server and reuses it.
    expect(await openInOrcaTab(o, LINK, ['Studio'])).toBe('reused')
    expect(log.some((l) => l.includes('does not list the focused workspace'))).toBe(true)
  })

  it('says so when no workspace is in front or none lists it', async () => {
    const world = fakeRun({ tabs: {}, local: [] })
    await expect(
      openInOrcaTab({ orca: fakeOrca(undefined).api, tab: world.run, log: () => undefined, memory: new Map() }, LINK),
    ).rejects.toThrow(TabError)
    await expect(
      openInOrcaTab({ orca: fakeOrca(FOLDER).api, tab: world.run, log: () => undefined, memory: new Map() }, LINK),
    ).rejects.toThrow(/workspace in front is on another computer/)
  })

  it('passes on any other failure of the CLI, in its fixed words', async () => {
    const tab: TabRunner = async () => {
      throw new TabCommandError('orca_unavailable')
    }
    await expect(openInOrcaTab({ orca: fakeOrca().api, tab, log: () => undefined }, LINK)).rejects.toThrow(
      'Orca could not be reached to open a browser tab',
    )
  })
})

describe('the Kanban button and where it opens the board', () => {
  const found = {
    host: { key: 'env-1', label: 'Studio', args: ['--environment', 'Studio'] },
    bot: { id: 'bot-1', name: 'Nova' },
  } as unknown as FoundBot
  function commands(
    where: 'orca' | 'browser',
    world: { tabs: Record<string, Tab[]>; local: string[]; servers?: string[] },
    failOpen = false,
    tabOverride?: TabRunner,
  ) {
    const fake = fakeRun(world)
    const orca = fakeOrca(HOME.slice(3), (name) => (name === 'notifications.show' ? { delivered: true } : null))
    const opened: string[] = []
    const logs: string[] = []
    const boards = webCommands({
      orca: orca.api,
      web: {
        open: async () => ({ origin: BOARD, key: 'SECRET', started: false }),
        stop: async () => undefined,
      } as never,
      read: (async () => ({})) as never,
      discovery: {
        forget: () => undefined,
        all: async () => [found],
        find: async () => found,
        problems: () => [],
      } as never,
      status: { clearAlert: () => undefined },
      opener: async (url) => {
        if (failOpen) throw Error(`no browser for ${url}`)
        opened.push(url)
      },
      tab: tabOverride ?? fake.run,
      ownTab: async () => {
        throw Error('no own tab in this test')
      },
      memory: new Map(),
      where: () => where,
      log: (l) => logs.push(l),
      demo: () => false,
      defaultBot: () => '',
      report: async (error) => (error instanceof Error ? error.message : String(error)),
    })
    return { boards, opened, logs, host: orca.host, calls: fake.calls }
  }

  it('opens an Orca tab, not the system browser, by default', async () => {
    const t = commands('orca', { tabs: {}, local: [HOME] })
    expect(await t.boards.open(found)).toContain('Opened the Kanban page in an Orca tab (read-only).')
    expect(t.opened).toEqual([])
    expect(t.calls.find((a) => a[1] === 'create')).toContain(`--url=${LINK}`)
    expect(t.logs.join('\n')).not.toContain('SECRET')
  })

  it('opens the system browser when that is the setting, and for its own command', async () => {
    const t = commands('browser', { tabs: {}, local: [HOME] })
    expect(await t.boards.open(found)).toContain('Opened the Kanban page in the browser (read-only).')
    expect(t.opened).toEqual([LINK])
    expect(t.calls).toEqual([])
    const u = commands('orca', { tabs: {}, local: [HOME] })
    expect(await u.boards.open(found, 'browser')).toContain('Opened the Kanban page in the browser (read-only).')
    expect(u.opened).toEqual([LINK])
    expect(u.calls).toEqual([])
  })

  it('falls back to the system browser and tells why, without the key', async () => {
    const t = commands('orca', { tabs: {}, local: [] })
    const result = await t.boards.open(found)
    expect(t.opened).toEqual([LINK])
    expect(result).toContain('Opened the Kanban page in the browser (read-only).')
    // A server workspace is in front: the plugin's own tab was tried (this test's stand-in fails), and the
    // read link in the browser says why it only reads and where answering works.
    expect(result).toContain('plugin’s own tab')
    expect(result).not.toContain('Orca could not find')
    const note = t.host.find(([n]) => n === 'notifications.show')![1] as { body: string }
    expect(note.body).toContain('opened read-only')
    expect(JSON.stringify([result, note, t.logs])).not.toContain('SECRET')
  })

  it('says which Orca setting is off, and notifies once per reason, not on every press', async () => {
    const t = commands('orca', { tabs: {}, local: [HOME] }, false, () => {
      throw new TabCommandError('browser_use_disabled')
    })
    const first = await t.boards.open(found)
    const second = await t.boards.open(found)
    for (const result of [first, second]) {
      expect(result).toContain('Opened the Kanban page in the browser (read-only).')
      expect(result).toContain('Settings > Browser > Agent Browser Use')
    }
    expect(t.opened).toEqual([LINK, LINK])
    const told = t.host.filter(([n, a]) => n === 'notifications.show' && String((a as { body: string }).body).includes('instead'))
    expect(told).toHaveLength(1)
  })

  it('still says what failed when neither a tab nor a browser can open it', async () => {
    const t = commands('orca', { tabs: {}, local: [] }, true)
    const result = await t.boards.open(found)
    expect(result).toContain('could not open a browser')
    expect(result).not.toContain('SECRET')
  })
})

vi.setConfig({ testTimeout: 10_000 })
