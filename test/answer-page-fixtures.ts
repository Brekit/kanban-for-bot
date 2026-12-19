// The Agents page with answering on, in happy-dom: a clock the test moves, a request that is told what
// to answer, and clicks that are real (a pointer click has detail 1; a key press on a button has 0).
import { vi } from 'vitest'
import { demoOverview } from '../src/core/demo-overview'
import { words } from '../src/core/labels'
import type { AnswerReply, AnswerRequest } from '../src/core/answer'
import type { Answers, NeedQuestion, Overview } from '../src/core/overview'
import { createAnswers } from '../ui/answer-state'
import type { AgentsActions, AgentsCtx } from '../ui/agents-types'
import { createAgentsView } from '../ui/agents-view'

export const NOW = 1_800_000_000_000
export const KEY = 'demo-nova:demo-101'
export const SHIP: NeedQuestion = {
  eventId: 'ev-1',
  text: 'Ship now, or re-run the test first?',
  gist: 'Ship now?',
  decisions: [
    {
      question: 'Ship now, or re-run?',
      replies: [{ label: 'Ship now' }, { label: 'Re-run first', recommended: true }, { label: 'Hold' }],
    },
  ],
}
export const TWO: NeedQuestion = {
  eventId: 'ev-2',
  text: 'Two things',
  decisions: [
    { question: 'When?', replies: [{ label: 'Today' }, { label: 'Monday' }] },
    { question: 'Tell whom?', multi: true, replies: [{ label: 'Ann' }, { label: 'Bo' }, { label: 'Cy' }] },
  ],
}
export const FREE: NeedQuestion = { eventId: 'ev-3', text: 'What colour?', decisions: [] }

export const sent = (at = NOW): AnswerReply => ({ status: 200, body: { outcome: 'sent', requestId: 'x', sentAt: at } })
export const refused = (code: string, status: number, extra: object = {}): AnswerReply =>
  ({ status, body: { outcome: 'refused', code, message: 'm', ...extra } }) as AnswerReply
export const unknown: AnswerReply = { status: 202, body: { outcome: 'unknown', requestId: 'x', message: 'm' } }

export function page(
  o: { answers?: Answers; question?: NeedQuestion; reply?: () => Promise<AnswerReply>; blockAnswers?: boolean; online?: boolean; locale?: string; id?: () => string } = {},
) {
  document.body.replaceChildren()
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(NOW)
  const overview: Overview = {
    version: 'v1',
    rev: 'r',
    at: NOW,
    answers: o.answers ?? { mode: 'choices', until: NOW + 3 * 3_600_000 },
    ...demoOverview(NOW),
  }
  overview.bots[0]!.needs[0]!.question = o.question ?? SHIP
  const requests: AnswerRequest[] = []
  const calls: string[] = []
  const state = { online: o.online ?? true, reply: o.reply ?? (async () => sent(Date.now())) }
  const view = createAgentsView()
  document.body.appendChild(view.el)
  const act: AgentsActions = {
    openItem: (bot, n) => void calls.push(`open ${bot.name} ${n ?? 'home'}`),
    showNeed: () => undefined,
    setFilter: () => undefined,
    toggleNeed: () => undefined,
    toggleEarlier: () => undefined,
    retry: () => undefined,
    ...(o.blockAnswers === false ? {} : { blockAnswers: () => void calls.push('block') }),
  }
  const answers = createAnswers({
    request: async (input) => {
      requests.push(input)
      return state.reply()
    },
    now: Date.now,
    changed: () => draw(),
    online: () => state.online,
    ...(o.id ? { id: o.id } : {}),
  })
  function draw() {
    const ctx: AgentsCtx = { overview, w: words(o.locale ?? 'en'), locale: o.locale ?? 'en', now: Date.now(), filter: 'all', open: new Set(), act, answers, online: state.online }
    view.update(ctx)
  }
  draw()
  const card = () => view.focusNeed(KEY)!
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => card().querySelector<T>(sel)
  const text = (sel: string) => q(sel)?.textContent ?? ''
  const need = overview.bots[0]!.needs[0]!
  return {
    view,
    overview,
    requests,
    calls,
    state,
    answers,
    draw,
    card,
    q,
    text,
    need,
    bot: overview.bots[0]!,
    /** A pointer click (detail 1). */
    click: (el: Element | null) => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })),
    /** A click made by a key on a button (detail 0). */
    key: (el: Element | null) => void el!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })),
    options: () => Array.from(card().querySelectorAll<HTMLButtonElement>('.opt-pick')),
    wait: async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms)),
    send: () => card().querySelector<HTMLButtonElement>('.ans-send')!,
    strip: () => card().querySelector<HTMLElement>('.ans-strip')!,
    type: (value: string) => {
      const area = card().querySelector<HTMLTextAreaElement>('.ans-text textarea')!
      area.value = value
      area.dispatchEvent(new Event('input', { bubbles: true }))
    },
  }
}
export type Page = ReturnType<typeof page>
