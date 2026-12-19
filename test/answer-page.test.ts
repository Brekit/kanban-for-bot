// @vitest-environment happy-dom
// The page's two steps: a pick or words open a strip, "Send answer" sends, a key never does, nothing
// is picked for the owner, the card holds still while it sends, and a changed question drops the picks.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GUARD_MS } from '../src/core/answer'
import { FREE, KEY, page, refused, sent, SHIP, TWO } from './answer-page-fixtures'

afterEach(() => vi.useRealTimers())

describe('nothing is chosen for the owner', () => {
  it('shows the options as buttons, marks the recommended one with a star and its word, and picks none', () => {
    const p = page()
    expect(p.options().map((b) => b.textContent)).toEqual(['Ship now', 'Re-run firstrecommended', 'Hold'])
    expect(p.q('.recommended')?.textContent).toContain('recommended')
    expect(p.card().querySelectorAll('.picked, [aria-checked=true]')).toHaveLength(0)
    expect(p.strip().hidden).toBe(true)
    expect(p.requests).toEqual([])
    expect(p.card().textContent).not.toMatch(/accept (the )?recommend|answer all/i)
  })

  it('does not send, open or pick anything by itself over time or on a redraw', async () => {
    const p = page()
    await p.wait(60_000)
    p.draw()
    expect(p.requests).toEqual([])
    expect(p.card().querySelectorAll('.picked')).toHaveLength(0)
  })
})

describe('step 1: a pick opens the strip and sends nothing', () => {
  it('shows to whom, what, and where it goes, with Send waiting out the guard', async () => {
    const p = page()
    p.click(p.options()[0]!)
    expect(p.requests).toEqual([])
    expect(p.strip().hidden).toBe(false)
    expect(p.text('.ans-to')).toMatch(/^To: Nova · #101 /)
    expect(p.text('.ans-yours')).toBe('Your answer: Ship now')
    expect(p.text('.ans-goes')).toBe(
      'It goes to Nova as a message about this task (this is not Orca’s own answer button). Sending does not change the task status. You cannot undo it.',
    )
    expect(p.send().textContent).toBe('Send answer')
    expect(p.send().disabled).toBe(true)
    expect(p.q('.ans-reset')!.textContent).toBe('Reset')
    expect(p.options()[0]!.getAttribute('aria-checked')).toBe('true')
    expect(GUARD_MS).toBe(800)
  })

  it('wakes Send after 800 ms without a key or a click, and not before', async () => {
    const p = page()
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS - 100)
    expect(p.send().disabled).toBe(true)
    await p.wait(200)
    expect(p.send().disabled).toBe(false)
    expect(p.requests).toEqual([])
  })

  it('starts the guard again after each change of the answer', async () => {
    const p = page()
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    expect(p.send().disabled).toBe(false)
    p.click(p.options()[2]!)
    expect(p.send().disabled).toBe(true)
    await p.wait(GUARD_MS + 50)
    expect(p.send().disabled).toBe(false)
  })

  it('refuses a send, and a pick, that the state is asked for when they do not belong', async () => {
    const p = page()
    p.answers.send(KEY, p.bot, p.need)
    await p.wait(GUARD_MS + 50)
    p.answers.send(KEY, p.bot, p.need)
    expect(p.requests).toEqual([])
    let finish: () => void = () => undefined
    const slow = page({ reply: () => new Promise((r) => (finish = () => r(sent()))) })
    slow.click(slow.options()[0]!)
    await slow.wait(GUARD_MS + 50)
    slow.click(slow.send())
    slow.answers.pick(KEY, SHIP, 0, 2)
    slow.answers.type(KEY, SHIP, 'late words')
    expect(slow.answers.peek(KEY)!.picks).toEqual({ 0: [0] })
    expect(slow.answers.peek(KEY)!.text).toBe('')
    finish()
  })

  it('refuses a send inside the guard even when asked straight at the state', async () => {
    const p = page()
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS - 50)
    p.answers.send(KEY, p.bot, p.need)
    expect(p.requests).toEqual([])
    await p.wait(100)
    p.answers.send(KEY, p.bot, p.need)
    expect(p.requests).toHaveLength(1)
  })

  it('does not let a redraw move the strip, restart the guard or confirm', async () => {
    const p = page()
    p.click(p.options()[0]!)
    const strip = p.strip()
    await p.wait(400)
    p.draw()
    p.draw()
    expect(p.strip()).toBe(strip)
    expect(p.strip().hidden).toBe(false)
    expect(p.send().disabled).toBe(true)
    await p.wait(450)
    expect(p.send().disabled).toBe(false)
    expect(p.requests).toEqual([])
  })

  it('takes a pick back: the strip closes with the last pick, and Reset clears all', async () => {
    const p = page()
    p.click(p.options()[0]!)
    p.click(p.options()[0]!)
    expect(p.strip().hidden).toBe(true)
    p.click(p.options()[1]!)
    p.click(p.q('.ans-reset'))
    expect(p.strip().hidden).toBe(true)
    expect(p.card().querySelectorAll('.picked')).toHaveLength(0)
    expect(p.requests).toEqual([])
  })

  it('Escape cancels the open strip', () => {
    const p = page()
    p.click(p.options()[1]!)
    p.q('.need-answer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(p.strip().hidden).toBe(true)
    expect(p.card().querySelectorAll('.picked')).toHaveLength(0)
  })

  it('holds to the decisions: one reply for a one-reply decision, many for a multi one, the strip only when all are answered', () => {
    const p = page({ question: TWO })
    p.click(p.options()[0]!)
    expect(p.strip().hidden).toBe(true)
    p.click(p.options()[1]!)
    expect(p.options().filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.textContent)).toEqual(['Monday'])
    p.click(p.options()[2]!)
    p.click(p.options()[4]!)
    expect(p.strip().hidden).toBe(false)
    expect(p.text('.ans-yours')).toBe('Your answer: When? → Monday\nTell whom? → Ann, Cy')
  })
})

describe('step 2 and the keys', () => {
  const ready = async () => {
    const p = page()
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    return p
  }

  it('a key press on a pick, on Send or in the words never sends or opens anything', async () => {
    const p = page()
    p.key(p.options()[0]!)
    expect(p.strip().hidden).toBe(true)
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    p.key(p.send())
    p.send().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    p.send().dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }))
    p.card().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    expect(p.requests).toEqual([])
    expect(p.send().disabled).toBe(false)
  })

  it('sends exactly one POST of indexes and labels, the question\'s event id and a fresh 32-hex request id', async () => {
    const p = await ready()
    const random = vi.spyOn(crypto, 'getRandomValues')
    p.click(p.send())
    await p.wait(0)
    expect(random).toHaveBeenCalled()
    random.mockRestore()
    expect(p.requests).toHaveLength(1)
    expect(p.requests[0]).toEqual({
      requestId: expect.stringMatching(/^[a-f0-9]{32}$/),
      hostKey: p.bot.hostKey,
      botId: 'demo-nova',
      item: { number: 101, uid: 'demo-101' },
      question: { eventId: 'ev-1' },
      choices: [{ decision: 0, reply: 0, label: 'Ship now' }],
    })
  })

  it('a double click is one POST', async () => {
    const p = await ready()
    p.click(p.send())
    p.click(p.send())
    p.click(p.send())
    await p.wait(0)
    expect(p.requests).toHaveLength(1)
  })

  it('holds the card still while it sends: frozen, nothing to change, Send and Reset off, one wait', async () => {
    let finish: () => void = () => undefined
    const p = page({ reply: () => new Promise((r) => (finish = () => r(sent()))) })
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    p.click(p.send())
    expect(p.card().classList.contains('frozen')).toBe(true)
    expect(p.send().textContent).toBe('Sending…')
    expect(p.send().disabled).toBe(true)
    expect(p.q<HTMLButtonElement>('.ans-reset')!.disabled).toBe(true)
    expect(p.options().every((b) => b.disabled)).toBe(true)
    p.click(p.options()[2]!)
    p.click(p.q('.ans-reset'))
    expect(p.options()[0]!.getAttribute('aria-checked')).toBe('true')
    expect(p.requests).toHaveLength(1)
    finish()
    await p.wait(0)
    expect(p.card().classList.contains('frozen')).toBe(false)
  })

  it('does not send while the page cannot reach the plugin, and says the choice is kept', async () => {
    const p = page({ online: false })
    p.click(p.options()[0]!)
    await p.wait(GUARD_MS + 50)
    expect(p.send().disabled).toBe(true)
    p.click(p.send())
    p.answers.send(KEY, p.bot, p.need)
    expect(p.requests).toEqual([])
    expect(p.text('.ans-result')).toBe('No connection. Your choice is kept; sending waits until the page is back.')
    expect(p.options()[0]!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('own words', () => {
  const words = () => page({ answers: { mode: 'text', until: 1_800_003_600_000 }, question: SHIP })

  it('is a button next to the choices, then a field; Enter is a new line and nothing is sent', async () => {
    const p = words()
    expect(p.q('.ans-text')!.hidden).toBe(true)
    expect(p.text('.ans-own')).toBe('Answer in my own words')
    p.click(p.q('.ans-own'))
    expect(p.q('.ans-text')!.hidden).toBe(false)
    expect(p.text('.ans-own')).toBe('Back to the choices')
    expect(p.options().every((b) => b.disabled)).toBe(true)
    const area = p.q<HTMLTextAreaElement>('.ans-text textarea')!
    expect(p.strip().hidden).toBe(true)
    p.type('first line\nsecond')
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    expect(p.requests).toEqual([])
    expect(p.strip().hidden).toBe(false)
    expect(p.text('.ans-yours')).toBe('Your answer: first line\nsecond')
    expect(p.text('.ans-count')).toBe('17 of 2000')
    await p.wait(GUARD_MS + 50)
    p.click(p.send())
    await p.wait(0)
    expect(p.requests).toHaveLength(1)
    const { choices, text } = p.requests[0] as { choices?: unknown; text?: string }
    expect([choices, text]).toEqual([undefined, 'first line\nsecond'])
  })

  it('a question with no choices at all is answered in words only; without the words setting it has no controls', () => {
    const p = page({ answers: { mode: 'text' }, question: FREE })
    expect(p.q('.ans-own')!.hidden).toBe(true)
    expect(p.q('.ans-text')!.hidden).toBe(false)
    const off = page({ answers: { mode: 'choices' }, question: FREE })
    expect(off.card().querySelector('.ans-full')).toBeNull()
    expect(off.card().querySelector('textarea')).toBeNull()
  })

  it('keeps what was typed only in the page: not in storage, not in a cookie', () => {
    const p = words()
    p.click(p.q('.ans-own'))
    p.type('SECRET-DRAFT-12')
    const stores = [window.localStorage, window.sessionStorage]
    for (const store of stores) expect(JSON.stringify(Object.entries(store ?? {}))).not.toContain('SECRET')
    expect(document.cookie).toBe('')
  })
})

describe('the question changes under the owner', () => {
  it('drops the picks and the strip, says so, and sends nothing; words typed stay', async () => {
    const p = page({ answers: { mode: 'text', until: 1_800_003_600_000 } })
    p.click(p.options()[0]!)
    expect(p.strip().hidden).toBe(false)
    p.need.question = { ...SHIP, eventId: 'ev-9' }
    p.draw()
    expect(p.strip().hidden).toBe(true)
    expect(p.card().querySelectorAll('.picked')).toHaveLength(0)
    expect(p.text('.ans-result')).toBe('The bot changed its question. Review the new question.')
    p.click(p.q('.ans-own'))
    p.type('my own words')
    p.need.question = { ...SHIP, eventId: 'ev-10' }
    p.draw()
    expect(p.strip().hidden).toBe(true)
    expect(p.q<HTMLTextAreaElement>('.ans-text textarea')!.value).toBe('my own words')
    expect(p.text('.ans-result')).toBe('The bot changed its question. Review the new question.')
    expect(p.requests).toEqual([])
    // The same words may be sent again for the new question, after a new pick of the guard.
    p.click(p.q('.ans-own'))
    expect(p.q<HTMLTextAreaElement>('.ans-text textarea')!.value).toBe('my own words')
  })

  it('a refusal from the plugin that the question or a label changed does the same and keeps the words', async () => {
    const p = page({ reply: async () => refused('question_changed', 409), answers: { mode: 'text', until: 1_800_003_600_000 } })
    p.click(p.q('.ans-own'))
    p.type('keep these')
    await p.wait(GUARD_MS + 50)
    p.click(p.send())
    await p.wait(0)
    expect(p.requests).toHaveLength(1)
    expect(p.strip().hidden).toBe(true)
    expect(p.text('.ans-result')).toBe('The bot changed its question. Review the new question.')
    expect(p.q<HTMLTextAreaElement>('.ans-text textarea')!.value).toBe('keep these')
  })
})
