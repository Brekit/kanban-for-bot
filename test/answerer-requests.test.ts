// One request id, one send; an unknown outcome and how it is checked again; the rates.
import { describe, expect, it, vi } from 'vitest'
import { answerer, RATES } from '../src/worker/answer'
import { QUESTION, REQ, waitingItem, WHO } from './answer-fixtures'
import { cleanAfter, code, make, T0 } from './answerer-fixtures'

cleanAfter()

describe('one request id, one send', () => {
  it('a repeat of a sent request gets the first answer again, marked replayed, and sends nothing', async () => {
    const a = make()
    const first = await a.answer(REQ(), WHO)
    a.state.now += 5_000
    const again = await a.answer(REQ(), WHO)
    expect(a.sent).toHaveLength(1)
    expect(again.status).toBe(200)
    expect(again.body).toEqual({ ...first.body, replayed: true })
  })

  it('two at once give one hand-over and the same answer', async () => {
    let release: () => void = () => undefined
    const a = make({}, { items: [waitingItem()], now: T0, delivered: () => new Promise((r) => (release = () => r({ kind: 'sent', orcaRequestId: 'o' }))) })
    const one = a.answer(REQ(), WHO)
    const two = a.answer(REQ(), WHO)
    await vi.waitFor(() => expect(a.sent).toHaveLength(1))
    release()
    const [x, y] = await Promise.all([one, two])
    expect(a.sent).toHaveLength(1)
    expect(x.status).toBe(200)
    expect(y.status).toBe(200)
    expect(y.body).toMatchObject({ outcome: 'sent', requestId: REQ().requestId, sentAt: T0 })
  })

  it('another request remains a duplicate after ten minutes', async () => {
    const a = make()
    await a.answer(REQ(), WHO)
    a.state.now += 9 * 60_000
    const r = await a.answer(REQ({ requestId: 'b2'.repeat(16) }), WHO)
    expect([r.status, code(r)]).toEqual([409, 'duplicate'])
    expect(r.body).toMatchObject({ current: { status: 'needs_you' } })
    expect(a.sent).toHaveLength(1)
    a.state.now += 2 * 60_000
    expect(code(await a.answer(REQ({ requestId: 'c3'.repeat(16) }), WHO))).toBe('duplicate')
    expect(a.sent).toHaveLength(1)
  })

  it('other content for the same question is a duplicate', async () => {
    const a = make()
    await a.answer(REQ(), WHO)
    expect(code(await a.answer(REQ({ requestId: 'b2'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), WHO))).toBe('duplicate')
  })

  it('a duplicate is remembered across a restart of the module, from the journal', async () => {
    const a = make()
    await a.answer(REQ(), WHO)
    const b = answerer({ ...a.deps, now: () => a.state.now + 1_000 })
    expect(code(await b(REQ({ requestId: 'b2'.repeat(16) }), WHO))).toBe('duplicate')
    expect(a.sent).toHaveLength(1)
  })
})

describe('delivery integrity', () => {
  it('only one sender can claim the same event, even with separate workers and different answers', async () => {
    const a = make()
    const other = answerer(a.deps)
    const pair = await Promise.all([
      a.answer(REQ(), WHO),
      other(REQ({ requestId: 'b2'.repeat(16), choices: undefined, text: 'another' }), { ...WHO, entry: 'tab' }),
    ])
    expect(pair.map(code).sort()).toEqual(['duplicate', 'sent'])
    expect(a.sent).toHaveLength(1)
  })
  it('never sends a check that has lost its original request or a different request under the same id', async () => {
    const a = make()
    expect(code(await a.answer(REQ({ check: true }), WHO))).toBe('unknown')
    expect(a.sent).toHaveLength(0)
    await a.answer(REQ(), WHO)
    expect(code(await a.answer(REQ({ choices: undefined, text: 'another' }), WHO))).toBe('bad_request')
    expect(a.sent).toHaveLength(1)
  })
  it('blocks stale choices and words even when the event id and selected label did not change', async () => {
    const a = make()
    a.state.items = [waitingItem({ question: { ...QUESTION, text: 'Different?' } })]
    expect(code(await a.answer(REQ(), WHO))).toBe('question_changed')
    expect(code(await a.answer(REQ({ choices: undefined, text: 'ok' }), WHO))).toBe('question_changed')
    expect(a.sent).toHaveLength(0)
  })
  it('revocation while reading the question prevents delivery and frees the slot', async () => {
    const a = make()
    let active = true
    const read = a.deps.waiting
    a.deps.waiting = async (found) => {
      active = false
      return read(found)
    }
    expect(code(await a.answer(REQ(), { ...WHO, allowed: () => active }))).toBe('read_only_session')
    expect(a.sent).toHaveLength(0)
    expect(code(await a.answer(REQ(), WHO))).toBe('sent')
  })

  it('holds an unknown attempt after a restart, including when the sender throws', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => { throw Error('interrupted') } })
    expect(code(await a.answer(REQ(), WHO))).toBe('unknown')
    expect(code(await answerer(a.deps)(REQ({ requestId: 'b2'.repeat(16) }), WHO))).toBe('duplicate')
    expect(a.sent).toHaveLength(1)
  })
})

describe('an unknown outcome', () => {
  it('is 202, is journalled as unknown, tells the owner, and is not sent a second time by itself', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'unknown', orcaRequestId: 'orca-9' }) })
    const r = await a.answer(REQ(), WHO)
    expect(r.status).toBe(202)
    expect(r.body).toMatchObject({ outcome: 'unknown', requestId: REQ().requestId })
    expect((await a.lines()).map((x) => x.outcome)).toEqual(['pending', 'unknown'])
    expect((await a.lines())[1]).toMatchObject({ orcaRequestId: 'orca-9' })
    expect(a.notes[0]).toContain('not confirmed')
    expect(a.sent).toHaveLength(1)
  })

  it('"Check delivery" repeats the same request with Orca\'s id and the same message; success is 200 replayed, and once only', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'unknown', orcaRequestId: 'orca-9' }) })
    await a.answer(REQ(), WHO)
    a.state.delivered = async () => ({ kind: 'sent', orcaRequestId: 'orca-9' })
    a.state.now += 3_000
    const again = await a.answer(REQ({ check: true }), WHO)
    expect((await a.lines()).map((x) => x.outcome)).toEqual(['pending', 'unknown', 'sent'])
    expect((await a.log.receipt({ hostKey: 'local', botId: REQ().botId, uid: 'uid-41', eventId: 'ev-1' }))?.outcome).toBe('sent')
    expect(a.sent).toHaveLength(2)
    expect(a.sent[1]).toEqual({ ...a.sent[0]!, retry: 'orca-9' })
    expect(again.status).toBe(200)
    expect(again.body).toMatchObject({ outcome: 'sent', replayed: true, sentAt: T0 + 3_000 })
    await a.answer(REQ(), WHO)
    expect(a.sent).toHaveLength(2)
  })

  it('stays unknown while the repeat is not known either; with no Orca id there is nothing to repeat with', async () => {
    const a = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'unknown', orcaRequestId: 'orca-9' }) })
    await a.answer(REQ(), WHO)
    expect((await a.answer(REQ({ check: true }), WHO)).status).toBe(202)
    expect(a.sent).toHaveLength(2)
    const none = make({}, { items: [waitingItem()], now: T0, delivered: async () => ({ kind: 'unknown', orcaRequestId: null }) })
    await none.answer(REQ(), WHO)
    expect((await none.answer(REQ({ check: true }), WHO)).status).toBe(202)
    expect(none.sent).toHaveLength(1)
  })
})

describe('check 10: the rates', () => {
  const body = {}
  it('6 a minute for a session; another session is not held', async () => {
    const a = make()
    for (let i = 0; i < RATES.sessionMinute; i++) await a.answer(body, WHO)
    const r = await a.answer(body, WHO)
    expect([r.status, code(r)]).toEqual([429, 'rate_limited'])
    expect(r.body).toMatchObject({ retryAfter: 60 })
    expect(code(await a.answer(body, { ...WHO, session: 'other000' }))).toBe('bad_request')
    a.state.now += 61_000
    expect(code(await a.answer(body, WHO))).toBe('bad_request')
  })

  it('tells when to come back, counted from the oldest answer of the minute', async () => {
    const a = make()
    for (let i = 0; i < RATES.sessionMinute; i++) {
      await a.answer(body, WHO)
      a.state.now += 5_000
    }
    const r = await a.answer(body, WHO)
    expect(r.body).toMatchObject({ code: 'rate_limited', retryAfter: 30 })
  })

  it('60 an hour for a session', async () => {
    const a = make()
    for (let i = 0; i < RATES.sessionHour; i++) {
      expect(code(await a.answer(body, WHO)), String(i)).toBe('bad_request')
      a.state.now += 12_000
    }
    const r = await a.answer(body, WHO)
    expect(code(r)).toBe('rate_limited')
    expect((r.body as { retryAfter: number }).retryAfter).toBeGreaterThan(60)
  })

  it('20 a minute in all, over every session', async () => {
    const a = make()
    for (let i = 0; i < RATES.allMinute; i++) expect(code(await a.answer(body, { ...WHO, session: `s${Math.floor(i / 5)}` })), String(i)).toBe('bad_request')
    expect(code(await a.answer(body, { ...WHO, session: 'fresh' }))).toBe('rate_limited')
    expect(RATES).toEqual({ sessionMinute: 6, sessionHour: 60, allMinute: 20 })
  })
})
