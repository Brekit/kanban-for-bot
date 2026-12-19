// @vitest-environment happy-dom
// The plugin's own tab (no web shim): what happens between the Agents and the Board views, and when
// the worker does not answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serializeBoardFile } from '../src/core/boardfile'
import { demoOverview } from '../src/core/demo-overview'
import { demoSnapshot } from '../src/core/demo'

const stored = new Map<string, unknown>()
const requests: string[] = []
const inputs = new Map<string, unknown[]>()
let board: 'old' | 'new'
let mac = false
let overview: (signal: unknown) => Promise<unknown>
const healthy = () => {
  const view = demoOverview(Date.now())
  for (const bot of view.bots) delete bot.live
  return view
}
const pushes: ((p: { botId: string; rev: string; demo?: boolean }) => void)[] = []

const tick = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms))
const q = (s: string) => document.querySelector<HTMLElement>(s)

const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = []
for (const target of [document, window] as EventTarget[]) {
  const original = target.addEventListener.bind(target)
  target.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: unknown) => {
    listeners.push([target, type, fn])
    original(type, fn, o as AddEventListenerOptions)
  }) as typeof target.addEventListener
}

async function open(view: 'board' | 'agents') {
  vi.resetModules()
  stored.set('view-mode', view)
  ;(globalThis as Record<string, unknown>).orca = {
    locale: 'en',
    document: {
      get: async () => ({ content: { kind: 'text', text: serializeBoardFile({ bot: 'Nova', botId: 'demo-nova' }) } }),
      onDidChange: () => () => undefined,
    },
    storage: {
      get: async (k: string) => stored.get(k) ?? null,
      set: async (k: string, v: unknown) => void stored.set(k, v),
    },
    plugin: {
      on: (_event: string, fn: (p: { botId: string; rev: string }) => void) => void pushes.push(fn),
      request: async (name: string, input?: unknown) => {
        requests.push(name)
        inputs.set(name, [...(inputs.get(name) ?? []), input])
        if (name === 'board.get') {
          const snapshot = demoSnapshot(Date.now())
          const tasks = board === 'old' ? snapshot.tasks : snapshot.tasks.slice(1)
          return { rev: 'b-' + board, snapshot: { ...snapshot, tasks } }
        }
        if (name === 'overview.get') return overview(null)
        if (name === 'float.state') return { mac }
        if (name === 'float.open')
          return {
            text: 'Kanban Float is not installed on this Mac: the Kanban for Bot page on GitHub says how to build it.',
          }
        if (name === 'answer.send')
          return { status: 200, body: { outcome: 'sent', requestId: 'x', sentAt: Date.now() } }
        return null
      },
    },
  }
  document.body.innerHTML = '<div id="app"></div>'
  await import('../ui/main')
  await tick(50)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-02T10:00:00Z'))
  requests.length = 0
  inputs.clear()
  pushes.length = 0
  board = 'old'
  mac = false
  overview = async () => ({
    overview: {
      version: 'v',
      rev: 'o',
      at: Date.now(),
      answers: { mode: 'off' },
      poll: 5,
      ...healthy(),
    },
  })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
})
afterEach(() => {
  for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn)
  vi.useRealTimers()
})

describe('the plugin tab', () => {
  it('removes open details and ignores an old overview after the demo switch, even when hidden', async () => {
    let release!: (v: unknown) => void
    overview = () => new Promise((resolve) => (release = resolve))
    await open('board')
    q('.card')!.click()
    expect(q('.drawer')).not.toBeNull()
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    for (const push of pushes) push({ botId: '', rev: '', demo: true })
    expect(document.body.textContent).toContain('Live data hidden')
    expect(q('.drawer, .card, .bot-picker, .need, .toast')).toBeNull()
    const former = healthy()
    former.bots[0]!.name = 'Control title'
    release({ overview: { ...former, answers: { mode: 'off' }, rev: 'late', at: Date.now() } })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
    await tick(31_000)
    expect(document.body.textContent).toContain('Live data hidden')
    expect(document.body.innerHTML).not.toContain('Control title')
    expect(q('.drawer, .card, .agent-bot, .toast')).toBeNull()
  })

  it('has a Floating window button on a Mac, which says in one sentence what came of it, and none elsewhere', async () => {
    mac = true
    await open('agents')
    const button = q('.float-btn') as HTMLButtonElement
    expect(button.hidden).toBe(false)
    expect(button.textContent).toBe('Floating window')
    button.click()
    await tick(10)
    expect(requests).toContain('float.open')
    expect(inputs.get('float.open')![0]).toEqual({})
    expect(q('.toast')?.textContent).toContain('Kanban Float is not installed on this Mac')
    mac = false
    document.body.innerHTML = ''
    await open('agents')
    expect((q('.float-btn') as HTMLButtonElement).hidden).toBe(true)
  })

  it('passes the bot and computer from the visible board to the floating window', async () => {
    mac = true
    await open('board')
    ;(q('.float-btn') as HTMLButtonElement).click()
    await tick(10)
    const { id, hostKey } = demoSnapshot(Date.now()).bot
    expect(inputs.get('float.open')![0]).toEqual({ botId: id, hostKey })
  })

  it('is the full page: Agents first, answers that go through the worker, and Open in Orca', async () => {
    overview = async () => ({
      overview: {
        version: 'v',
        rev: 'o',
        at: Date.now(),
        answers: { mode: 'choices', until: Date.now() + 3_600_000 },
        poll: 5,
        ...healthy(),
      },
    })
    await open('agents')
    expect(q('.agent-bot')).not.toBeNull()
    expect(q('.vtab[aria-selected="true"], .vtab.on, .vtab[aria-current]')?.textContent ?? '').toMatch(/Agents/)
    const card =
      document.querySelector<HTMLElement>('[data-key="demo-nova:demo-101"]') ??
      document.querySelector<HTMLElement>('.need')!
    const options = card.querySelectorAll<HTMLButtonElement>('.opt-pick')
    expect(options.length).toBeGreaterThan(1)
    const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    click(options[0]!)
    click(card.querySelectorAll<HTMLButtonElement>('.opt-pick')[2]!)
    await tick(900)
    const send = card.querySelector<HTMLButtonElement>('.ans-send')!
    expect(send.disabled).toBe(false)
    expect(requests).not.toContain('answer.send')
    click(send)
    await tick(50)
    expect(requests.filter((r) => r === 'answer.send')).toHaveLength(1)
    expect(inputs.get('answer.send')![0]).toMatchObject({ botId: 'demo-nova', item: { number: 101 } })
    // The same card's "Open in Orca" goes to the worker, not to a page of a server.
    click(document.querySelector<HTMLElement>('.need .answer, .need .link')!)
    await tick(10)
    expect(requests).toContain('board.open')
  })

  it('asks for the board again when the owner comes back to it from Agents', async () => {
    await open('board')
    const cards = document.querySelectorAll('.card').length
    expect(cards).toBeGreaterThan(0)
    document.querySelectorAll<HTMLElement>('.vtab')[0]!.click()
    await tick(10)
    board = 'new'
    for (const push of pushes) push({ botId: 'demo-nova', rev: 'b-new' })
    const before = requests.filter((r) => r === 'board.get').length
    document.querySelectorAll<HTMLElement>('.vtab')[1]!.click()
    await tick(50)
    expect(requests.filter((r) => r === 'board.get').length).toBeGreaterThan(before)
    expect(document.querySelectorAll('.card').length).toBe(cards - 1)
  })

  it('asks for the overview while the Board is on screen, so "Agent now" and the count are there', async () => {
    await open('board')
    expect(requests).toContain('overview.get')
    expect(q('.vtab-count')!.textContent).toBe('5')
  })

  it('turns the line red when the worker is silent, whatever the request is doing, and Refresh asks again', async () => {
    await open('agents')
    expect(q('.live')!.classList.contains('bad')).toBe(false)
    overview = () => new Promise(() => undefined)
    await tick(5_000)
    await tick(30_000)
    expect(q('.live')!.classList.contains('bad')).toBe(true)
    expect(q('.live-text')!.textContent).toMatch(/^No answer for \d+ s$/)
    const before = requests.filter((r) => r === 'overview.get').length
    overview = async () => ({
      overview: {
        version: 'v',
        rev: 'o2',
        at: Date.now(),
        answers: { mode: 'off' },
        poll: 5,
        ...healthy(),
      },
    })
    q('.icon-btn')!.click()
    await tick(50)
    expect(requests.filter((r) => r === 'overview.get').length).toBeGreaterThan(before)
    expect(q('.live')!.classList.contains('bad')).toBe(false)
  })
})
