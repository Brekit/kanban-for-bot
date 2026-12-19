// POST /api/answer on the loopback door: every check of the list fails with its own code, in order,
// and none of them reaches Orca. The fake `orca` records every start; a refusal leaves it unstarted.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { REQ } from './answer-fixtures'
import { call, cleanup, PAGE, raw, up } from './answer-door-fixtures'

cleanup()

const stamp = (r: { status: number; json: Record<string, unknown> }) => [r.status, r.json.code ?? r.json.outcome]

describe('POST /api/answer: the checks, each with its own code', () => {
  it('check 9, switched off while a session is open: 403 answers_off, and Orca is never started', async () => {
    const a = await up()
    const { auth } = await a.session()
    a.w.settings.answers = false
    const r = await a.post('/api/answer', REQ(), auth)
    expect(stamp(r)).toEqual([403, 'answers_off'])
    expect(r.json).toMatchObject({ outcome: 'refused', message: expect.stringContaining('switched off') })
    expect(a.w.calls()).toEqual([])
    expect(a.w.files()['answers.log']).toContain('refused:answers_off')
  })

  it('a door built without answers refuses too, and a read-only session is told so', async () => {
    const none = await up({ withAnswers: false })
    const s = await none.session(['read'])
    expect(stamp(await none.post('/api/answer', REQ(), s.auth))).toEqual([403, 'answers_off'])
    const a = await up()
    const read = await a.session(['read'])
    const r = await a.post('/api/answer', REQ(), read.auth)
    expect(stamp(r)).toEqual([403, 'read_only_session'])
    expect(a.w.calls()).toEqual([])
    expect(none.w.calls()).toEqual([])
  })

  it('a session that lost the right to answer (block, or the setting switched off and on again) is read-only', async () => {
    const a = await up()
    const s = await a.session()
    expect((await a.post('/api/session/block', {}, s.auth)).status).toBe(200)
    expect(stamp(await a.post('/api/answer', REQ(), s.auth))).toEqual([403, 'read_only_session'])
    const t = await a.session()
    a.tickets.dropAnswers()
    expect(stamp(await a.post('/api/answer', REQ(), t.auth))).toEqual([403, 'read_only_session'])
    expect(a.w.calls()).toEqual([])
  })

  it('check 1 and 2: not the loopback Host name and port', async () => {
    const a = await up()
    const { auth } = await a.session()
    for (const host of ['evil.example', `127.0.0.1:${a.d.port + 1}`, '127.0.0.1', `localhost.evil.test:${a.d.port}`, `[::1]:${a.d.port}`]) {
      const r = await a.post('/api/answer', REQ(), { ...auth, host })
      expect(stamp(r), host).toEqual([403, 'host'])
    }
    const ok = await a.post('/api/answer', REQ(), { ...auth, host: `localhost:${a.d.port}`, origin: `http://localhost:${a.d.port}` })
    expect(ok.status).toBe(200)
  })

  it('check 3: Origin missing, foreign, null, or not of this Host; Sec-Fetch-Site not same-origin', async () => {
    const a = await up()
    const { auth } = await a.session()
    const own = `http://127.0.0.1:${a.d.port}`
    for (const origin of [undefined, 'http://evil.example', 'null', `${own}.evil.example`, `https://127.0.0.1:${a.d.port}`, `http://localhost:${a.d.port}`])
      expect(stamp(await a.post('/api/answer', REQ(), { ...auth, origin })), String(origin)).toEqual([403, 'origin'])
    for (const site of ['cross-site', 'same-site', 'none'])
      expect(stamp(await a.post('/api/answer', REQ(), { ...auth, 'sec-fetch-site': site })), site).toEqual([403, 'origin'])
    expect(a.w.calls()).toEqual([])
  })

  it('check 4: another method on the path is 405, an unknown path 404; OPTIONS is 405 with no Access-Control', async () => {
    const a = await up()
    const { auth } = await a.session()
    const g = await call(a.d.port, 'GET', '/api/answer', { headers: a.here({ ...auth, 'content-type': undefined, origin: undefined }) })
    expect(g.status).toBe(405)
    expect(g.headers.allow).toBe('POST')
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS'])
      expect((await call(a.d.port, method, '/api/answer', { headers: a.here(auth) })).status, method).toBe(405)
    expect((await a.post('/api/answers', REQ(), auth)).status).toBe(404)
  })

  it('check 5: Content-Type must be application/json', async () => {
    const a = await up()
    const { auth } = await a.session()
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonp', undefined])
      expect((await a.post('/api/answer', REQ(), { ...auth, 'content-type': type })).status, String(type)).toBe(415)
    expect((await a.post('/api/answer', REQ(), { ...auth, 'content-type': 'application/json; charset=utf-8' })).status).toBe(200)
  })

  it('check 6: Content-Length must be there and at most 16384; any Transfer-Encoding is refused; the body is not read', async () => {
    const a = await up()
    const { auth, token } = await a.session()
    const head = (extra: string) =>
      `POST /api/answer HTTP/1.1\r\nhost: 127.0.0.1:${a.d.port}\r\norigin: http://127.0.0.1:${a.d.port}\r\ncontent-type: application/json\r\nauthorization: Bearer ${token}\r\nconnection: close\r\n${extra}\r\n`
    const body = JSON.stringify(REQ())
    expect((await raw(a.d.port, head(''))).status).toBe(411)
    const chunked = head('transfer-encoding: chunked\r\n') + `${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`
    expect((await raw(a.d.port, chunked)).status).toBe(411)
    const both = head(`transfer-encoding: chunked\r\ncontent-length: ${body.length}\r\n`) + body
    expect((await raw(a.d.port, both)).status).not.toBe(200)
    // Too big by its header alone: refused before a byte of the body arrives.
    expect((await raw(a.d.port, head('content-length: 16385\r\n'))).status).toBe(413)
    expect((await a.post('/api/answer', REQ({ text: 'x'.repeat(16_384) }), auth)).status).toBe(413)
    expect((await a.post('/api/answer', REQ(), auth)).status).toBe(200)
  })

  it('a body that says less than its Content-Length, or is cut, never reaches the answer module', async () => {
    const a = await up()
    const { token } = await a.session()
    const head = `POST /api/answer HTTP/1.1\r\nhost: 127.0.0.1:${a.d.port}\r\norigin: http://127.0.0.1:${a.d.port}\r\ncontent-type: application/json\r\nauthorization: Bearer ${token}\r\nconnection: close\r\ncontent-length: 3000\r\n\r\n`
    const r = await raw(a.d.port, head + '{"requestId":')
    expect(r.status).not.toBe(200)
    expect(a.w.calls()).toEqual([])
  })

  it('check 8: no session, a wrong one, the token anywhere but the header, an unused ticket or a board key', async () => {
    const a = await up()
    const s = await a.session()
    const bad: Record<string, string | undefined>[] = [
      {},
      { authorization: 'Bearer ' + 'A'.repeat(43) },
      { authorization: s.token },
      { authorization: `bearer ${s.token}` },
      { authorization: `Basic ${s.token}` },
      { authorization: `Bearer ${a.tickets.issue(undefined, ['read', 'answer']).ticket}` },
      { cookie: `token=${s.token}; session=${s.token}` },
      { 'x-token': s.token },
    ]
    for (const headers of bad) expect(stamp(await a.post('/api/answer', REQ(), headers)), JSON.stringify(headers)).toEqual([401, 'no_session'])
    const inBody = await a.post('/api/answer', REQ({ token: s.token }))
    expect(inBody.status).toBe(401)
    const url = await a.post(`/api/answer?token=${s.token}&t=${s.token}`, REQ())
    expect(url.status).toBe(401)
    expect(a.w.calls()).toEqual([])
  })

  it('an expired session and an ended one are 401', async () => {
    let now = 1_800_000_000_000
    const a = await up({ clock: () => now })
    const s = await a.session(['read', 'answer'], 1)
    const gone = await a.session()
    expect((await a.post('/api/session/end', {}, gone.auth)).status).toBe(200)
    expect(stamp(await a.post('/api/answer', REQ(), gone.auth))).toEqual([401, 'no_session'])
    now += 3_600_000 + 1
    expect(stamp(await a.post('/api/answer', REQ(), s.auth))).toEqual([401, 'no_session'])
    expect(a.w.calls()).toEqual([])
  })

  it('check 7: ten failed tries in a minute make every request with no session 429 with Retry-After; a good token still passes', async () => {
    const a = await up()
    const s = await a.session()
    for (let i = 0; i < 10; i++) expect((await a.post('/api/answer', REQ(), { authorization: 'Bearer ' + 'B'.repeat(43) })).status).toBe(401)
    const r = await a.post('/api/answer', REQ(), { authorization: 'Bearer ' + 'B'.repeat(43) })
    expect(r.status).toBe(429)
    expect(r.headers['retry-after']).toBe('60')
    expect(a.w.calls()).toEqual([])
    expect((await a.post('/api/answer', REQ(), s.auth)).status).not.toBe(429)
  })

  it('check 10: the 7th answer in a minute is 429 with Retry-After; the number is in the header only', async () => {
    const a = await up()
    const s = await a.session()
    for (let i = 0; i < 6; i++) expect((await a.post('/api/answer', {}, s.auth)).status).toBe(400)
    const r = await a.post('/api/answer', {}, s.auth)
    expect(stamp(r)).toEqual([429, 'rate_limited'])
    expect(Number(r.headers['retry-after'])).toBeGreaterThanOrEqual(1)
    expect(r.json).not.toHaveProperty('retryAfter')
    expect(a.w.calls()).toEqual([])
  })

  it('check 11: an unknown field, wrong types, not JSON, a JSON that is not an object: 400 bad_request', async () => {
    const a = await up()
    const bodies: unknown[] = [
      REQ({ extra: 1 }),
      REQ({ requestId: 'xyz' }),
      REQ({ item: { number: '41', uid: 'uid-41' } }),
      REQ({ choices: 'A' }),
      REQ({ text: 'x' }),
      REQ({ choices: undefined }),
      { ...REQ(), question: 'ev-1' },
      '{"requestId":',
      '[]',
      'null',
      '"text"',
    ]
    const stamped: unknown[] = []
    for (const [i, body] of bodies.entries()) {
      // A new session each time: the rate is held per session, and this is about the body.
      const r = await a.post('/api/answer', body, (await a.session()).auth)
      stamped.push([i, r.status, r.json.code])
    }
    expect(stamped).toEqual(bodies.map((_, i) => [i, 400, 'bad_request']))
    expect(a.w.calls()).toEqual([])
  })

  it('a refusal says a fixed code and text, never what was sent or what Orca printed', async () => {
    const a = await up()
    const s = await a.session()
    const r = await a.post('/api/answer', REQ({ choices: undefined, text: 'MARKER-WORDS-9 \u0000' }), s.auth)
    expect(r.json).toEqual({ outcome: 'refused', code: 'bad_request', message: 'The answer is not valid. Nothing was sent.', version: 'plugin' })
    expect(r.text).not.toContain('MARKER')
  })
})

describe('the headers of every answer', () => {
  it('never carry Access-Control, always no-store, nosniff, no-referrer and a policy with the hash of the page script', async () => {
    const a = await up()
    const s = await a.session()
    const hash = `'sha256-${createHash('sha256').update('console.log(1)').digest('base64')}'`
    const replies = [
      await a.post('/api/answer', REQ(), s.auth),
      await a.post('/api/answer', REQ({ requestId: 'b2'.repeat(16), choices: [{ decision: 0, reply: 1, label: 'Re-run first' }] }), s.auth),
      await a.post('/api/answer', {}, s.auth),
      await a.post('/api/answer', REQ(), {}),
      await a.post('/api/answer', REQ(), { ...s.auth, origin: 'http://evil.example' }),
      await a.post('/api/answer', REQ(), { ...s.auth, 'content-type': 'text/plain' }),
      await call(a.d.port, 'OPTIONS', '/api/answer', { headers: a.here(s.auth) }),
      await call(a.d.port, 'GET', '/', { headers: a.here({ origin: undefined, 'content-type': undefined }) }),
    ]
    expect(replies.map((r) => r.status)).toEqual([200, 409, 400, 401, 403, 415, 405, 200])
    for (const r of replies) {
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control'))).toEqual([])
      expect(r.headers['cache-control']).toBe('no-store')
      expect(r.headers['x-content-type-options']).toBe('nosniff')
      expect(r.headers['referrer-policy']).toBe('no-referrer')
      expect(String(r.headers['content-security-policy'])).toContain(`script-src ${hash}`)
    }
    expect(replies.at(-1)!.text).toBe(PAGE)
  })

  it('serve the policy for the page script that is really served, whatever the page is', async () => {
    const a = await up()
    const page = await call(a.d.port, 'GET', '/', { headers: a.here({ origin: undefined, 'content-type': undefined }) })
    const script = /<script>([^]*?)<\/script>/.exec(page.text)![1]!
    expect(String(page.headers['content-security-policy'])).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`)
  })
})
