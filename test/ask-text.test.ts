// @vitest-environment happy-dom
// The last ask of a chat when it is an Orca mail: no header, no computer name; the board's own answer is told as one.
import { describe, expect, it } from 'vitest'
import { plainAsk, plainTitle } from '../src/core/ask-text'
import { demoOverview } from '../src/core/demo-overview'
import { words } from '../src/core/labels'
import { askedLine } from '../ui/agent-row'

const head = (subject: string) => `──── From: an agent on Some Computer (handoff) ──── Subject: ${subject} `

describe('what a chat last asked', () => {
  it('leaves a plain question alone', () => {
    expect(plainAsk('Ship it now?')).toEqual({ text: 'Ship it now?' })
  })
  it('shows the body of an Orca mail, never its From line or the computer name', () => {
    const mail = plainAsk(head('Need a decision') + 'Which port should the server use? [Payload: {"botRequest":{"from":"Some Computer"}}]')
    expect(mail).toEqual({ text: 'Need a decision Which port should the server use?' })
    expect(JSON.stringify(mail)).not.toMatch(/From:|Some Computer/)
  })
  it('tells the answer the board sent as such, with its first words', () => {
    const own = plainAsk(
      head('Answer from your owner on item #101') +
        'Your owner answered your question on item #101 from the Kanban for Bot board. Which database? -> SQLite This answer came through the board, not through Orca’s own answer button, so Orca still shows the item as Needs you.',
    )
    expect(own).toEqual({ text: 'Which database? -> SQLite', board: true })
    const words2 = plainAsk(
      head('Answer from your owner on item #5') +
        'Your owner answered your question on item #5 from the Kanban for Bot board, in their own words: Teal, from the window This answer came through the board, not through Orca’s own answer button.',
    )
    expect(words2).toEqual({ text: 'Teal, from the window', board: true })
  })
  it('never lets a chat title be a mail header', () => {
    expect(plainTitle('Release plan')).toBe('Release plan')
    expect(plainTitle('──── From: an agent on Some Computer (handoff)…')).toBe('Chat')
    expect(plainTitle(head('Need a decision') + 'Which port?')).toBe('Need a decision Which port?')
  })
  it('words it on the page in both languages', () => {
    const row = { ...demoOverview().bots[0]!.agents[0]!, asked: 'Which database? -> SQLite', askedBy: 'board' as const }
    expect(askedLine(row, words('en'))).toBe('You answered from the board: Which database? -> SQLite')
    expect(askedLine(row, words('ru'))).toBe('Вы ответили с доски: Which database? -> SQLite')
  })
})

describe('a question without options', () => {
  const bare = () => {
    const o = demoOverview(1_800_000_000_000)
    return { ...o, rev: 'r', version: 'v1', at: 1_800_000_000_000 }
  }
  it('says "answer in Orca" only when the page cannot take words', async () => {
    const { createAgentsView } = await import('../ui/agents-view')
    const { createAnswers } = await import('../ui/answer-state')
    const { needKey } = await import('../ui/agents-types')
    const draw = (mode: 'off' | 'text') => {
      document.body.replaceChildren()
      const view = createAgentsView()
      document.body.appendChild(view.el)
      const overview = { ...bare(), answers: mode === 'text' ? ({ mode: 'text', until: 1_800_050_000_000 } as const) : ({ mode: 'off', why: 'setting' } as const) }
      const ctx = {
        overview,
        w: words('en'),
        locale: 'en',
        now: 1_800_000_000_000,
        filter: 'all',
        open: new Set<string>(),
        act: { openItem() {}, showNeed() {}, setFilter() {}, toggleNeed() {}, toggleEarlier() {}, retry() {} },
        answers: createAnswers({ request: async () => Promise.reject(Error('no')), now: () => 1_800_000_000_000, changed: () => undefined, online: () => true }),
        online: true,
      }
      view.update(ctx as never)
      const bot = overview.bots.find((b) => b.needs.some((n) => n.question && !n.question.decisions.length))!
      return view.focusNeed(needKey(bot, bot.needs.find((n) => n.question && !n.question.decisions.length)!))!
    }
    expect(draw('off').textContent).toContain('This question has no options')
    expect(draw('text').textContent).not.toContain('Answer it in Orca.')
    expect(draw('text').textContent).toContain('Answer it in your own words below.')
  })
})
