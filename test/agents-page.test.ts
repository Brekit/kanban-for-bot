// @vitest-environment happy-dom
// When the Agents page asks, and what it shows when it cannot.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoOverview } from '../src/core/demo-overview'
import type { Overview } from '../src/core/overview'
import { agentsPage } from '../ui/agents-page'
import { createShell } from '../ui/shell'
import { words } from '../src/core/labels'

const stops: (() => void)[] = []
const requests: [string, Record<string, unknown>][] = []
let hidden = false
let failing: null | 'server' | 'key' | 'orca' = null
let rev = 'r1'
let poll = 5
/** How old the data of each answer is: the plugin answers from its last finished read when a computer is slow. */
let dataAge: number | null = null
/** The first bot could not be read for this long: its last questions are still sent, marked not ok. */
let botQuiet: number | null = null
const answer = (since: unknown): Overview => {
  const base = { version: 'v', at: Date.now(), answers: { mode: 'off' as const, why: 'unsupported' as const }, poll }
  const dataAt = dataAge === null ? {} : { dataAt: Date.now() - dataAge }
  const content = demoOverview()
  for (const bot of content.bots) delete bot.live
  for (const b of content.bots) b.host = 'Studio'
  if (botQuiet !== null)
    Object.assign(content.bots[0]!, { ok: false, error: 'unreadable', lastOkAt: Date.now() - botQuiet })
  return since === rev
    ? { ...base, ...dataAt, rev, bots: [], others: 0, unchanged: true }
    : { ...base, ...dataAt, rev, ...content }
}

function setup(extra: { demo?: boolean; onBoard?: () => boolean } = {}) {
  document.body.innerHTML = ''
  const root = document.body.appendChild(document.createElement('div'))
  const shell = createShell(root, () => words('en'), { view: () => undefined, refresh: () => undefined })
  const page = agentsPage({
    shell,
    locale: () => 'en',
    demo: !!extra.demo,
    ...(extra.onBoard ? { onBoard: extra.onBoard } : {}),
    tell: () => undefined,
  })
  stops.push(page.stop)
  return { root, shell, page }
}
const tick = async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms))
const asks = () => requests.filter(([n]) => n === 'overview.get').length

beforeEach(() => {
  vi.useFakeTimers()
  requests.length = 0
  hidden = false
  failing = null
  rev = 'r1'
  poll = 5
  dataAge = null
  botQuiet = null
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  ;(globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: Record<string, unknown>) => {
        requests.push([name, input])
        if (failing) throw Object.assign(Error('down'), { kind: failing })
        return { overview: answer(input.since) }
      },
    },
  }
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
})

describe('how often the page asks', () => {
  it('asks at once, then every webLiveSeconds, and sends what it has so an unchanged picture costs nothing', async () => {
    const { root, page } = setup()
    page.start()
    await tick(1)
    expect(asks()).toBe(1)
    expect(requests[0]![1]).toEqual({ since: null })
    expect(root.querySelectorAll('.need')).toHaveLength(4)
    await tick(5_000)
    expect(asks()).toBe(2)
    expect(requests[1]![1]).toEqual({ since: 'r1' })
    // "unchanged" keeps the picture.
    expect(root.querySelectorAll('.need')).toHaveLength(4)
    await tick(5_000)
    expect(asks()).toBe(3)
  })

  it('follows the interval the server names', async () => {
    poll = 2
    const { page } = setup()
    page.start()
    await tick(1)
    await tick(2_000)
    expect(asks()).toBe(2)
  })

  it('asks every 15 s after two minutes without a touch, and at the old pace after one', async () => {
    const { page } = setup()
    page.start()
    await tick(1)
    await tick(2 * 60_000 + 6_000)
    const idle = asks()
    await tick(45_000)
    expect(asks() - idle).toBeGreaterThanOrEqual(2)
    expect(asks() - idle).toBeLessThanOrEqual(4)
    document.dispatchEvent(new Event('pointerdown'))
    await tick(15_000)
    const touched = asks()
    await tick(30_000)
    expect(asks() - touched).toBeGreaterThanOrEqual(5)
  })

  it('does not ask while the page is hidden, and asks at once when it comes back', async () => {
    const { page } = setup()
    page.start()
    await tick(1)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    const before = asks()
    await tick(60_000)
    expect(asks()).toBe(before)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    await tick(1)
    expect(asks()).toBe(before + 1)
  })

  it('never asks for anything but the overview (and the parts of a long one): the page only reads', async () => {
    const { page } = setup()
    page.start()
    await tick(30_000)
    expect(new Set(requests.map(([n]) => n))).toEqual(new Set(['overview.get']))
  })
})

describe('what it shows when it cannot read', () => {
  it('keeps the last picture, says the server is silent since when, and waits longer each time', async () => {
    const { root, page } = setup()
    page.start()
    await tick(1)
    failing = 'server'
    await tick(5_000)
    expect(root.querySelector('.banner')?.textContent).toMatch(
      /The board server is not answering\. Showing the picture from/,
    )
    expect(root.querySelectorAll('.need')).toHaveLength(4)
    expect(root.querySelector('.live')?.textContent).toContain('No connection · retrying in 10 s')
    const before = asks()
    await tick(9_000)
    expect(asks()).toBe(before)
    await tick(1_500)
    expect(asks()).toBe(before + 1)
    failing = null
    await tick(25_000)
    await tick(1)
    expect(root.querySelector('.banner')!.hasAttribute('hidden')).toBe(true)
  })

  it('says it is Orca that does not answer when the server says so', async () => {
    const { root, page } = setup()
    failing = 'orca'
    page.start()
    await tick(1)
    expect(root.querySelector('.banner')?.textContent).toContain('Orca on the board’s computer is not answering')
  })

  it('stops asking, and says to open the board from Orca again, when it has no key', async () => {
    const { root, page } = setup()
    failing = 'key'
    page.start()
    await tick(1)
    expect(root.querySelector('.banner')?.textContent).toContain(
      'This link has no valid key. Open the board with the Kanban button in Orca.',
    )
    expect(root.querySelector('.live')?.textContent).toContain('Not connected')
    expect(root.querySelector('.live')?.textContent).not.toContain('retrying')
    const before = asks()
    await tick(5 * 60_000)
    expect(asks()).toBe(before)
  })

  it('tells the age of the data, not of the answer: a frozen computer is not "Live", and the picture and the count stay', async () => {
    const { root, page } = setup()
    dataAge = 2_000
    page.start()
    await tick(1)
    expect(root.querySelector('.live')?.textContent).toContain('Live')
    const cards = root.querySelectorAll('.need').length
    expect(cards).toBeGreaterThan(0)
    const count = root.querySelector('.vtab-count')?.textContent
    // Answers keep coming at once, but they are the last finished read: it is 40 s old and getting older.
    dataAge = 40_000
    await tick(10_000)
    const line = root.querySelector('.live')?.textContent ?? ''
    expect(line).toMatch(/^No data from Studio since \d{1,2}:\d\d/)
    expect(line).not.toContain('Live')
    expect(root.querySelectorAll('.need').length).toBe(cards)
    expect(root.querySelector('.vtab-count')?.textContent).toBe(count)
    // Fresh again once a read finishes.
    dataAge = 1_000
    await tick(10_000)
    expect(root.querySelector('.live')?.textContent).toContain('Live')
  })

  it('waits about three asks before it says so, and says so for a bot it could not read, keeping its questions', async () => {
    const { root, page } = setup()
    dataAge = 12_000
    page.start()
    await tick(1)
    expect(root.querySelector('.live')?.textContent).toContain('Live')
    const cards = root.querySelectorAll('.need').length
    dataAge = null
    botQuiet = 60_000
    rev = 'r2'
    await tick(10_000)
    expect(root.querySelector('.live')?.textContent).toMatch(/^No data from Studio since/)
    expect(Array.from(root.querySelectorAll('.ab-error:not([hidden])'), (e) => e.textContent).join()).toContain(
      'No data from Studio since',
    )
    expect(root.querySelectorAll('.need').length).toBe(cards)
  })

  it('asks for demo data when the file says demo, and never sends anything with it', async () => {
    const { page } = setup({ demo: true })
    page.start()
    await tick(1)
    expect(requests[0]![1]).toEqual({ since: null, demo: true })
  })
})

describe('details of the page', () => {
  it('does not make the ticking "Live · N s" line a live region, so a screen reader is not read the seconds', async () => {
    const { root, page } = setup()
    page.start()
    await tick(3_000)
    expect(root.querySelector('.live')!.getAttribute('role')).toBeNull()
    expect(root.querySelector('.live *[role]')).toBeNull()
    expect(root.querySelector('.banner')!.getAttribute('role')).toBe('alert')
  })

  it('follows a new interval named in an answer that says "unchanged"', async () => {
    const { page } = setup()
    page.start()
    await tick(1)
    poll = 30
    await tick(5_000)
    const before = asks()
    await tick(20_000)
    expect(asks()).toBe(before)
    await tick(10_000)
    expect(asks()).toBe(before + 1)
  })

  it('has one question card open at a time', async () => {
    const { root, page } = setup()
    page.start()
    await tick(1)
    const toggles = root.querySelectorAll<HTMLButtonElement>('.need-toggle')
    toggles[0]!.click()
    toggles[1]!.click()
    const open = root.querySelectorAll('.need.open')
    expect(open).toHaveLength(1)
    expect(open[0]).toBe(root.querySelectorAll('.need')[1])
    toggles[1]!.click()
    expect(root.querySelectorAll('.need.open')).toHaveLength(0)
  })

  it('asks at the idle pace while the Board is on screen, at the normal one on Agents', async () => {
    let board = true
    const { page } = setup({ onBoard: () => board })
    page.start()
    await tick(1)
    await tick(60_000)
    expect(asks()).toBeLessThanOrEqual(5)
    expect(asks()).toBeGreaterThanOrEqual(3)
    board = false
    page.start()
    await tick(1)
    const before = asks()
    await tick(60_000)
    expect(asks() - before).toBeGreaterThanOrEqual(10)
  })
})
