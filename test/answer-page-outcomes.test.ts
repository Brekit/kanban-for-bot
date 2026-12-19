// @vitest-environment happy-dom
// What the card says after a send, what a page that may not answer looks like, and the strip about
// the right to answer with its "Block answers" button.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GUARD_MS } from '../src/core/answer'
import { clock } from '../ui/age'
import { KEY, NOW, page, refused, sent, unknown, type Page } from './answer-page-fixtures'
import type { AnswerReply } from '../src/core/answer'

afterEach(() => vi.useRealTimers())

async function sendWith(reply: () => Promise<AnswerReply>, extra: Parameters<typeof page>[0] = {}) {
  const p = page({ reply, ...extra })
  p.click(p.options()[0]!)
  await p.wait(GUARD_MS + 50)
  p.click(p.send())
  await p.wait(0)
  return p
}

describe('after a send', () => {
  it('200: says when, keeps the card in "Needs you", turns the choices off and never offers a second send', async () => {
    const p = await sendWith(async () => sent(NOW + 800 + 50))
    const at = clock(NOW + 850, 'en')
    expect(p.text('.ans-result')).toBe(`Sent at ${at}. Waiting for Nova to take the answer. The task stays in “Needs you” until the bot moves it.`)
    expect(p.options().every((b) => b.disabled)).toBe(true)
    expect(p.strip().hidden).toBe(true)
    expect(Array.from(p.card().querySelectorAll('.ans-result-actions button')).map((b) => b.textContent)).toEqual(['Open in Orca'])
    expect(p.q('.ans-own')!.hidden).toBe(true)
    p.answers.send(KEY, p.bot, p.need)
    p.click(p.send())
    expect(p.requests).toHaveLength(1)
  })

  it('goes quiet after five minutes without the bot reacting, and the card still cannot be sent twice', async () => {
    const p = await sendWith(async () => sent(Date.now()))
    await p.wait(5 * 60_000 + 1000)
    p.draw()
    expect(p.text('.ans-result')).toBe('The question from Nova is still listed after 5 minutes. Check the task in Orca.')
    expect(p.requests).toHaveLength(1)
  })

  it('202: not confirmed, with Open in Orca and Check delivery; the check repeats the same request id, a key does not', async () => {
    const p = await sendWith(async () => unknown)
    expect(p.text('.ans-result')).toBe('Not confirmed. The answer may or may not have reached the bot. Look at the task in Orca before answering again.')
    const buttons = Array.from(p.card().querySelectorAll<HTMLButtonElement>('.ans-result-actions button'))
    expect(buttons.map((b) => b.textContent)).toEqual(['Open in Orca', 'Check delivery'])
    p.key(buttons[1]!)
    await p.wait(0)
    expect(p.requests).toHaveLength(1)
    p.state.reply = async () => sent(Date.now())
    p.click(buttons[1]!)
    await p.wait(0)
    expect(p.requests).toHaveLength(2)
    expect(p.requests[1]).toEqual({ ...p.requests[0], check: true })
    expect(p.text('.ans-result')).toMatch(/^Sent at /)
    p.click(buttons[0]!)
    expect(p.calls).toEqual(['open Nova 101'])
  })

  it('a send that never answers (the network broke) is unconfirmed, not failed; no automatic repeat', async () => {
    const p = await sendWith(async () => Promise.reject(Error('network')))
    expect(p.text('.ans-result')).toContain('Not confirmed.')
    await p.wait(120_000)
    expect(p.requests).toHaveLength(1)
  })

  it('502 not_sent: nothing reached the bot, the draft stays, and "Try again" is a new send after the guard', async () => {
    const p = await sendWith(async () => refused('not_sent', 502))
    expect(p.text('.ans-result')).toBe('Not sent. Orca did not take the message, so nothing reached the bot.')
    expect(p.options()[0]!.getAttribute('aria-checked')).toBe('true')
    expect(p.strip().hidden).toBe(false)
    expect(p.send().textContent).toBe('Try again')
    await p.wait(GUARD_MS + 50)
    // The page draws it again by itself when the guard is over.
    expect(p.send().disabled).toBe(false)
    p.state.reply = async () => sent(Date.now())
    p.click(p.send())
    await p.wait(0)
    expect(p.requests).toHaveLength(2)
    expect(p.requests[1]!.requestId).not.toBe(p.requests[0]!.requestId)
  })

  const texts: [string, number, string, object?][] = [
    ['no_session', 401, 'Answers are blocked. Open a new plugin tab or run the floating window command in Orca.'],
    ['read_only_session', 403, 'Answers are blocked. Open a new plugin tab or run the floating window command in Orca.'],
    ['not_waiting', 409, 'The task no longer waits for you. Nothing was sent.'],
    ['no_such_item', 404, 'The task no longer waits for you. Nothing was sent.'],
    ['rate_limited', 429, 'Too many answers in a row. Try again in 17 s.', { retryAfter: 17 }],
    ['busy', 409, 'Your answer was not sent. Another answer for this task is in progress.'],
    ['duplicate', 409, 'An answer for this question was sent or is awaiting confirmation. Nothing more was sent.'],
    ['answers_off', 403, 'Answers from the board are switched off. Nothing was sent.'],
    ['text_off', 403, 'Answering in your own words is switched off in the plugin settings. Nothing was sent.'],
    ['bad_request', 400, 'Check the answer. Use 1–2000 characters, up to 40 lines and no control characters.'],
    ['demo', 403, 'Demo: nothing is sent.'],
    ['no_workspace', 502, 'Open a workspace in Orca first: the plugin needs one to send from. Nothing was sent.'],
    ['question_changed', 409, 'The bot changed its question. Review the new question.'],
  ]
  it.each(texts)('%s says its own fixed words', async (code, status, line, extra = {}) => {
    const p = await sendWith(async () => refused(code, status, extra))
    expect(p.text('.ans-result')).toBe(line)
    expect(p.requests).toHaveLength(1)
    expect(p.card().querySelector('.ans-result-actions')!.children).toHaveLength(0)
  })

  it('401 and "not waiting" keep the choice but close the strip; nothing is sent again by itself', async () => {
    for (const [code, status] of [['no_session', 401], ['not_waiting', 409]] as const) {
      const p = await sendWith(async () => refused(code, status))
      expect(p.strip().hidden, code).toBe(true)
      await p.wait(10_000)
      expect(p.requests).toHaveLength(1)
    }
  })

  it('says the same in Russian', async () => {
    const p = await sendWith(async () => refused('not_waiting', 409), { locale: 'ru' })
    expect(p.text('.ans-result')).toBe('Задача больше не ждёт вас. Ничего не отправлено.')
    expect(p.text('.ans-own')).not.toBe('')
  })

  it.each(['en', 'ru'])('distinguishes a refused answer from a shared receipt after polling (%s)', async (locale) => {
    const p = page({ locale, answers: { mode: 'text' }, reply: async () => refused('busy', 409) })
    p.click(p.q('.ans-own'))
    p.type('Cedar')
    await p.wait(GUARD_MS + 50)
    p.click(p.send())
    await p.wait(0)
    const refusedHere = locale === 'ru' ? 'Ваш ответ не отправлен.' : 'Your answer was not sent.'
    expect(p.text('.ans-result')).toContain(refusedHere)
    for (const outcome of ['unknown', 'sent'] as const) {
      p.need.answered = { eventId: 'ev-1', outcome, at: NOW }
      p.draw()
      expect(p.text('.ans-result')).toContain(refusedHere)
      expect(p.text('.ans-result')).not.toMatch(/Sent at|Отправлено в|Not confirmed|Не подтверждено/)
      expect(p.strip().hidden).toBe(true)
      expect(p.card().textContent).not.toContain('Cedar')
    }
    const shared = locale === 'ru' ? 'На вопрос' : 'The question'
    expect(p.text('.ans-result')).toContain(shared)
    p.overview.answers = { mode: 'off', why: 'read_only' }
    p.draw()
    expect(p.text('.ans-receipt')).toContain(refusedHere)
    expect(p.text('.ans-receipt')).toContain(shared)
    expect(p.requests).toHaveLength(1)
  })

  it('shows what the journal says for a question another page answered: its time, a card at the end, no choices to press', () => {
    const p = page()
    p.need.since = NOW - 10 * 24 * 3_600_000
    p.need.answered = { eventId: 'ev-1', at: NOW - 60_000, outcome: 'sent' }
    p.draw()
    expect(p.text('.ans-result')).toBe(`The question from Nova was answered at ${clock(NOW - 60_000, 'en')}. Check the task in Orca.`)
    expect(p.options().every((b) => b.disabled)).toBe(true)
    expect(Array.from(p.view.el.querySelectorAll('.need-bot')).at(-1)?.textContent).toBe('Nova')
    p.need.answered = { eventId: 'ev-1', at: NOW - 6 * 60_000, outcome: 'sent' }
    p.draw()
    expect(p.text('.ans-result')).toBe('The question from Nova is still listed after 5 minutes. Check the task in Orca.')
    p.need.answered = { eventId: 'ev-old', at: NOW - 1000, outcome: 'sent' }
    p.draw()
    expect(p.text('.ans-result')).toBe('')
    expect(p.options().some((b) => !b.disabled)).toBe(true)
  })
})

describe('a page that may not answer has no way to', () => {
  const none = (p: Page) => {
    expect(p.card().querySelectorAll('textarea, input, .ans-send, .ans-strip, .ans-own, .opt-pick, form')).toHaveLength(0)
    expect(p.card().querySelector('.ans-full')).toBeNull()
    expect(p.card().querySelector('ul.options')?.getAttribute('role')).toBe('list')
    const buttons = Array.from(p.card().querySelectorAll('button')).filter((b) => !b.classList.contains('need-toggle'))
    expect(buttons.map((b) => b.textContent)).toEqual(['Answer in Orca'])
  }
  const cases: [string, 'setting' | 'read_only' | 'demo' | 'unsupported', string][] = [
    ['switched off in the settings', 'setting', 'Answers from the board are switched off in the plugin settings. Answer in Orca.'],
    ['a read-only link', 'read_only', 'This page is read-only. With answers enabled, open a new plugin tab or run the floating window command in Orca.'],
    ['the demo', 'demo', 'Demo: nothing is sent.'],
    ['a page that cannot', 'unsupported', 'This page cannot send answers. Answer in Orca.'],
  ]
  it.each(cases)('%s: a list, one sentence, one button that opens Orca, and no POST ever', async (_n, why, line) => {
    const p = page({ answers: { mode: 'off', why } })
    none(p)
    expect(p.text('.ans-why')).toBe(line)
    p.click(p.q('button.answer'))
    p.key(p.q('button.answer'))
    p.card().querySelector('.options li')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await p.wait(10_000)
    expect(p.requests).toEqual([])
    expect(p.calls).toEqual(['open Nova 101', 'open Nova 101'])
  })

  it('shows confirmation from another page after losing the right to answer', () => {
    const p = page({ answers: { mode: 'off', why: 'read_only' } })
    p.need.answered = { eventId: 'ev-1', outcome: 'sent', at: NOW }
    p.draw()
    none(p)
    expect(p.text('.ans-receipt')).toContain('The question from Nova was answered at')
  })

  it('stops offering controls when the right ends under an open strip, and sends nothing', async () => {
    const p = page()
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    p.overview.answers = { mode: 'off', why: 'read_only' }
    p.draw()
    expect(p.card().querySelectorAll('.ans-send, .opt-pick')).toHaveLength(0)
    expect(p.requests).toEqual([])
  })
})

describe('the strip about the right to answer', () => {
  const bar = (p: Page) => p.view.el.querySelector<HTMLElement>('.answers-on')!

  it('says until when and offers "Block answers", which asks the page to end the right', () => {
    const p = page({ answers: { mode: 'choices', until: NOW + 3 * 3_600_000 } })
    expect(bar(p).hidden).toBe(false)
    expect(bar(p).querySelector('.ao-text')!.textContent).toBe(`Answers are on until ${clock(NOW + 3 * 3_600_000, 'en')}`)
    const block = bar(p).querySelector<HTMLButtonElement>('.ao-block')!
    expect(block.hidden).toBe(false)
    expect(block.textContent).toBe('Block answers')
    p.click(block)
    expect(p.calls).toEqual(['block'])
    expect(p.requests).toEqual([])
  })

  it('is hidden with answers off, has no button where there is no session to end, and speaks Russian', () => {
    expect(bar(page({ answers: { mode: 'off', why: 'setting' } })).hidden).toBe(true)
    const tab = page({ answers: { mode: 'choices' }, blockAnswers: false })
    expect(bar(tab).querySelector('.ao-text')!.textContent).toBe('Answers are on')
    expect(bar(tab).querySelector<HTMLElement>('.ao-block')!.hidden).toBe(true)
    const ru = page({ answers: { mode: 'choices', until: NOW + 3_600_000 }, locale: 'ru' })
    expect(bar(ru).querySelector('.ao-text')!.textContent).toBe(`Ответы включены до ${clock(NOW + 3_600_000, 'ru')}`)
    expect(bar(ru).querySelector('.ao-block')!.textContent).toBe('Заблокировать')
  })

  it('follows the overview: the strip goes when the right ends', () => {
    const p = page()
    p.overview.answers = { mode: 'off', why: 'read_only' }
    p.draw()
    expect(bar(p).hidden).toBe(true)
  })
})

describe('what a bot wrote is text', () => {
  it('a label with markup is shown as the characters and sent as the characters', async () => {
    const evil = '<img src=x onerror="window.__pwn=1"><script>1</script>'
    const p = page()
    p.need.question = { eventId: 'ev-1', text: evil, decisions: [{ question: evil, replies: [{ label: evil }] }] }
    p.draw()
    expect(p.card().querySelector('img, script')).toBeNull()
    p.click(p.options()[0]!)
    expect(p.text('.ans-yours')).toBe(`Your answer: ${evil}`)
    await p.wait(GUARD_MS + 50)
    p.click(p.send())
    await p.wait(0)
    expect(p.card().querySelector('img, script')).toBeNull()
    expect((p.requests[0] as { choices: { label: string }[] }).choices[0]!.label).toBe(evil)
  })
})

describe('a confirmation belongs to just one question', () => {
  it.each(['sent', 'refused', 'unknown', 'network'])('ignores a late %s for the previous question', async (outcome) => {
    let finish!: () => void
    const p = await sendWith(() => new Promise((resolve, reject) => {
      finish = () => outcome === 'network' ? reject(Error('lost')) :
        resolve(outcome === 'sent' ? sent() : outcome === 'unknown' ? unknown : refused('not_sent', 502))
    }))
    p.need.question = { ...p.need.question!, eventId: 'new' }
    p.draw()
    p.click(p.options()[1]!)
    finish()
    await p.wait(1000)
    expect(p.strip().hidden).toBe(false)
    expect(p.send().disabled).toBe(false)
    expect(p.q('.ans-result')!.hidden).toBe(true)
    expect(p.text('.ans-yours')).toContain('Re-run first')
  })
  it('invalidates an open confirmation when the order changes or the other page sends', async () => {
    const p = page()
    p.bot.host = 'Workshop'
    p.click(p.options()[0]!)
    expect(p.text('.need-bot')).toContain('Workshop')
    expect(p.text('.ans-to')).toContain('Workshop')
    const q = p.need.question!
    p.need.question = { ...q, decisions: q.decisions.map((d) => ({ ...d, replies: [...d.replies].reverse() })) }
    p.draw()
    expect(p.strip().hidden).toBe(true)
    p.click(p.options()[1]!)
    await p.wait(1000)
    p.need.answered = { eventId: q.eventId!, at: NOW, outcome: 'sent' }
    p.answers.send(KEY, p.bot, p.need)
    p.draw()
    expect(p.strip().hidden).toBe(true)
    expect(p.requests).toHaveLength(0)
  })
  it('hides confirmation for invalid words and restores the choices when text is turned off', () => {
    const p = page({ answers: { mode: 'text' } })
    p.click(p.q('.ans-own'))
    for (const text of ['a'.repeat(2001), 'a\n'.repeat(41), 'a\u0000b']) {
      p.type(text)
      expect(p.strip().hidden).toBe(true)
      expect(p.q('textarea')!.getAttribute('aria-invalid')).toBe('true')
    }
    p.type('ok')
    expect(p.strip().hidden).toBe(false)
    p.overview.answers = { mode: 'choices' }
    p.draw()
    expect(p.strip().hidden).toBe(true)
    expect(p.options()[0]!.disabled).toBe(false)
  })
})
