// @vitest-environment happy-dom
// The Agents page: what it draws from an overview, that it is updated in place, and what it never does.
import { createAnswers } from '../ui/answer-state'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoOverview } from '../src/core/demo-overview'
import { fill, words } from '../src/core/labels'
import type { Overview } from '../src/core/overview'
import type { AgentsActions, AgentsCtx } from '../ui/agents-types'
import { createAgentsView } from '../ui/agents-view'

const NOW = 1_800_000_000_000
const overviewOf = (mutate?: (o: Overview) => void): Overview => {
  const o: Overview = {
    version: 'v1',
    rev: 'r',
    at: NOW,
    answers: { mode: 'off', why: 'unsupported' },
    ...demoOverview(NOW),
  }
  mutate?.(o)
  return o
}
const acts = (): AgentsActions & { calls: string[] } => {
  const calls: string[] = []
  return {
    calls,
    openItem: (bot, n) => void calls.push(`open ${bot.name} ${n ?? 'home'}`),
    showNeed: (bot, n) => void calls.push(`show ${bot.name} ${n}`),
    setFilter: (f) => void calls.push(`filter ${f}`),
    toggleNeed: (k) => void calls.push(`toggle ${k}`),
    toggleEarlier: () => undefined,
    retry: () => void calls.push('retry'),
  }
}
const ctxOf = (overview: Overview, extra: Partial<AgentsCtx> = {}): AgentsCtx => ({
  overview,
  w: words('en'),
  locale: 'en',
  now: NOW,
  filter: 'all',
  open: new Set(),
  act: acts(),
  answers: createAnswers({ request: async () => Promise.reject(Error('no')), now: () => NOW, changed: () => undefined, online: () => true }),
  online: true,
  ...extra,
})
const texts = (root: ParentNode, selector: string) => Array.from(root.querySelectorAll(selector), (e) => e.textContent)
function mount() {
  const view = createAgentsView()
  document.body.appendChild(view.el)
  return view
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe('the Agents page', () => {
  it('draws every bot with its agents, and the questions waiting, oldest first', () => {
    const view = mount()
    view.update(ctxOf(overviewOf()))
    expect(texts(view.el, '.ab-name')).toEqual(['Nova', 'Tern', 'Marlow', 'Quill'])
    expect(texts(view.el, '.need-bot')).toEqual(['Nova', 'Nova', 'Tern', 'Marlow'])
    // Filters count each state once; "All" has no number, so no filter can be larger than it.
    expect(texts(view.el, '.chip').map((t) => t!.replace(/\s+/g, ' '))).toEqual([
      'All',
      'Needs you5',
      'Working1',
      'Waiting2',
      'Failed1',
      'Idle or done1',
    ])
    expect(view.el.textContent).toContain('Answered in Orca only')
    expect(view.el.textContent).toContain('Finished earlier: 2')
  })

  it('shows options only from the decisions, the full text behind a disclosure, and no text of the options twice', () => {
    const view = mount()
    view.update(ctxOf(overviewOf()))
    const nova = view.focusNeed('demo-nova:demo-101')!
    expect(texts(nova, '.opt-label')).toEqual(['Checklist', 'Guided tour', 'Yes, Thursday', 'Next week'])
    expect(nova.querySelector('.recommended')?.textContent).toContain('recommended')
    // A list, not controls: no circle, no input, nothing to press inside the options.
    expect(nova.querySelectorAll('.options input, .options button, .options [role=radio], .opt-mark')).toHaveLength(0)
    expect(nova.querySelector('ul.options')).not.toBeNull()
    expect(nova.querySelector('details.q-full summary')?.textContent).toBe('Full question text')
    expect(nova.querySelector('.q-head')?.textContent).toBe('Which onboarding layout should we keep?')
    const marlow = view.focusNeed('demo-marlow:demo-9')!
    // Nothing here can be chosen: no circles, no "choose one", and the card says it only reads.
    expect(marlow.textContent).not.toMatch(/choose one/)
    expect(marlow.querySelector('.opt-mark')).toBeNull()
    expect(marlow.querySelector('ul.options')?.getAttribute('role')).toBe('list')
    expect(marlow.querySelector('.q-readonly')?.textContent).toBe('This page only reads. Answer in Orca with the button below.')
    expect(marlow.textContent).toContain('Images attached to the question: 2.')
    // No options and no text field: the question says to answer in Orca.
    expect(view.focusNeed('demo-tern:demo-19')!.textContent).toContain('This question has no options')
  })

  it('shows a question with decisions and no text, with its headline from the first decision', () => {
    const view = mount()
    view.update(
      ctxOf(
        overviewOf((o) => {
          o.bots[0]!.needs[0]!.question = {
            eventId: 'e',
            text: '',
            decisions: [{ question: 'Which one?', replies: [{ label: 'A' }, { label: 'B' }] }],
          }
        }),
      ),
    )
    const card = view.focusNeed('demo-nova:demo-101')!
    expect(texts(card, '.opt-label')).toEqual(['A', 'B'])
    expect(card.querySelector('details')).toBeNull()
  })

  it('sets everything a bot wrote as text, never as markup', () => {
    const view = mount()
    const evil = '<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script>'
    view.update(
      ctxOf(
        overviewOf((o) => {
          const bot = o.bots[0]!
          bot.needs[0]!.title = evil
          bot.needs[0]!.question = {
            eventId: 'e',
            gist: evil,
            text: evil,
            decisions: [{ question: evil, replies: [{ label: evil, detail: evil }] }],
          }
          bot.agents[0]!.title = evil
          bot.agents[0]!.asked = evil
          bot.agents[1]!.tool = { name: evil, input: evil }
        }),
      ),
    )
    expect(view.el.querySelector('img')).toBeNull()
    expect(view.el.querySelector('script')).toBeNull()
    expect(view.el.textContent).toContain(evil)
    expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
  })

  it('has no way to send anything: no field, no form, no submit button, one action that opens Orca', () => {
    const view = mount()
    const first = ctxOf(overviewOf())
    const calls = (first.act as ReturnType<typeof acts>).calls
    view.update(first)
    expect(view.el.querySelector('input, textarea, select, form, [contenteditable]')).toBeNull()
    expect(view.el.querySelector('button[type=submit]')).toBeNull()
    const answers = Array.from(view.el.querySelectorAll<HTMLButtonElement>('.need .answer'))
    expect(answers).toHaveLength(4)
    expect(answers.every((b) => b.textContent === 'Answer in Orca')).toBe(true)
    Array.from(view.el.querySelectorAll<HTMLButtonElement>('.need .answer'))[0]!.click()
    expect(calls).toEqual(['open Nova 102'])
  })

  it('updates in place: the same elements, the focused card where it is, a disclosure still open', () => {
    const view = mount()
    view.update(ctxOf(overviewOf()))
    const nova = view.focusNeed('demo-nova:demo-101')!
    const details = nova.querySelector('details')!
    details.open = true
    const button = nova.querySelector<HTMLButtonElement>('.answer')!
    button.focus()
    expect(document.activeElement).toBe(button)
    const before = Array.from(view.el.querySelectorAll('.need'))
    const indexBefore = before.indexOf(nova)
    // A newer picture: Nova's question moves to the top of the list by being the oldest, and its time changes.
    view.update(
      ctxOf(
        overviewOf((o) => {
          o.bots[0]!.needs[0]!.since = NOW - 5 * 60 * 60_000
        }),
        { now: NOW + 60_000 },
      ),
    )
    expect(view.focusNeed('demo-nova:demo-101')).toBe(nova)
    expect(nova.querySelector('details')).toBe(details)
    expect(details.open).toBe(true)
    expect(document.activeElement).toBe(button)
    expect(nova.isConnected).toBe(true)
    // The same cards, none re-created; the focused one did not move.
    expect(new Set(Array.from(view.el.querySelectorAll('.need')))).toEqual(new Set(before))
    expect(Array.from(view.el.querySelectorAll('.need')).indexOf(nova)).toBe(indexBefore)
    expect(nova.querySelector('.need-wait')?.textContent).toBe('waits 5 hr')
  })

  it('keeps the card whose question the owner is reading when another card goes away', () => {
    const view = mount()
    view.update(ctxOf(overviewOf()))
    const marlow = view.focusNeed('demo-marlow:demo-9')!
    marlow.querySelector('details')
    marlow.dataset.pinned = '1'
    view.update(ctxOf(overviewOf((o) => void o.bots[1]!.needs.splice(0, 1))))
    expect(view.focusNeed('demo-marlow:demo-9')).toBe(marlow)
    expect(view.focusNeed('demo-tern:demo-19')).toBeUndefined()
  })

  it('filters by state and says when nothing waits', () => {
    const view = mount()
    view.update(ctxOf(overviewOf(), { filter: 'failed' }))
    expect(texts(view.el, '.ab-name')).toEqual(['Tern'])
    expect(view.el.querySelectorAll('.need')).toHaveLength(0)
    view.update(
      ctxOf(
        overviewOf((o) => {
          for (const b of o.bots) {
            b.needs = []
            b.agents = b.agents.filter((a) => a.state !== 'needs_you' && a.state !== 'needs_orca')
          }
        }),
      ),
    )
    expect(view.el.querySelector('.empty-needs')?.textContent).toBe('Nothing is waiting for you. Agents working: 1.')
    expect(view.el.querySelector('.empty-needs')!.closest('.col-needs')).toBeNull()
    expect(view.el.classList.contains('no-needs')).toBe(true)
  })

  it('says when one bot cannot be read, and leaves the others alone', () => {
    const view = mount()
    const ctx = ctxOf(
      overviewOf((o) => {
        Object.assign(o.bots[1]!, { ok: false, error: 'unreadable', lastOkAt: NOW - 3 * 60_000, needs: [], agents: [] })
      }),
    )
    view.update(ctx)
    const block = view.el.querySelectorAll('.agent-bot')[1]!
    expect(block.querySelector('.ab-error')?.textContent).toMatch(/^No data since \d{1,2}:\d\d( [AP]M)?Retry$/)
    block.querySelector<HTMLButtonElement>('.ab-error button')!.click()
    expect((ctx.act as ReturnType<typeof acts>).calls).toEqual(['retry'])
    expect(view.el.querySelectorAll('.agent-bot')[0]!.querySelector('.ab-error')!.hasAttribute('hidden')).toBe(true)
  })

  it('names the state with its word and time, and in Russian too', () => {
    const view = mount()
    view.update(ctxOf(overviewOf(), { w: words('ru'), locale: 'ru' }))
    expect(view.el.textContent).toContain('Ждёт вас в Orca')
    expect(view.el.textContent).toContain('Ответить в Orca')
    expect(view.el.textContent).toContain('Отвечается только в Orca')
    const quill = view.el.querySelectorAll('.agent-bot')[3]!
    expect(quill.textContent).toContain('Наблюдает')
  })
})

describe('one number for what waits for the owner', () => {
  const chip = (view: ReturnType<typeof mount>, f: string) => view.el.querySelector(`.f-${f} .chip-count`)!.textContent
  it('shows the same number on the chip and above the questions column: cards plus agents that wait in Orca', () => {
    const view = mount()
    view.update(ctxOf(overviewOf()))
    expect(view.el.querySelectorAll('.need')).toHaveLength(4)
    // The demo has one agent stuck on a prompt besides the one that needs Orca.
    expect(view.el.querySelectorAll('.orca-row')).toHaveLength(2)
    expect(chip(view, 'needs')).toBe('5')
    expect(view.el.querySelector('.needs-count')!.textContent).toBe('5')
  })

  it('hides the head count while another filter empties the column', () => {
    const view = mount()
    view.update(ctxOf(overviewOf(), { filter: 'working' }))
    expect(view.el.querySelectorAll('.need')).toHaveLength(0)
    expect(view.el.querySelector<HTMLElement>('.needs-count')!.hidden).toBe(true)
    view.update(ctxOf(overviewOf(), { filter: 'needs' }))
    expect(view.el.querySelector<HTMLElement>('.needs-count')!.hidden).toBe(false)
  })

  it('lists an agent stuck on a prompt under "Answered in Orca only" although its question keeps its row, counted once', () => {
    const view = mount()
    const o = overviewOf((x) => {
      const home = x.bots[0]!.agents.find((a) => a.state === 'needs_you')!
      Object.assign(home, { prompt: true })
    })
    view.update(ctxOf(o))
    expect(view.el.querySelectorAll('.orca-row')).toHaveLength(3)
    expect(view.el.querySelector('.needs-count')!.textContent).toBe('5')
    expect(chip(view, 'needs')).toBe('5')
  })
})

describe('words that agree with their number', () => {
  const en = words('en')
  const ru = words('ru')
  it('never puts a plural noun after 1 in English', () => {
    for (const key of ['earlier', 'moreRows', 'othersLine', 'botsLine', 'needs2', 'inWork', 'waits2', 'planned2', 'imagesAttached'] as const)
      expect(fill(en[key], { n: 1 }), key).not.toMatch(/\b1 (agents|bots|need|images)/)
  })
  it('puts the number after the word in Russian where the verb would have to agree', () => {
    for (const key of ['needs2', 'waits2'] as const)
      for (const n of [1, 2, 5, 11, 21]) expect(fill(ru[key], { n }), key).toMatch(/: \d+$/)
  })
  it('names the chips with words from labels', () => {
    const view = mount()
    view.update(ctxOf(overviewOf(), { w: ru, locale: 'ru' }))
    expect(view.el.querySelector('nav.chips')!.getAttribute('aria-label')).toBe('Фильтр')
  })
})

describe('what the server tells about a bot beyond its rows', () => {
  it('says when the live state of a computer is unavailable, keeping the questions', () => {
    const view = mount()
    view.update(ctxOf(overviewOf((o) => void Object.assign(o.bots[1]!, { live: { ok: false, lastOkAt: NOW - 120_000 } }))))
    const block = view.el.querySelectorAll('.agent-bot')[1]!
    expect(block.querySelector('.ab-live')?.textContent).toMatch(/^Live state unavailable since \d{1,2}:\d\d/)
    expect(view.el.querySelectorAll('.need').length).toBe(4)
    expect(view.el.querySelectorAll('.agent-bot')[0]!.querySelector<HTMLElement>('.ab-live')!.hidden).toBe(true)
  })
  it('says the list is cut short, and how many of the earlier ones failed', () => {
    const view = mount()
    view.update(
      ctxOf(
        overviewOf((o) => {
          Object.assign(o.bots[0]!, { cut: true, earlier: 14, earlierFailed: 3 })
        }),
      ),
    )
    const block = view.el.querySelectorAll('.agent-bot')[0]!
    expect(block.querySelector('.cut')?.textContent).toBe('List is cut short')
    expect(block.querySelector('.earlier')?.textContent).toBe('14 finished earlier, 3 of them failed')
  })
})
