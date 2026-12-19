// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from 'vitest'
import { serializeBoardFile } from '../src/core/boardfile'
import { demoSnapshot } from '../src/core/demo'
import type { ClosedRange } from '../src/core/model'

const NOW = Date.now()
const requests: [string, Record<string, unknown>][] = []
const stored = new Map<string, unknown>()

beforeAll(async () => {
  ;(globalThis as Record<string, unknown>).orca = {
    locale: 'en',
    document: {
      get: async () => ({ content: { kind: 'text', text: serializeBoardFile({ bot: 'Nova', botId: 'demo-bot' }) } }),
      onDidChange: () => () => undefined,
    },
    storage: {
      get: async (k: string) => stored.get(k) ?? null,
      set: async (k: string, v: unknown) => void stored.set(k, v),
    },
    plugin: {
      on: () => () => undefined,
      request: async (name: string, input: Record<string, unknown>) => {
        requests.push([name, input])
        if (name === 'board.get')
          return {
            rev: 'r-' + String(input.range),
            snapshot: { ...demoSnapshot(NOW), range: input.range as ClosedRange },
          }
        if (name === 'board.open') return 'Opened item #' + String(input.number)
        return null
      },
    },
  }
  document.body.innerHTML = '<div id="app"></div>'
  await import('../ui/main')
  await waitFor(() => document.querySelector('.card'))
})

async function waitFor<T>(probe: () => T | null | undefined, ms = 2000): Promise<T> {
  const until = Date.now() + ms
  for (;;) {
    const value = probe()
    if (value) return value
    if (Date.now() > until) throw Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const card = (n: number) => document.querySelector<HTMLElement>(`.card[data-number="${n}"]`)!
const text = (el: Element | null) => el?.textContent ?? ''
const click = (el: Element | null) => (el as HTMLElement).click()

describe('editor', () => {
  it('renders Orca’s status columns, the chat chips and the closed range', () => {
    const titles = Array.from(document.querySelectorAll('.col-title')).map(text)
    expect(titles).toEqual(['Needs you', 'In progress', 'Waiting', 'Planned', 'Closed'])
    const chips = Array.from(document.querySelectorAll('.chip-title')).map(text)
    expect(chips[0]).toBe('All')
    expect(chips.some((c) => c.startsWith('Web app'))).toBe(true)
    expect(chips.at(-1)).toBe('Automations')
    expect(Array.from(document.querySelectorAll('.seg')).map(text)).toEqual(['Today', '7 days', 'All'])
    expect(requests.find(([n]) => n === 'board.get')).toEqual(['board.get', { botId: 'demo-bot', bot: 'Nova', range: 'today', fresh: false }])
  })

  it('shows the question and its replies on a Needs you card; a reply opens the item in Orca', async () => {
    const c = card(101)
    expect(c.closest('[data-status]')!.getAttribute('data-status')).toBe('needs_you')
    expect(text(c.querySelector('.question-text')).length).toBeGreaterThan(10)
    const replies = Array.from(c.querySelectorAll('.reply'))
    expect(replies.length).toBeGreaterThan(1)
    expect(c.querySelector('.reply.recommended')).not.toBeNull()
    click(replies[0]!)
    await waitFor(() => requests.find(([n]) => n === 'board.open'))
    expect(requests.find(([n]) => n === 'board.open')![1]).toMatchObject({ kind: 'item', number: 101 })
    await waitFor(() => document.querySelector('.toast'))
    expect(text(document.querySelector('.toast'))).toBe('Opened item #101')
  })

  it('marks blocked cards with what blocks them', () => {
    const c = card(104)
    expect(c.classList.contains('is-blocked')).toBe(true)
    expect(text(c.querySelector('.blocked-tag'))).toBe('Blocked')
    expect(text(c)).toContain('sync-merge-e2e')
    expect(text(card(103))).toContain('Store review')
    expect(card(105).classList.contains('is-blocked')).toBe(true)
    expect(text(card(105))).toContain('emulator image download timed out')
  })

  it('counts sub-issues, expands them, and a sub-issue links back to its parent', async () => {
    const chip = card(104).querySelector('.progress')!
    expect(text(chip)).toContain('3/5')
    click(chip)
    const subs = await waitFor(() => {
      const list = Array.from(card(104).querySelectorAll('.sub'))
      return list.length ? list : null
    })
    expect(subs.length).toBe(5)
    click(subs[0]!)
    const parent = await waitFor(() => document.querySelector('.drawer .parent-link'))
    expect(text(parent)).toContain('#104')
    click(parent)
    await waitFor(() => !document.querySelector('.drawer .parent-link') && document.querySelector('.drawer'))
    expect(text(document.querySelector('.drawer'))).toContain('Sync engine: merge offline edits')
    expect(stored.get('view:demo-bot')).toMatchObject({ expanded: [104] })
  })

  it('filters by chat and asks the worker again for a wider closed range', async () => {
    const front = Array.from(document.querySelectorAll('.chip')).find((b) => text(b).includes('Web app'))!
    click(front)
    const numbers = Array.from(document.querySelectorAll('.card')).map((c) => Number(c.getAttribute('data-number')))
    expect(numbers.length).toBeGreaterThan(0)
    expect(numbers).not.toContain(104)
    click(Array.from(document.querySelectorAll('.seg')).find((b) => text(b) === 'All')!)
    await waitFor(() => requests.find(([n, i]) => n === 'board.get' && i.range === 'all'))
  })
})
