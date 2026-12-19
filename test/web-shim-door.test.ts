// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:47616/"}
// The page on the plugin's own door: a ticket in the link is traded for a session token, leaves the
// address first, and "Open in Orca" goes through the plugin instead of an orca:// link.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const TICKET = 'T'.repeat(43)
const TOKEN = 'S'.repeat(43)
interface Call {
  path: string
  method: string
  headers: Record<string, string>
  body: string
}
const calls: Call[] = []
let others: { status: number; body: object } = { status: 200, body: { bots: [{ id: 'bot-1', name: 'Nova' }], ok: true } }

type Orca = {
  document: { get(): Promise<unknown> }
  storage: { get(name: string): Promise<unknown> }
  plugin: { request(name: string, input: Record<string, unknown>): Promise<unknown> }
}

async function loadPage(
  hash: string,
  trade: { ok: boolean; status: number; body: object } = { ok: true, status: 200, body: { token: TOKEN } },
) {
  vi.resetModules()
  calls.length = 0
  history.replaceState(null, '', '/' + hash)
  const addressAtFirstFetch: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => {
      addressAtFirstFetch.push(location.hash)
      calls.push({ path, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ?? '' })
      if (path === '/api/session') return { ...trade, json: async () => trade.body }
      return { ok: others.status < 400, status: others.status, headers: new Headers(), json: async () => others.body }
    }),
  )
  await import('../ui/web-shim')
  return { orca: (globalThis as unknown as { orca: Orca }).orca, addressAtFirstFetch }
}

beforeEach(() => {
  others = { status: 200, body: { bots: [{ id: 'bot-1', name: 'Nova' }], ok: true } }
  sessionStorage.clear()
})

describe('a ticket in the link', () => {
  it('remembers a window hand-over even before reading the roster and forgets it on a fresh overview ticket', async () => {
    const session = { ok: true, status: 200, body: { token: TOKEN, window: true } }
    const first = await loadPage(`#t=${TICKET}`, { ...session, body: { ...session.body, bot: 'bot-1' } })
    await first.orca.plugin.request('float.state', {})
    expect(calls.map((c) => c.path)).toEqual(['/api/session'])
    expect(location.hash).toBe('#bot=bot-1')
    const reload = await loadPage(location.hash)
    expect(await reload.orca.storage.get('view-mode')).toBe('board')
    const overview = await loadPage('#t=overview', session)
    await overview.orca.document.get()
    expect(await overview.orca.storage.get('view-mode')).toBeNull()
    const again = await loadPage(location.hash)
    expect(await again.orca.storage.get('view-mode')).toBeNull()
  })

  it('leaves the address before the first request and is traded once for a token kept in session storage', async () => {
    const { orca, addressAtFirstFetch } = await loadPage(`#t=${TICKET}&bot=bot-1`)
    expect(location.hash).toBe('#bot=bot-1')
    await orca.document.get()
    expect(addressAtFirstFetch.every((h) => !h.includes(TICKET))).toBe(true)
    expect(calls[0]).toMatchObject({ path: '/api/session', method: 'POST' })
    expect(JSON.parse(calls[0]!.body)).toEqual({ ticket: TICKET })
    expect(calls[1]!.headers.authorization).toBe('Bearer ' + TOKEN)
    expect(sessionStorage.getItem('kanban-for-bot:key')).toBe(TOKEN)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TICKET)
    expect(document.cookie).not.toContain(TOKEN)
    expect(location.href).not.toContain(TOKEN)
  })

  it('shows what the door says when the ticket was already used, and does not retry it', async () => {
    const { orca } = await loadPage(`#t=${TICKET}`, {
      ok: false,
      status: 409,
      body: { error: 'This link was already used. Press Kanban in Orca.' },
    })
    await expect(orca.document.get()).rejects.toThrow('This link was already used')
    expect(calls.filter((c) => c.path === '/api/session')).toHaveLength(1)
  })

  it('asks the plugin to open an item, sending only ids, and does not navigate to orca://', async () => {
    const { orca } = await loadPage(`#t=${TICKET}&bot=bot-1`)
    const assign = vi.fn()
    Object.defineProperty(location, 'assign', { value: assign, configurable: true })
    await orca.plugin.request('board.open', { kind: 'item', botId: 'bot-1', bot: 'Nova', number: 41 })
    const open = calls.find((c) => c.path === '/api/open')!
    expect(open.method).toBe('POST')
    expect(open.headers.authorization).toBe('Bearer ' + TOKEN)
    expect(JSON.parse(open.body)).toEqual({ botId: 'bot-1', number: 41 })
    expect(assign).not.toHaveBeenCalled()
  })

  it('still uses the orca:// link on a page from the read door', async () => {
    const { orca } = await loadPage('#k=KEY-KEY-KEY&bot=bot-1')
    const assign = vi.fn()
    Object.defineProperty(location, 'assign', { value: assign, configurable: true })
    await orca.plugin.request('board.open', { kind: 'item', botId: 'bot-1', bot: 'Nova', number: 41 })
    expect(assign).toHaveBeenCalledWith(expect.stringContaining('orca://bot/bot-1'))
    expect(calls.some((c) => c.path === '/api/open')).toBe(false)
  })

  it('prefers a ticket in the address to a token the tab still holds, and ends the old session', async () => {
    sessionStorage.setItem('kanban-for-bot:key', 'O'.repeat(43))
    sessionStorage.setItem('kanban-for-bot:door', '1')
    const { orca } = await loadPage(`#t=${TICKET}&bot=bot-1`)
    await orca.document.get()
    const end = calls.find((c) => c.path === '/api/session/end')!
    expect(end.headers.authorization).toBe('Bearer ' + 'O'.repeat(43))
    const used = calls.filter((c) => c.path !== '/api/session' && c.path !== '/api/session/end')
    expect(used.every((c) => c.headers.authorization === 'Bearer ' + TOKEN)).toBe(true)
    expect(sessionStorage.getItem('kanban-for-bot:key')).toBe(TOKEN)
  })
})

describe('a session the door no longer knows', () => {
  const gone = { status: 401, body: { error: 'This page has no live session. Press Kanban in Orca.', code: 'no_session' } }

  it('says so, forgets the dead key and asks nothing more', async () => {
    const { orca } = await loadPage(`#t=${TICKET}&bot=bot-1`)
    await orca.document.get()
    others = gone
    const asks = () => calls.length
    await expect(orca.plugin.request('overview.get', {})).rejects.toMatchObject({ kind: 'key' })
    const after = asks()
    await expect(orca.plugin.request('overview.get', {})).rejects.toMatchObject({ kind: 'key' })
    await expect(orca.plugin.request('board.get', { botId: 'bot-1', range: 'today' })).rejects.toMatchObject({ kind: 'key' })
    expect(asks()).toBe(after)
    expect(sessionStorage.getItem('kanban-for-bot:key')).toBeNull()
  })

  it('in the floating window it names the way back to the window, and elsewhere the Kanban button', async () => {
    const tab = await loadPage(`#t=${TICKET}&bot=bot-1`)
    await tab.orca.document.get()
    others = gone
    await expect(tab.orca.plugin.request('overview.get', {})).rejects.toThrow('Kanban button in Orca')
    sessionStorage.clear()
    const win = await loadPage(`#t=${TICKET}&bot=bot-1`, { ok: true, status: 200, body: { token: TOKEN, window: true } })
    others = { status: 200, body: { bots: [{ id: 'bot-1', name: 'Nova' }], ok: true } }
    await win.orca.document.get()
    others = gone
    await expect(win.orca.plugin.request('overview.get', {})).rejects.toThrow(
      'Open the board from Orca: press “Floating window” on the Kanban page, or run the command “Open Kanban for Bot in the floating window”.',
    )
    // A reload of the same window keeps knowing it is the window.
    const again = await loadPage('#bot=bot-1')
    others = gone
    await expect(again.orca.plugin.request('overview.get', {})).rejects.toThrow('Floating window')
  })

  it('shows the demo when the door says its Demo data setting is on, also after a reload of the page', async () => {
    const first = await loadPage(`#t=${TICKET}&bot=bot-1`, { ok: true, status: 200, body: { token: TOKEN, demo: true } })
    await first.orca.document.get()
    const asked = calls.length
    const board = (await first.orca.plugin.request('board.get', { botId: 'demo-nova', range: 'today' })) as { rev: string }
    expect(board.rev).toMatch(/^demo:/)
    expect(calls.length).toBe(asked)
    const again = await loadPage('#bot=bot-1')
    await again.orca.document.get()
    const reload = (await again.orca.plugin.request('board.get', { botId: 'demo-nova', range: 'today' })) as { rev: string }
    expect(reload.rev).toMatch(/^demo:/)
  })

  it('clears the old bot, title and controls before reloading a window switched to Demo data', async () => {
    const first = await loadPage(`#t=${TICKET}&bot=bot-1`, { ok: true, status: 200, body: { token: TOKEN, window: true } })
    await first.orca.document.get()
    document.title = 'Control title'
    document.body.innerHTML = '<div class="drawer">Control title</div><textarea>Control draft</textarea>'
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => undefined)
    try {
      others = { status: 409, body: { code: 'demo' } }
      await expect(first.orca.plugin.request('board.get', { botId: 'bot-1', range: 'today' })).rejects.toThrow('Demo')
      expect(document.title + document.body.innerHTML).not.toContain('Control')
      expect(location.hash).toBe('#demo=1')
      expect(reload).toHaveBeenCalledOnce()
      const again = await loadPage(location.hash)
      expect(JSON.stringify(await again.orca.document.get())).toContain('demo-nova')
      expect(await again.orca.plugin.request('answer.send', {})).toMatchObject({ status: 403 })
      expect(calls).toEqual([])
    } finally {
      reload.mockRestore()
    }
  })

  it('passes the second board to Float and opens that board on a new window ticket', async () => {
    const both = { bots: [{ id: 'one', name: 'First' }, { id: 'two', name: 'Second' }] }
    const tab = await loadPage(`#t=${TICKET}&bot=one`)
    others = { status: 200, body: both }
    await tab.orca.document.get()
    const board = { botId: 'two', hostKey: 'remote' }
    await tab.orca.plugin.request('float.open', board)
    expect(JSON.parse(calls.find((c) => c.path === '/api/float')!.body)).toEqual(board)
    const win = await loadPage(`#t=${TICKET}`, { ok: true, status: 200, body: { token: TOKEN, window: true, bot: 'two' } })
    expect(JSON.stringify(await win.orca.document.get())).toContain('Second')
    const storage = (win.orca as Orca & { storage: { get(k: string): Promise<string> } }).storage
    expect(await storage.get('view-mode')).toBe('board')
  })

  it('has a Floating window button only on the plugin’s own door, on a Mac, and sends it to the door', async () => {
    const mac = await loadPage(`#t=${TICKET}&bot=bot-1`, { ok: true, status: 200, body: { token: TOKEN, float: true } })
    expect(await mac.orca.plugin.request('float.state', {})).toEqual({ mac: true })
    others = { status: 200, body: { text: 'Opened the Kanban page in the floating window.' } }
    expect(await mac.orca.plugin.request('float.open', {})).toEqual({ text: 'Opened the Kanban page in the floating window.' })
    const post = calls.find((c) => c.path === '/api/float')!
    expect(post.method).toBe('POST')
    expect(post.headers.authorization).toBe('Bearer ' + TOKEN)
    const other = await loadPage(`#t=${TICKET}&bot=bot-1`, { ok: true, status: 200, body: { token: TOKEN, float: false } })
    expect(await other.orca.plugin.request('float.state', {})).toEqual({ mac: false })
    sessionStorage.clear()
    const read = await loadPage('#k=KEY-KEY-KEY&bot=bot-1')
    expect(await read.orca.plugin.request('float.state', {})).toEqual({ mac: false })
  })
})
