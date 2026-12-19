// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:47615/"}
// The whole web page (the shim, the shell, the Agents view and the Board) against a fake server:
// what the owner sees when moving between the two views, and when the server is slow or gone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoOverview } from '../src/core/demo-overview'
import { demoSnapshot } from '../src/core/demo'
import type { Overview } from '../src/core/overview'

const KEY = 'K'.repeat(40)
const BOTS = [
  { id: 'demo-nova', name: 'Nova' },
  { id: 'demo-tern', name: 'Tern' },
]
type Handler = (path: string, signal: AbortSignal | undefined) => Promise<{ status: number; body: unknown }>
let handler: Handler
const asked: string[] = []
let version = 'v1'
let content: () => ReturnType<typeof demoOverview>
let overviewRev = 'o1'

const normal: Handler = async (path) => {
  const url = new URL(path, 'http://x')
  if (url.pathname === '/api/bots') return { status: 200, body: { bots: BOTS } }
  if (url.pathname === '/api/overview') {
    const since = url.searchParams.get('since')
    const body: Overview = {
      version,
      rev: overviewRev,
      at: Date.now(),
      answers: { mode: 'off', why: 'unsupported' },
      poll: 5,
      ...content(),
    }
    return { status: 200, body: since === overviewRev ? { ...body, bots: [], others: 0, unchanged: true } : body }
  }
  if (url.pathname === '/api/board') {
    const bot = BOTS.find((b) => b.id === url.searchParams.get('bot')) ?? BOTS[0]!
    const snapshot = demoSnapshot(Date.now())
    return {
      status: 200,
      body: { rev: 'b-' + bot.id, snapshot: { ...snapshot, bot: { ...snapshot.bot, id: bot.id, name: bot.name } } },
    }
  }
  return { status: 404, body: { error: 'Not found.' } }
}

async function open(hash = `#k=${KEY}&bot=demo-nova`) {
  vi.resetModules()
  history.replaceState(null, '', '/' + hash)
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init: { signal?: AbortSignal }) => {
      asked.push(path)
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(Error('aborted'), { name: 'AbortError' })))
        handler(path, init.signal).then(
          (r) => resolve({ ok: r.status < 400, status: r.status, json: async () => r.body }),
          reject,
        )
      })
    }),
  )
  document.body.innerHTML = '<div id="app"></div>'
  await import('../ui/web')
  await tick(50)
}
const tick = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms))
const q = (selector: string) => document.querySelector<HTMLElement>(selector)
const text = (selector: string) => q(selector)?.textContent ?? ''
const overviewAsks = () => asked.filter((p) => p.startsWith('/api/overview')).length
const boardAsks = () => asked.filter((p) => p.startsWith('/api/board')).length
const click = (selector: string) => q(selector)!.click()
const clickAll = (selector: string, i: number) => document.querySelectorAll<HTMLElement>(selector)[i]!.click()

// Every page instance adds listeners to the document and the window; they must not outlive the test.
const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = []
const track = (target: EventTarget) => {
  const original = target.addEventListener.bind(target)
  target.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, options?: unknown) => {
    listeners.push([target, type, fn])
    original(type, fn, options as AddEventListenerOptions)
  }) as typeof target.addEventListener
}
track(document)
track(window)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-02T10:00:00Z'))
  sessionStorage.clear()
  const memory = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
    removeItem: (k: string) => void memory.delete(k),
    clear: () => memory.clear(),
  })
  asked.length = 0
  handler = normal
  version = 'v1'
  overviewRev = 'o1'
  content = () => {
    const healthy = demoOverview(Date.now())
    for (const bot of healthy.bots) delete bot.live
    return healthy
  }
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
})
afterEach(() => {
  for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the per-bot Board button', () => {
  it('keeps the selected Nova and the Board on first and repeated window reloads at 380 px', async () => {
    const viewport = (window as unknown as import('happy-dom').Window).happyDOM
    const previous = { width: window.innerWidth, height: window.innerHeight }
    viewport.setViewport({ width: 380, height: 620 })
    const pair = [
      { id: 'one', name: 'Nova', hostLabel: 'Host-A' },
      { id: 'two', name: 'Nova', hostLabel: 'Host-B' },
    ]
    handler = async (path, signal) => {
      if (path === '/api/session') return { status: 200, body: { token: KEY, window: true, bot: 'two' } }
      if (path === '/api/bots') return { status: 200, body: { bots: pair } }
      if (!path.startsWith('/api/board?')) return normal(path, signal)
      const id = new URL(path, 'http://x').searchParams.get('bot')
      const selected = pair.find((b) => b.id === id)!
      const snapshot = demoSnapshot(Date.now())
      return { status: 200, body: { rev: id, snapshot: { ...snapshot, bot: { ...snapshot.bot, ...selected } } } }
    }
    const check = () => {
      expect(q('.view-board')?.hidden).toBe(false)
      const picker = q('.bot-picker') as HTMLSelectElement
      expect(picker.value).toBe('two')
      const options = Array.from(picker.options, (o) => [o.value, o.textContent])
      expect(options).toEqual(pair.map((b) => [b.id, 'Nova · ' + b.hostLabel]))
      expect(text('.top .host')).toBe('Host-B')
      expect(location.hash).toBe('#bot=two')
    }
    try {
      await open('#t=first')
      check()
      pair.reverse()
      await open(location.hash)
      check()
      await open(location.hash)
      check()
      expect(localStorage.getItem('kanban-for-bot:view-mode')).toBeNull()
      clickAll('.vtab', 0)
      await open(location.hash)
      expect(q('.view-agents')?.hidden).toBe(false)
      clickAll('.vtab', 1)
      await open(location.hash)
      check()
    } finally {
      viewport.setViewport(previous)
    }
  })

  it('opens the chosen bot with its own view, not the first bot’s filter and storage key', async () => {
    localStorage.setItem('kanban-for-bot:view:demo-nova', JSON.stringify({ filter: 'demo-web', range: 'today', expanded: [] }))
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('agents'))
    await open()
    clickAll('.ab-board', 1)
    await tick(50)
    expect((q('.bot-picker') as HTMLSelectElement).value).toBe('demo-tern')
    expect(document.title).toBe('Tern · Kanban')
    expect(document.querySelector('.board .chip[aria-pressed="true"], .top .chip[aria-pressed="true"]')?.textContent).toContain('All')
    click('.top .chip')
    expect(localStorage.getItem('kanban-for-bot:view:demo-tern')).not.toBeNull()
    expect(JSON.parse(localStorage.getItem('kanban-for-bot:view:demo-nova')!).filter).toBe('demo-web')
  })

  it('keeps the original selection when the requested bot disappears before the click', async () => {
    await open()
    handler = async (path, signal) => path === '/api/bots'
      ? { status: 200, body: { bots: [BOTS[0]] } } : normal(path, signal)
    clickAll('.ab-board', 1)
    await tick(50)
    expect(text('.toast')).toContain('unavailable')
    expect(location.hash).toContain('bot=demo-nova')
    expect(asked.some((p) => p.includes('/api/board'))).toBe(false)
  })

  it('does not show the previous bot’s cards under the new name while its board is on the way', async () => {
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('board'))
    await open()
    expect(document.querySelector('.card')).not.toBeNull()
    clickAll('.vtab', 0)
    await tick(10)
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    handler = async (path, signal) => {
      if (path.startsWith('/api/board')) await gate
      return normal(path, signal)
    }
    clickAll('.ab-board', 1)
    await tick(50)
    expect(document.querySelector('.card')).toBeNull()
    expect(text('.view-board')).toContain('Reading')
    release()
    await tick(50)
    expect(asked.some((p) => p.includes('bot=demo-tern'))).toBe(true)
    expect((q('.bot-picker') as HTMLSelectElement).value).toBe('demo-tern')
    expect(document.querySelector('.card')).not.toBeNull()
  })
})

describe('the overview while the Board is on screen', () => {
  it('keeps asking, at the idle pace, so the count and the Live line stay true', async () => {
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('board'))
    await open()
    expect(overviewAsks()).toBe(1)
    const badge = text('.vtab-count')
    expect(badge).toBe('5')
    await tick(5 * 60_000)
    expect(overviewAsks()).toBeGreaterThanOrEqual(15)
    expect(overviewAsks()).toBeLessThanOrEqual(22)
    expect(text('.live-text')).toMatch(/^Live · [0-9] s$/)
    content = () => {
      const c = demoOverview(Date.now())
      c.bots[0]!.needs = []
      c.bots[0]!.agents = c.bots[0]!.agents.filter((a) => a.state !== 'needs_you')
      return c
    }
    overviewRev = 'o2'
    await tick(16_000)
    expect(text('.vtab-count')).toBe('3')
  })

  it('lets Retry in the banner work from the Board after a failure seen on Agents', async () => {
    await open()
    handler = async () => {
      throw Error('network')
    }
    await tick(6_000)
    expect(text('.banner')).toContain('not answering')
    click('.vtab[aria-selected="false"]')
    await tick(10)
    expect(q('.view-board')!.hidden).toBe(false)
    handler = normal
    const before = overviewAsks()
    click('.banner button')
    await tick(50)
    expect(overviewAsks()).toBeGreaterThan(before)
    expect(q('.banner')!.hidden).toBe(true)
  })
})

describe('a request the server never answers', () => {
  it('ends after 15 s as a silent server, turns the line red, and Refresh asks again', async () => {
    await open()
    handler = (_path, signal) =>
      new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    await tick(5_000)
    // The request is open and nothing has failed yet: the line already is not "Live" after a few intervals.
    await tick(20_000)
    expect(q('.live')!.classList.contains('bad')).toBe(true)
    expect(text('.banner')).toContain('The board server is not answering')
    await tick(1_000)
    const before = overviewAsks()
    handler = normal
    click('.icon-btn')
    await tick(50)
    expect(overviewAsks()).toBeGreaterThan(before)
    expect(q('.live')!.classList.contains('bad')).toBe(false)
  })
})

describe('coming back to the tab', () => {
  it('does not read a board while the Agents view is on screen', async () => {
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('agents'))
    await open()
    const before = boardAsks()
    document.dispatchEvent(new Event('visibilitychange'))
    await tick(50)
    expect(boardAsks()).toBe(before)
    expect(overviewAsks()).toBeGreaterThan(0)
  })
})

describe('a page without a key', () => {
  it('says only that the link has no valid key: no log hint, no Refresh', async () => {
    await open('#bot=demo-nova')
    expect(text('#app')).toBe('This link has no valid key. Open the board with the Kanban button in Orca.')
    expect(q('#app button')).toBeNull()
    expect(asked).toEqual([])
  })

  it('stops asking after a 401 and says so in the status line, not "retrying in N s"', async () => {
    await open()
    handler = async () => ({ status: 401, body: { error: 'no' } })
    await tick(6_000)
    expect(text('.banner')).toContain('no valid key')
    expect(text('.live-text')).toBe('Not connected')
    const before = overviewAsks()
    await tick(5 * 60_000)
    expect(overviewAsks()).toBe(before)
  })

  it('counts the seconds down while it waits to retry', async () => {
    await open()
    handler = async () => {
      throw Error('network')
    }
    await tick(5_000)
    const first = Number(/in (\d+) s/.exec(text('.live-text'))![1])
    await tick(4_000)
    const later = Number(/in (\d+) s/.exec(text('.live-text'))![1])
    expect(later).toBeLessThan(first)
  })

  it('takes a key entered into a tab that already shows the page, and removes it from the address', async () => {
    await open('#bot=demo-nova')
    const reload = vi.fn()
    Object.defineProperty(location, 'reload', { configurable: true, value: reload })
    history.replaceState(null, '', `/#k=${KEY}&bot=demo-tern`)
    window.dispatchEvent(new Event('hashchange'))
    expect(sessionStorage.getItem('kanban-for-bot:key')).toBe(KEY)
    expect(location.href).not.toContain(KEY)
    expect(location.hash).toBe('#bot=demo-tern')
    expect(reload).toHaveBeenCalled()
  })
})

describe('a server of an older build', () => {
  it('is named as such, with what to press, instead of its raw "Not found."', async () => {
    handler = async (path) =>
      path.startsWith('/api/overview')
        ? { status: 404, body: { error: 'Not found.' } }
        : normal(path, undefined)
    await open()
    await tick(50)
    expect(text('.banner')).toContain('is an older version')
    expect(text('.banner')).toContain('Press Kanban in Orca')
    expect(text('.banner')).not.toContain('Not found.')
  })
})

describe('the demo link', () => {
  it('lists the demo bots and opens the board of the one pressed, under its name', async () => {
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('agents'))
    await open(`#k=${KEY}&bot=demo-nova&demo=1`)
    expect(asked).not.toContain('/api/bots')
    clickAll('.ab-board', 1)
    await tick(50)
    expect((q('.bot-picker') as HTMLSelectElement).value).toBe('demo-tern')
    expect(document.title).toBe('Tern · Kanban')
    expect(document.title).toBe('Tern · Kanban')
    expect(document.querySelector('.card')).not.toBeNull()
    expect(boardAsks()).toBe(0)
  })
})

describe('the "Open in Orca" link of a row without an item', () => {
  it('encodes the bot id', async () => {
    const assign = vi.fn()
    Object.defineProperty(location, 'assign', { configurable: true, value: assign })
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('agents'))
    content = () => {
      const c = demoOverview(Date.now())
      const bot = c.bots[0]!
      bot.id = 'x/../?evil#'
      for (const a of bot.agents) delete a.item
      for (const a of bot.agents) a.state = 'needs_orca'
      return c
    }
    await open()
    click('.orca-open')
    expect(assign).toHaveBeenCalledWith(`orca://bot/${encodeURIComponent('x/../?evil#')}`)
  })
})

describe('the Board is not rebuilt for a picture that did not change', () => {
  it('keeps the same nodes through a poll, and its vertical scroll', async () => {
    localStorage.setItem('kanban-for-bot:view-mode', JSON.stringify('board'))
    await open()
    const board = q('.board')!
    board.scrollTop = 500
    await tick(30_000)
    expect(q('.board')).toBe(board)
    expect(q('.board')!.scrollTop).toBe(500)
  })
})
