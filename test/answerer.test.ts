// The answer module (checks 9 to 22): each check in its place, a refusal that stops everything after
// it, what is written to the journal and what is told to the owner.
import { describe, expect, it, vi } from 'vitest'
import { messageOf, SUBJECT } from '../src/core/answer'
import { questionDigest, RATES } from '../src/worker/answer'
import { BOT_ID } from './fixtures'
import { FOUND, REQ, waitingItem, WHO } from './answer-fixtures'
import { cleanAfter, code, make, T0 } from './answerer-fixtures'

cleanAfter()

describe('the order of the checks', () => {
  it('check 9: answers off refuses before the body is even read, and touches nothing', async () => {
    const a = make({ settings: () => ({ answers: false, answersText: true }) })
    const r = await a.answer('not even an object', WHO)
    expect([r.status, code(r)]).toEqual([403, 'answers_off'])
    expect(a.deps.find).not.toHaveBeenCalled()
    expect(a.deps.waiting).not.toHaveBeenCalled()
    expect(a.sent).toEqual([])
  })

  it('reads the setting live: switched off between two answers, the second is refused', async () => {
    let on = true
    const a = make({ settings: () => ({ answers: on, answersText: true }) })
    expect(code(await a.answer(REQ(), WHO))).toBe('sent')
    on = false
    expect(code(await a.answer(REQ({ requestId: 'b2'.repeat(16) }), WHO))).toBe('answers_off')
    expect(a.sent).toHaveLength(1)
  })

  it('check 10 comes before check 11: a bad body still counts for the rate', async () => {
    const a = make()
    for (let i = 0; i < RATES.sessionMinute; i++) expect(code(await a.answer({}, WHO))).toBe('bad_request')
    const r = await a.answer({}, WHO)
    expect([r.status, code(r)]).toEqual([429, 'rate_limited'])
  })

  it('check 11 comes before 13: an invalid body is bad_request even with own words off', async () => {
    const a = make({ settings: () => ({ answers: true, answersText: false }) })
    expect(code(await a.answer(REQ({ choices: undefined, text: 'x', extra: 1 }), WHO))).toBe('bad_request')
    expect(code(await a.answer(REQ({ choices: undefined, text: 'x' }), WHO))).toBe('text_off')
  })

  it('check 13 (text off) comes before check 14 (clean): the words are not even looked at', async () => {
    const a = make({ settings: () => ({ answers: true, answersText: false }) })
    expect(code(await a.answer(REQ({ choices: undefined, text: 'a\u0000b' }), WHO))).toBe('text_off')
    const on = make()
    expect(code(await on.answer(REQ({ choices: undefined, text: 'a\u0000b' }), WHO))).toBe('bad_request')
  })

  it('refuses words that clean to nothing or break the hygiene rules, without a send', async () => {
    const a = make()
    for (const text of ['   ', 'a‮b', 'a'.repeat(2001), Array(41).fill('x').join('\n')])
      expect(code(await a.answer(REQ({ choices: undefined, text, requestId: 'c3'.repeat(16) }), WHO)), text.slice(0, 5)).toBe('bad_request')
    expect(a.sent).toEqual([])
    expect(a.deps.find).not.toHaveBeenCalled()
  })

  it('check 15: a demo bot or demo item is refused before any lookup; a bot is looked for by id and host key only', async () => {
    const a = make()
    expect(code(await a.answer(REQ({ botId: 'demo-nova' }), WHO))).toBe('demo')
    expect(code(await a.answer(REQ({ item: { number: 41, uid: 'demo-41' } }), WHO))).toBe('demo')
    expect(a.deps.find).not.toHaveBeenCalled()
    await a.answer(REQ(), WHO)
    expect(a.deps.find).toHaveBeenCalledWith('local', BOT_ID)
    const none = make({ find: async () => undefined })
    const r = await none.answer(REQ(), WHO)
    expect([r.status, code(r)]).toEqual([404, 'no_such_bot'])
    const broken = make({ find: async () => Promise.reject(Error('boom')) })
    expect(code(await broken.answer(REQ(), WHO))).toBe('no_such_bot')
  })

  it('check 16: a second answer for the same task while the first is on its way is busy; another task is not', async () => {
    const releases: (() => void)[] = []
    const a = make({}, { items: [waitingItem(), waitingItem({ number: 42, uid: 'uid-42' })], now: T0, delivered: () => new Promise((r) => releases.push(() => r({ kind: 'sent', orcaRequestId: null }))) })
    const first = a.answer(REQ(), WHO)
    await vi.waitFor(() => expect(a.sent).toHaveLength(1))
    const second = await a.answer(REQ({ requestId: 'b2'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), WHO)
    expect([second.status, code(second)]).toEqual([409, 'busy'])
    const other = a.answer(REQ({ requestId: 'c3'.repeat(16), item: { number: 42, uid: 'uid-42' } }), WHO)
    await vi.waitFor(() => expect(a.sent).toHaveLength(2))
    releases.forEach((r) => r())
    expect(code(await first)).toBe('sent')
    await other
    // Even a different answer cannot take the same slot.
    a.state.delivered = undefined
    expect(code(await a.answer(REQ({ requestId: 'd4'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), WHO))).toBe('duplicate')
  })
})

describe('check 17: the question is read fresh and must be the one the owner saw', () => {
  const cases: [string, object[] | Error, Record<string, unknown>, number, string][] = [
    ['the item is gone', [], {}, 409, 'not_waiting'],
    ['another uid on that number', [waitingItem({ uid: 'uid-other' })], {}, 404, 'no_such_item'],
    ['the status changed', [waitingItem({ status: 'in_progress' })], {}, 409, 'not_waiting'],
    ['the event id changed', [waitingItem({ question: { eventId: 'ev-2', text: 't', decisions: [{ question: 'Q', replies: [{ label: 'Ship now' }] }] } })], {}, 409, 'question_changed'],
    ['the question went', [waitingItem({ question: null })], {}, 409, 'question_changed'],
    ['a label changed', [waitingItem({ question: { eventId: 'ev-1', text: 't', decisions: [{ question: 'Q', replies: [{ label: 'Ship later' }] }] } })], {}, 409, 'reply_changed'],
    ['a choice names a reply that is not there', [waitingItem()], { choices: [{ decision: 0, reply: 5, label: 'Ship now' }] }, 409, 'reply_changed'],
    ['two replies where the bot allowed one', [waitingItem()], { choices: [{ decision: 0, reply: 0, label: 'Ship now' }, { decision: 0, reply: 1, label: 'Re-run first' }] }, 400, 'bad_request'],
    ['a decision left unanswered', [waitingItem({ question: { eventId: 'ev-1', text: 't', decisions: [{ question: 'A', replies: [{ label: 'Ship now' }] }, { question: 'B', replies: [{ label: 'x' }] }] } })], {}, 400, 'bad_request'],
  ]
  it.each(cases)('%s: refused, nothing sent, no pending line, the journal says why', async (_name, items, req, status, why) => {
    const a = make({}, { items: items as object[], now: T0 })
    const r = await a.answer(REQ(req), WHO)
    expect([r.status, code(r)]).toEqual([status, why])
    expect(a.sent).toEqual([])
    const rows = await a.lines()
    expect(rows.map((x) => x.outcome)).toEqual([`refused:${why}`])
  })

  it('gives the current question and status with a stale refusal, in the shape the page shows', async () => {
    const stale = waitingItem({ question: { eventId: 'ev-2', text: 'new', decisions: [{ question: 'Q2', multi: true, replies: [{ label: 'N', recommended: true }] }] } })
    const a = make({}, { items: [stale], now: T0 })
    const r = await a.answer(REQ(), WHO)
    expect(r.body).toMatchObject({
      outcome: 'refused',
      code: 'question_changed',
      current: { status: 'needs_you', question: { eventId: 'ev-2', decisions: [{ question: 'Q2', multi: true, replies: [{ label: 'N', recommended: true }] }] } },
    })
    const gone = make({}, { items: [waitingItem({ status: 'done' })], now: T0 })
    expect((await gone.answer(REQ(), WHO)).body).toMatchObject({ code: 'not_waiting', current: { status: 'done' } })
  })

  it('reads the question for every answer, never keeping an earlier read', async () => {
    const a = make()
    await a.answer(REQ(), WHO)
    a.state.items = [waitingItem({ question: { eventId: 'ev-9', text: 't', decisions: [{ question: 'Q', replies: [{ label: 'Ship now' }] }] } })]
    expect(code(await a.answer(REQ({ requestId: 'b2'.repeat(16) }), WHO))).toBe('question_changed')
    expect(a.deps.waiting).toHaveBeenCalledTimes(2)
  })

  it('says not_sent, and sends nothing, when the question cannot be read', async () => {
    const a = make({ waiting: async () => Promise.reject(Error('SECRET orca said')) })
    const r = await a.answer(REQ(), WHO)
    expect([r.status, code(r)]).toEqual([502, 'not_sent'])
    expect(JSON.stringify(r)).not.toContain('SECRET')
    expect(a.said.join()).not.toContain('SECRET')
  })

  it('wants the owner\'s words for a question with no choices at all, and refuses choices there (no reply of theirs is there)', async () => {
    const free = waitingItem({ question: { eventId: 'ev-1', text: 'Free?', decisions: [] } })
    const a = make({}, { items: [free], now: T0 })
    expect(code(await a.answer(REQ(), WHO))).toBe('reply_changed')
    expect(code(await a.answer(REQ({ choices: undefined, text: 'yes', question: { eventId: 'ev-1', digest: questionDigest({ eventId: 'ev-1', text: 'Free?', decisions: [] }) }, requestId: 'b2'.repeat(16) }), WHO))).toBe('sent')
  })
})

describe('checks 18 to 22: the message, the journal, the hand-over, the outcome, the notice', () => {
  it('writes the message from the fresh read: the labels as the bot has them now, the subject fixed', async () => {
    const a = make()
    const r = await a.answer(REQ(), WHO)
    expect(r.status).toBe(200)
    expect(a.sent).toEqual([
      { botId: BOT_ID, item: 41, subject: SUBJECT(41), body: messageOf(41, { picked: [{ question: 'Ship now, or re-run?', labels: ['Ship now'] }] }), server: null },
    ])
  })

  it('cleans the words and sends the cleaned words; the journal has their length and hash only', async () => {
    const a = make()
    const raw = '  Ship it\r\nafter lunch  '
    await a.answer(REQ({ choices: undefined, text: raw }), WHO)
    expect(a.sent[0]!.body).toBe(messageOf(41, { text: 'Ship it\nafter lunch' }))
    const rows = await a.lines()
    expect(rows.map((x) => x.outcome)).toEqual(['pending', 'sent'])
    expect(rows[1]).toMatchObject({ mode: 'text', textLength: 'Ship it\nafter lunch'.length, picked: '' })
    expect(rows[1]!.contentSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(rows)).not.toContain('Ship it')
    expect(JSON.stringify(rows)).not.toContain('after lunch')
  })

  it('writes pending to the journal before the hand-over, then the outcome with its time and Orca\'s id', async () => {
    let atSend: unknown[] = []
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ((atSend = await a.lines()), { kind: 'sent', orcaRequestId: 'orca-77' }) })
    await a.answer(REQ(), { ...WHO, agent: 'x'.repeat(300) })
    expect(atSend).toHaveLength(1)
    expect(atSend[0]).toMatchObject({ outcome: 'pending' })
    const [pending, done] = await a.lines()
    expect(done).toMatchObject({
      outcome: 'sent',
      orcaRequestId: 'orca-77',
      requestId: REQ().requestId,
      session: 'abcd1234',
      entry: 'local',
      remote: '127.0.0.1',
      hostKey: 'local',
      botId: BOT_ID,
      number: 41,
      uid: 'uid-41',
      eventId: 'ev-1',
      version: 3,
      mode: 'choices',
      picked: '0:0',
      textLength: 0,
    })
    expect((pending!.agent as string).length).toBe(120)
  })

  it('sends nothing that could not be written down first', async () => {
    const a = make()
    vi.spyOn(a.log, 'append').mockRejectedValue(Error('disk full'))
    const r = await a.answer(REQ(), WHO)
    expect([r.status, code(r)]).toEqual([502, 'not_sent'])
    expect(a.sent).toEqual([])
  })

  it('on sent: 200 with the time, the cache of the bot let go, the owner told, the lock gone', async () => {
    const a = make()
    const r = await a.answer(REQ(), WHO)
    expect(r.body).toEqual({ outcome: 'sent', requestId: REQ().requestId, sentAt: T0 })
    expect(a.dropped).toEqual([BOT_ID])
    expect(a.notes).toEqual(['Answer sent to Nova for item #41.'])
  })

  it('passes a paired computer on as the server of the delivery', async () => {
    const found = { ...FOUND, host: { key: 'srv-key', label: 'Server', args: ['--environment=srv-1'] } }
    const a = make({ find: async () => found })
    await a.answer(REQ({ hostKey: 'srv-key' }), WHO)
    expect(a.sent[0]!.server).toBe('srv-1')
  })

  it('a refusal by Orca is 502 not_sent, journalled with its code, remembered by nobody: the same request may try again', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'refused', code: 'permission_denied' }) })
    const r = await a.answer(REQ(), WHO)
    expect([r.status, code(r)]).toEqual([502, 'not_sent'])
    expect(JSON.stringify(r)).not.toContain('permission_denied')
    expect((await a.lines()).map((x) => x.outcome)).toEqual(['pending', 'refused:permission_denied'])
    a.state.delivered = undefined
    expect(code(await a.answer(REQ(), WHO))).toBe('sent')
    expect(a.sent).toHaveLength(2)
  })

  it('no workspace to send from is told as that', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'refused', code: 'no_workspace' }) })
    const r = await a.answer(REQ(), WHO)
    expect([r.status, code(r)]).toEqual([502, 'no_workspace'])
  })
})
