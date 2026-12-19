// What POST /api/answer does once the checks pass, through the real module, the real journal and a
// fake `orca`: a stale question, a double send, what reaches the program, an unknown outcome, and
// that no secret, word or argument is left in a log, a reply or a file.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { cleanText, messageOf } from '../src/core/answer'
import { questionDigest } from '../src/worker/answer'
import { QUESTION, REQ, waitingItem } from './answer-fixtures'
import { cleanup, up, type Reply } from './answer-door-fixtures'

cleanup()
const stamp = (r: { status: number; json: Record<string, unknown> }) => [r.status, r.json.code ?? r.json.outcome]
const question = (extra: object, replies = [{ label: 'Ship now' }, { label: 'Re-run first' }]) =>
  waitingItem({ question: { eventId: 'ev-1', text: 't', decisions: [{ question: 'Ship now, or re-run?', replies }], ...extra } })
const READ = ['bot', 'item', 'list']

describe('a stale question', () => {
  const cases: [string, object[], number, string][] = [
    ['the event id changed', [question({ eventId: 'ev-2' })], 409, 'question_changed'],
    ['the status changed', [waitingItem({ status: 'in_progress' })], 409, 'not_waiting'],
    ['a label changed', [question({}, [{ label: 'Ship later' }, { label: 'Re-run first' }])], 409, 'reply_changed'],
    ['the item is gone', [], 409, 'not_waiting'],
  ]
  it.each(cases)('%s: 409, nothing reached Orca, the current question is returned', async (_n, items, status, code) => {
    const a = await up()
    const s = await a.session()
    a.w.plan.list.items = items
    a.w.save()
    const r = await a.post('/api/answer', REQ(), s.auth)
    expect(stamp(r)).toEqual([status, code])
    expect(a.w.sends()).toEqual([])
    if (items.length) expect(r.json.current).toMatchObject({ status: (items[0] as { status: string }).status })
    expect(r.json.current ?? {}).not.toHaveProperty('question.title')
  })

  it('reads the question again for every answer, from Orca and not from a cache or an older read', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.list.items = [question({ eventId: 'ev-2' })]
    a.w.save()
    expect(stamp(await a.post('/api/answer', REQ(), s.auth))).toEqual([409, 'question_changed'])
    a.w.plan.list.items = [waitingItem()]
    a.w.save()
    expect(stamp(await a.post('/api/answer', REQ(), s.auth))).toEqual([200, 'sent'])
    const reads = a.w.calls().filter((c) => c.args.slice(0, 3).join(' ') === READ.join(' '))
    expect(reads).toHaveLength(2)
    for (const read of reads) {
      expect(read.args).toEqual(expect.arrayContaining([`--bot=${a.w.found.bot.id}`, '--status=needs_you', '--limit=100']))
      expect(read.args.every((x) => !x.startsWith('--cursor'))).toBe(true)
    }
    expect(a.w.dropped).toEqual([a.w.found.bot.id])
  })
})

describe('one answer, once', () => {
  it('the same request id twice, one after the other: one send, the same answer', async () => {
    const a = await up()
    const s = await a.session()
    const first = await a.post('/api/answer', REQ(), s.auth)
    const again = await a.post('/api/answer', REQ(), s.auth)
    expect(a.w.sends()).toHaveLength(1)
    expect([first.status, again.status]).toEqual([200, 200])
    expect(again.json).toEqual({ ...first.json, replayed: true })
  })

  it('the same request id twice at once: one send, the same answer to both', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.send = { mode: 'ok', delayMs: 300 }
    a.w.save()
    const [x, y] = await Promise.all([a.post('/api/answer', REQ(), s.auth), a.post('/api/answer', REQ(), s.auth)])
    expect(a.w.sends()).toHaveLength(1)
    expect([x.status, y.status]).toEqual([200, 200])
    expect(y.json.sentAt).toBe(x.json.sentAt)
    expect(y.json.requestId).toBe(x.json.requestId)
  })

  it('any second answer under a new request id is 409 duplicate', async () => {
    const a = await up()
    const s = await a.session()
    await a.post('/api/answer', REQ(), s.auth)
    expect(stamp(await a.post('/api/answer', REQ({ requestId: 'b2'.repeat(16) }), s.auth))).toEqual([409, 'duplicate'])
    expect(a.w.sends()).toHaveLength(1)
    const other = await a.post('/api/answer', REQ({ requestId: 'c3'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), s.auth)
    expect(stamp(other)).toEqual([409, 'duplicate'])
    expect(a.w.sends()).toHaveLength(1)
  })

  it('a different answer to the same task at the same time is busy', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.send = { mode: 'ok', delayMs: 400 }
    a.w.save()
    const slow = a.post('/api/answer', REQ(), s.auth)
    await new Promise((r) => setTimeout(r, 200))
    const busy = await a.post('/api/answer', REQ({ requestId: 'b2'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), s.auth)
    expect(stamp(busy)).toEqual([409, 'busy'])
    expect((await slow).status).toBe(200)
  })
})

describe('what reaches Orca', () => {
  const HOSTILE = [
    '--pairing-code=orca://pair?x',
    '--environment=x',
    '--now',
    '-rf',
    'two\nlines\r\nand "quotes" \'single\' $(touch /tmp/pwned) `id`; rm -rf / && echo 😀',
    'x'.repeat(2000),
  ]
  it('own words: one element or standard input, never a flag; the item as a number; the message from the server', async () => {
    const a = await up()
    for (const [i, text] of HOSTILE.entries()) {
      const s = await a.session()
      const q = { ...QUESTION, eventId: 'event-' + i }
      a.w.plan.list.items = [waitingItem({ question: q })]
      a.w.save()
      const r = await a.post('/api/answer', REQ({ question: { eventId: q.eventId, digest: questionDigest(q) }, choices: undefined, text, requestId: i.toString(16).padStart(32, 'a') }), s.auth)
      expect(r.status, text.slice(0, 12)).toBe(200)
      const clean = cleanText(text)
      if (!clean.ok) throw Error('hostile text should be clean')
      const call = a.w.sends()[i]!
      expect(call.stdin).toBe(messageOf(41, { text: clean.text }))
      expect(call.args).toEqual([
        'orchestration',
        'send',
        '--from=term-1',
        `--to=bot:${a.w.found.bot.id}`,
        '--item=41',
        '--type=handoff',
        '--subject=Answer from your owner on item #41',
        '--body-file=-',
        '--full',
        '--json',
      ])
      expect(call.env).not.toHaveProperty('ORCA_AGENT_SESSION_ID')
    }
    for (const c of a.w.calls()) for (const arg of c.args) expect(arg).not.toMatch(/pairing-code=orca|--now|^-rf$|touch/)
  })

  it('a pick sends the labels the server just read, in the server\'s words, whatever the page said', async () => {
    const a = await up()
    const s = await a.session()
    const r = await a.post('/api/answer', REQ({ choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), s.auth)
    expect(r.status).toBe(200)
    expect(a.w.sends()[0]!.stdin).toBe(messageOf(41, { picked: [{ question: 'Ship now, or re-run?', labels: ['Re-run first'] }] }))
  })

  it('a paired computer is named by what discovery says, with --on', async () => {
    const a = await up()
    const s = await a.session()
    a.w.found.host.args = ['--environment=srv-9']
    await a.post('/api/answer', REQ(), s.auth)
    const reads = a.w.calls().find((c) => c.args[0] === 'bot')!
    expect(reads.args).toContain('--environment=srv-9')
    expect(a.w.sends()[0]!.args).toContain('--on=srv-9')
  })
})

describe('an unknown outcome', () => {
  it('a program that prints nothing and fails is 202 with a journal line and no second start', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.send = { mode: 'nojson' }
    a.w.save()
    const r = await a.post('/api/answer', REQ(), s.auth)
    expect(r.status).toBe(202)
    expect(r.json).toMatchObject({ outcome: 'unknown', requestId: REQ().requestId })
    expect(a.w.sends()).toHaveLength(1)
    expect(a.w.lines().map((l) => l.outcome)).toEqual(['pending', 'unknown'])
  })

  it('a code of "not known" is 202; checking again repeats the request with Orca\'s id and the same arguments, once', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.send = { mode: 'unknown', code: 'runtime_timeout' }
    a.w.plan.retry = { mode: 'ok' }
    a.w.save()
    expect((await a.post('/api/answer', REQ(), s.auth)).status).toBe(202)
    expect((await a.post('/api/answer', REQ(), s.auth)).status).toBe(202)
    expect(a.w.sends()).toHaveLength(1)
    const again = await a.post('/api/answer', REQ({ check: true }), s.auth)
    expect(again.status).toBe(200)
    expect(again.json.replayed).toBe(true)
    const [first, second] = a.w.sends()
    expect(second!.args).toEqual([...first!.args.slice(0, -2), '--retry-request=orca-req-9', ...first!.args.slice(-2)])
    expect(second!.stdin).toBe(first!.stdin)
    await a.post('/api/answer', REQ(), s.auth)
    expect(a.w.sends()).toHaveLength(2)
  })

  it('an answer that Orca refuses is 502 not_sent, with no word of what Orca said', async () => {
    const a = await up()
    const s = await a.session()
    a.w.plan.send = { mode: 'refuse', code: 'permission_denied' }
    a.w.save()
    const r = await a.post('/api/answer', REQ(), s.auth)
    expect(stamp(r)).toEqual([502, 'not_sent'])
    expect(r.text).not.toMatch(/ORCA-SAID|permission_denied/)
    expect(a.w.lines().map((l) => l.outcome)).toEqual(['pending', 'refused:permission_denied'])
  })
})

describe('nothing secret is kept', () => {
  const WORDS = 'MARKER-WORDS-7731 and a private plan'
  it('after a success and each kind of failure: no words, token, ticket, header or argument in any log, reply or file', async () => {
    const a = await up()
    const s = await a.session()
    const replies: Reply[] = []
    const go = async (over: Record<string, unknown>, mode?: 'nojson' | 'refuse' | 'unknown' | 'garbage') => {
      const q = { ...QUESTION, eventId: 'event-' + replies.length }
      a.w.plan.list.items = [waitingItem({ question: q })]
      a.w.plan.send = { mode: mode ?? 'ok' }
      a.w.save()
      replies.push(await a.post('/api/answer', REQ({ question: { eventId: q.eventId, digest: questionDigest(q) }, choices: undefined, text: WORDS + String(replies.length), ...over, requestId: `${replies.length}`.padStart(32, 'e') }), s.auth))
    }
    await go({})
    await go({}, 'nojson')
    await go({}, 'refuse')
    await go({}, 'unknown')
    await go({}, 'garbage')
    await go({ text: WORDS + '\u0000' })
    expect(replies.map((r) => r.status)).toEqual([200, 202, 502, 202, 202, 400])
    const seen = a.everything(replies)
    for (const secret of ['MARKER-WORDS', 'private plan', s.token, s.ticket, `Bearer ${s.token}`, 'ORCA-SAID-SECRET', 'Command failed', 'pairing-code']) expect(seen, secret).not.toContain(secret)
    for (const hidden of ['Ship now, or re-run', 'Task 41']) expect(a.everything([]), hidden).not.toContain(hidden)
  })

  it('the journal holds ids, indexes, the length and the SHA-256 of the message: nothing else', async () => {
    const a = await up()
    const s = await a.session()
    await a.post('/api/answer', REQ({ choices: undefined, text: WORDS }), s.auth)
    const [pending, sent] = a.w.lines()
    expect(Object.keys(sent!).sort()).toEqual(
      ['agent', 'at', 'botId', 'contentSha256', 'entry', 'eventId', 'hostKey', 'mode', 'ms', 'number', 'orcaRequestId', 'outcome', 'picked', 'remote', 'requestId', 'session', 'textLength', 'uid', 'version'].sort(),
    )
    expect(sent).toMatchObject({ session: s.token ? createHash('sha256').update(s.token).digest('hex').slice(0, 8) : '', entry: 'local', remote: '127.0.0.1', textLength: WORDS.length, mode: 'text', orcaRequestId: 'orca-req-1' })
    expect(sent!.contentSha256).toBe(createHash('sha256').update(a.w.sends()[0]!.stdin).digest('hex'))
    expect(pending).toMatchObject({ outcome: 'pending', contentSha256: sent!.contentSha256 })
    expect(JSON.stringify(a.w.lines())).not.toContain('MARKER')
  })

  it('a refused attempt that never had a pending line still gets one, without the words', async () => {
    const a = await up()
    const s = await a.session()
    await a.post('/api/answer', REQ({ choices: undefined, text: WORDS, item: { number: 41, uid: 'uid-nope' } }), s.auth)
    const [line] = a.w.lines()
    expect(line).toMatchObject({ outcome: 'refused:no_such_item', textLength: WORDS.length, contentSha256: '' })
    expect(JSON.stringify(line)).not.toContain('MARKER')
  })
})
