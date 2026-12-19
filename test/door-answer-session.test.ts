// Tickets and sessions for answering, and the network server, which never takes an answer.
import { createServer, type Server } from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { handler } from '../src/server/http'
import { tickets as makeTickets, MAX_SESSIONS, TICKET_MS } from '../src/worker/tickets'
import { REQ } from './answer-fixtures'
import { call, cleanup, up } from './answer-door-fixtures'

cleanup()
const HOUR = 3_600_000

describe('tickets and sessions that may answer', () => {
  it('a ticket works once: the second trade is 409 ticket_used, noted and told to the owner', async () => {
    const a = await up()
    const t = a.tickets.issue(undefined, ['read', 'answer'])
    expect((await a.post('/api/session', { ticket: t.ticket })).status).toBe(200)
    const again = await a.post('/api/session', { ticket: t.ticket })
    expect([again.status, again.json.code]).toEqual([409, 'ticket_used'])
    expect(a.alerts).toHaveLength(1)
    expect(a.doorLogs.some((l) => l.startsWith('door: a ticket was presented twice'))).toBe(true)
    expect(a.everything([])).not.toContain(t.ticket)
  })

  it('a ticket lives 60 seconds; the right to answer lives as long as the ticket said', async () => {
    let now = 1_800_000_000_000
    const a = await up({ clock: () => now })
    const late = a.tickets.issue(undefined, ['read', 'answer'], 2)
    now += TICKET_MS
    expect((await a.post('/api/session', { ticket: late.ticket })).status).toBe(401)
    const s = await a.session(['read', 'answer'], 2)
    expect(s.reply.json).toMatchObject({ scopes: ['read', 'answer'], expiresAt: now + 2 * HOUR })
    now += 2 * HOUR - 1
    expect((await a.post('/api/answer', {}, s.auth)).status).toBe(400)
    now += 2
    expect((await a.post('/api/answer', {}, s.auth)).status).toBe(401)
  })

  it('a read-only session has no end of its own and no right to answer', async () => {
    const a = await up()
    const r = await a.session(['read'])
    expect(r.reply.json).toMatchObject({ scopes: ['read'], expiresAt: null, answers: { mode: 'off', why: 'read_only' } })
  })

  it('says live what answering means: the setting is read at every request', async () => {
    const a = await up({ settings: { answers: true, answersText: false } })
    const s = await a.session()
    const get = () => call(a.d.port, 'GET', '/api/session', { headers: a.here({ ...s.auth, 'content-type': undefined, origin: undefined }) })
    const first = await get()
    expect(first.json.answers).toEqual({ mode: 'choices', until: first.json.expiresAt })
    a.w.settings.answersText = true
    expect(((await get()).json.answers as { mode: string }).mode).toBe('text')
    a.w.settings.answers = false
    expect((await get()).json.answers).toEqual({ mode: 'off', why: 'setting' })
  })

  it('"Block answers" keeps the session reading and ends the right to answer for good', async () => {
    const a = await up()
    const s = await a.session()
    const blocked = await a.post('/api/session/block', {}, s.auth)
    expect(blocked.json).toMatchObject({ ok: true, scopes: ['read'], expiresAt: null, answers: { mode: 'off', why: 'read_only' } })
    expect((await a.post('/api/answer', REQ(), s.auth)).json.code).toBe('read_only_session')
    expect((await call(a.d.port, 'GET', '/api/session', { headers: a.here({ ...s.auth, 'content-type': undefined, origin: undefined }) })).status).toBe(200)
  })

  it('revokes the window, panel and pending tickets together and grants only fresh sessions', async () => {
    const a = await up()
    const first = await a.session()
    a.tickets.startPanel('panel', true, 12)
    const win = a.tickets.trade(a.tickets.issue(undefined, ['read', 'answer'], 12, 'window').ticket)
    const pending = a.tickets.issue(undefined, ['read', 'answer'])
    await a.post('/api/session/block', {}, first.auth)
    expect(win).toMatchObject({ ok: true, session: { scopes: ['read'] } })
    expect(a.tickets.trade(pending.ticket)).toMatchObject({ ok: true, session: { scopes: ['read'] } })
    a.tickets.startPanel('panel', true, 12)
    expect(a.tickets.panelUntil('panel')).toBeNull()
    expect(a.w.settings.answers).toBe(true)
    const next = await a.session()
    expect((await a.post('/api/answer', REQ(), next.auth)).status).toBe(200)
    expect((await a.post('/api/answer', REQ(), first.auth)).status).toBe(403)
  })

  it('every session loses the right when the setting is switched off, and when the board is stopped', async () => {
    const a = await up()
    const one = await a.session()
    a.tickets.dropAnswers()
    expect((await a.post('/api/answer', REQ(), one.auth)).json.code).toBe('read_only_session')
    const two = await a.session()
    a.tickets.clear()
    expect((await a.post('/api/answer', REQ(), two.auth)).status).toBe(401)
    expect((await a.post('/api/answer', REQ(), one.auth)).status).toBe(401)
    expect(a.w.calls()).toEqual([])
  })

  it('keeps at most eight sessions: the oldest can no longer answer', async () => {
    const a = await up()
    const all = []
    for (let i = 0; i < MAX_SESSIONS + 1; i++) all.push(await a.session())
    expect((await a.post('/api/answer', {}, all[0]!.auth)).status).toBe(401)
    expect((await a.post('/api/answer', {}, all[MAX_SESSIONS]!.auth)).status).toBe(400)
  })

  it('keeps only digests: no ticket or token in the plugin\'s files, logs or the module source', async () => {
    const a = await up()
    const s = await a.session()
    await a.post('/api/answer', REQ(), s.auth)
    const seen = a.everything([])
    expect(seen).not.toContain(s.token)
    expect(seen).not.toContain(s.ticket)
    expect(Object.keys(a.w.files()).sort()).toEqual(['answers.log', expect.stringMatching(/^receipts[\\/][a-f0-9]{64}$/)])
    expect(readFileSync(new URL('../src/worker/tickets.ts', import.meta.url), 'utf8')).not.toMatch(/writeFile|appendFile|localStorage/)
    expect(makeTickets().size()).toEqual({ tickets: 0, sessions: 0 })
  })
})

describe('the network server never takes an answer', () => {
  let server: Server | undefined
  afterAll(() => void server?.close())

  it('answers 405 to every method but GET and HEAD, on /api/answer and anywhere, and has no route for it', async () => {
    let port = 0
    const handle = handler({
      page: '<!doctype html><script>1</script>',
      instance: 'i',
      version: 'v',
      port: () => port,
      key: () => 'K'.repeat(43),
      config: () => ({ hosts: [], allowPublic: false }),
      data: { bots: async () => [], snapshot: async () => Promise.reject(Error('no')), overview: async () => ({ bots: [], others: 0 }) as never },
    })
    server = createServer((rq, rs) => void handle(rq, rs))
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    port = (server.address() as { port: number }).port
    const headers = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${'K'.repeat(43)}`, 'content-type': 'application/json' }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
      for (const path of ['/api/answer', '/api/session', '/api/overview', '/']) {
        const r = await call(port, method, path, { headers: { ...headers, 'content-length': '2' }, body: '{}' })
        expect(r.status, `${method} ${path}`).toBe(405)
        expect(r.headers.allow).toBe('GET, HEAD')
        expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control'))).toEqual([])
      }
    expect((await call(port, 'POST', '/api/answer', { headers: { ...headers, origin: undefined }, body: '{}' })).status).toBe(403)
    expect((await call(port, 'GET', '/api/answer', { headers })).status).toBe(404)
    const session = await call(port, 'GET', '/api/session', { headers: { ...headers, 'content-type': undefined } })
    expect(session.json.answers).toEqual({ mode: 'off', why: 'read_only' })
  })

  it('has no answer route in its source, and the door is the only listener that does', () => {
    const dir = new URL('../src/server/', import.meta.url)
    for (const name of readdirSync(dir)) expect(readFileSync(join(dir.pathname, name), 'utf8'), name).not.toMatch(/api\/answer|answerer|answer-send/)
    expect(readFileSync(new URL('../src/worker/door.ts', import.meta.url), 'utf8')).toContain("'/api/answer'")
  })
})
