import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoSnapshot } from '../src/core/demo'
import { demoOverview } from '../src/core/demo-overview'
import { proofOf } from '../src/server/http'
import { door as makeDoor, type Door, type DoorData } from '../src/worker/door'
import { tickets as makeTickets } from '../src/worker/tickets'
import { freePort, isFree } from './free-port'

const PAGE = '<!doctype html><script>1</script>'

interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
  json: Record<string, unknown>
}
function call(
  port: number,
  method: string,
  path: string,
  o: { headers?: Record<string, string | undefined>; body?: string } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(o.headers ?? {})) if (v !== undefined) headers[k] = v
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, method, path, headers, setHost: false }, (res) => {
      const parts: Buffer[] = []
      res.on('data', (c: Buffer) => parts.push(c))
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8')
        let json: Record<string, unknown> = {}
        try {
          json = JSON.parse(text) as Record<string, unknown>
        } catch {
          // Not JSON.
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json })
      })
    })
    r.on('error', reject)
    r.end(o.body)
  })
}

const baseData = (): DoorData & { opened: [string, number | undefined][] } => {
  const opened: [string, number | undefined][] = []
  return {
    opened,
    bots: async () => [{ id: 'bot-1', name: 'Nova' }],
    snapshot: async () => demoSnapshot(),
    overview: async () => demoOverview(Date.now()),
    open: async (id, number) => {
      if (id !== 'bot-1') return 'no_bot'
      if (number !== undefined && number !== 41) return 'no_item'
      opened.push([id, number])
      return 'ok'
    },
  }
}

describe('the loopback door', () => {
  const running: Door[] = []
  afterEach(async () => {
    for (const d of running.splice(0)) await d.close()
  })
  async function up(extra: { demo?: () => boolean; port?: number } = {}) {
    const tickets = makeTickets()
    const data = baseData()
    const logs: string[] = []
    const alerts: string[] = []
    const d = await makeDoor({
      page: PAGE,
      data,
      tickets,
      seconds: () => 5,
      log: (l) => logs.push(l),
      alert: (a) => alerts.push(a),
      ...extra,
    }).start(extra.port ?? (await freePort()))

    running.push(d)
    const here = (extra: Record<string, string | undefined> = {}) => ({
      host: `127.0.0.1:${d.port}`,
      origin: `http://127.0.0.1:${d.port}`,
      'content-type': 'application/json',
      ...extra,
    })
    const post = (path: string, body: unknown, headers: Record<string, string | undefined> = {}) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      return call(d.port, 'POST', path, {
        headers: here({ 'content-length': String(Buffer.byteLength(text)), ...headers }),
        body: text,
      })
    }
    const session = async () => {
      const t = tickets.issue()
      const reply = await post('/api/session', { ticket: t.ticket })
      return { ticket: t.ticket, token: String(reply.json.token), reply }
    }
    return { d, tickets, data, logs, alerts, here, post, session }
  }

  it('answers /ping with a proof of the door’s key, an instance new at every start, and 400 to a bare ping', async () => {
    const a = await up()
    const nonce = 'ab'.repeat(16)
    const first = await call(a.d.port, 'GET', `/ping?c=${nonce}`, { headers: { host: `127.0.0.1:${a.d.port}` } })
    expect(first.status).toBe(200)
    expect(first.headers['content-type']).toContain('application/json')
    expect(String(first.json.instance)).toMatch(/^[A-Za-z0-9._:-]{1,64}$/)
    expect(a.d.pingKey).toMatch(/^[0-9a-f]{64}$/)
    expect(first.json.proof).toBe(proofOf(a.d.pingKey, nonce, String(first.json.instance)))
    expect(first.json.proof).not.toBe(proofOf('0'.repeat(64), nonce, String(first.json.instance)))
    for (const bad of ['/ping', '/ping?c=xyz', `/ping?c=${'A'.repeat(32)}`, `/ping?c=${'a'.repeat(15)}`])
      expect((await call(a.d.port, 'GET', bad, { headers: { host: `127.0.0.1:${a.d.port}` } })).status).toBe(400)
    await a.d.close()
    running.pop()
    const b = await up()
    const second = await call(b.d.port, 'GET', `/ping?c=${nonce}`, { headers: { host: `127.0.0.1:${b.d.port}` } })
    expect(second.json.instance).not.toBe(first.json.instance)
    expect(b.d.pingKey).not.toBe(a.d.pingKey)
  })

  it('answers 400 to a request target that is not a path, and stays alive for the next request', async () => {
    const a = await up()
    const raw = (target: string) =>
      new Promise<string>((resolve) => {
        let text = ''
        const socket = connect(a.d.port, '127.0.0.1', () =>
          socket.end(`GET ${target} HTTP/1.1\r\nhost: 127.0.0.1:${a.d.port}\r\nconnection: close\r\n\r\n`),
        )
        socket
          .on('data', (chunk) => (text += chunk))
          .on('close', () => resolve(text))
          .on('error', () => resolve(text))
      })
    for (const target of ['//', '///', '//x:y', 'http://', 'http://[::1'])
      expect((await raw(target)).split(' ')[1], target).toBe('400')
    expect((await call(a.d.port, 'GET', '/', { headers: { host: `127.0.0.1:${a.d.port}` } })).status).toBe(200)
  })

  it('answers /ping at once while the worker is busy reading bots', async () => {
    const a = await up()
    const { token } = await a.session()
    a.data.overview = () => new Promise(() => undefined)
    void call(a.d.port, 'GET', '/api/overview', {
      headers: a.here({ authorization: `Bearer ${token}`, 'content-type': undefined, origin: undefined }),
    }).catch(() => undefined)
    const started = Date.now()
    const reply = await call(a.d.port, 'GET', `/ping?c=${'cd'.repeat(16)}`, {
      headers: { host: `127.0.0.1:${a.d.port}` },
    })
    expect(reply.status).toBe(200)
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('logs a trade, a ping from a program and a refusal, by name only', async () => {
    const a = await up()
    await a.session()
    await call(a.d.port, 'GET', `/ping?c=${'ef'.repeat(16)}`, { headers: { host: `127.0.0.1:${a.d.port}` } })
    await a.post('/api/session', { ticket: 'C'.repeat(43) })
    expect(a.logs).toContain('door: a page traded its ticket (1 live sessions)')
    expect(a.logs).toContain('door: ping from a program')
    expect(a.logs).toContain('door: POST /api/session refused (bad_ticket)')
  })

  it('serves the page the board server embeds: the one with the web stand-in for Orca', () => {
    const web = readFileSync(new URL('../editor/web.html', import.meta.url), 'utf8')
    const server = readFileSync(new URL('../server/board-server.cjs', import.meta.url), 'utf8')
    expect(web).toContain('kanban-for-bot:door')
    expect(web).toContain('/api/session')
    // The server embeds the same build of the page (esbuild escapes the string its own way).
    expect(server).toContain('kanban-for-bot:door')
    expect(readFileSync(new URL('../editor/board.html', import.meta.url), 'utf8')).not.toContain('kanban-for-bot:door')
  })

  it('serves the page with a policy and no Access-Control header anywhere', async () => {
    const a = await up()
    const page = await call(a.d.port, 'GET', '/', { headers: a.here({ origin: undefined, 'content-type': undefined }) })
    expect(page.status).toBe(200)
    expect(page.text).toBe(PAGE)
    const policy = String(page.headers['content-security-policy'])
    expect(policy).toContain("script-src 'sha256-")
    // Every fetching directive stays with the door itself: no remote origin, no wildcard.
    for (const name of ['connect-src', 'img-src', 'script-src', 'frame-src', 'form-action', 'base-uri'])
      expect(new RegExp(`${name} ('self'|'none'|data:|'sha256-[A-Za-z0-9+/=]+')(;|$)`).test(policy), name).toBe(true)
    expect(policy).not.toMatch(/https?:|\*/)
    const all = [
      page,
      await call(a.d.port, 'OPTIONS', '/api/session', { headers: a.here() }),
      await a.post('/api/session', { ticket: 'x' }),
      await call(a.d.port, 'GET', '/nope', { headers: a.here() }),
    ]
    for (const r of all) expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control'))).toEqual([])
  })

  it('tells the page whether it is the window’s and whether the Demo data setting is on', async () => {
    const a = await up({ demo: () => true })
    const plain = await a.post('/api/session', { ticket: a.tickets.issue().ticket })
    expect(plain.json).toMatchObject({ window: false, demo: true })
    const win = await a.post('/api/session', { ticket: a.tickets.issue(undefined, ['read'], 12, 'window').ticket })
    expect(win.json).toMatchObject({ window: true })
    const off = await up()
    expect((await off.post('/api/session', { ticket: off.tickets.issue().ticket })).json.demo).toBe(false)
  })

  it('trades a ticket for a session once; a second try is 409 and tells the owner', async () => {
    const a = await up()
    const s = await a.session()
    expect(s.reply.status).toBe(200)
    expect(s.reply.json).toMatchObject({
      scopes: ['read'],
      expiresAt: null,
      answers: { mode: 'off', why: 'read_only' },
    })
    const again = await a.post('/api/session', { ticket: s.ticket })
    expect(again.status).toBe(409)
    expect(again.json.code).toBe('ticket_used')
    expect(a.alerts).toHaveLength(1)
    // The page that was born of the ticket is ended: whoever traded it first lost the session too.
    const ended = await call(a.d.port, 'GET', '/api/session', {
      headers: a.here({ authorization: `Bearer ${s.token}`, 'content-type': undefined, origin: undefined }),
    })
    expect(ended.status).toBe(401)
    const fresh = await a.session()
    const bad = await a.post('/api/session', { ticket: 'A'.repeat(43) })
    expect(bad.status).toBe(401)
    expect(bad.json.code).toBe('bad_ticket')
    const info = await call(a.d.port, 'GET', '/api/session', {
      headers: a.here({ authorization: `Bearer ${fresh.token}`, 'content-type': undefined, origin: undefined }),
    })
    expect(info.status).toBe(200)
    const none = await call(a.d.port, 'GET', '/api/overview', {
      headers: a.here({ 'content-type': undefined, origin: undefined }),
    })
    expect(none.status).toBe(401)
  })

  it('serves the overview, bots and board to a live session, with demo data when asked', async () => {
    const a = await up()
    const { token } = await a.session()
    const get = (path: string) =>
      call(a.d.port, 'GET', path, {
        headers: a.here({ authorization: `Bearer ${token}`, 'content-type': undefined, origin: undefined }),
      })
    const overview = await get('/api/overview?demo=1')
    expect(overview.status).toBe(200)
    expect(Array.isArray(overview.json.bots)).toBe(true)
    expect(overview.json.answers).toMatchObject({ mode: 'off', why: 'demo' })
    expect(((await get('/api/overview')).json.answers as { why: string }).why).toBe('read_only')
    expect((await get('/api/bots')).json.bots).toEqual([{ id: 'bot-1', name: 'Nova' }])
    expect((await get('/api/board?bot=bot-1&range=today')).status).toBe(200)
  })

  it('runs the header checks in order, each refusal in fixed words', async () => {
    const a = await up()
    const ok = { ticket: a.tickets.issue().ticket }
    const body = JSON.stringify(ok)
    const send = (headers: Record<string, string | undefined>, method = 'POST', path = '/api/session', text = body) =>
      call(a.d.port, method, path, {
        headers: { 'content-length': String(Buffer.byteLength(text)), ...a.here(), ...headers },
        body: text,
      })
    // 2: Host (also when everything after it is wrong too).
    const host = await send({ host: 'evil.example:1', 'content-type': 'text/plain', origin: undefined })
    expect([host.status, host.json.code]).toEqual([403, 'host'])
    expect((await send({ host: `localhost:${a.d.port}`, origin: `http://localhost:${a.d.port}` })).status).toBe(200)
    // 3: Origin present and equal to the Host; Sec-Fetch-Site same-origin.
    expect((await send({ origin: undefined })).json.code).toBe('origin')
    expect((await send({ origin: 'http://evil.example' })).json.code).toBe('origin')
    expect((await send({ 'sec-fetch-site': 'cross-site' })).json.code).toBe('origin')
    // 4: method and path.
    expect((await send({}, 'POST', '/api/nothing')).status).toBe(404)
    expect((await send({}, 'PUT')).status).toBe(405)
    expect((await send({}, 'OPTIONS')).status).toBe(405)
    expect((await send({}, 'DELETE', '/api/open')).status).toBe(405)
    // 5: content type.
    expect((await send({ 'content-type': 'text/plain' })).status).toBe(415)
    // 6: length.
    expect((await send({ 'content-length': undefined, 'transfer-encoding': 'chunked' })).status).toBe(411)
    expect((await send({ 'content-length': '20000' })).status).toBe(413)
  })

  it('stops requests with no session after 10 failed tries in a minute with 429 and Retry-After', async () => {
    const a = await up()
    const none = { headers: a.here({ 'content-type': undefined, origin: undefined }) }
    for (let i = 0; i < 10; i++) expect((await call(a.d.port, 'GET', '/api/bots', none)).status).toBe(401)
    const blocked = await call(a.d.port, 'GET', '/api/bots', none)
    expect(blocked.status).toBe(429)
    expect(blocked.headers['retry-after']).toBe('60')
  })

  it('never lets noise shut out the ping, the page, a page with a live session or a fresh hand-over', async () => {
    const a = await up()
    const live = await a.session()
    const none = { headers: a.here({ 'content-type': undefined, origin: undefined }) }
    for (let i = 0; i < 25; i++) await call(a.d.port, 'GET', '/api/bots', none)
    expect((await call(a.d.port, 'GET', '/api/bots', none)).status).toBe(429)
    const ping = await call(a.d.port, 'GET', `/ping?c=${'ab'.repeat(16)}`, {
      headers: { host: `127.0.0.1:${a.d.port}` },
    })
    expect(ping.status).toBe(200)
    const page = await call(a.d.port, 'GET', '/', { headers: { host: `127.0.0.1:${a.d.port}` } })
    expect(page.status).toBe(200)
    const mine = {
      headers: a.here({ authorization: `Bearer ${live.token}`, 'content-type': undefined, origin: undefined }),
    }
    expect((await call(a.d.port, 'GET', '/api/bots', mine)).status).toBe(200)
    expect((await a.session()).reply.status).toBe(200)
  })

  it('wrong tickets are counted apart, and only the trade waits for them', async () => {
    const a = await up()
    for (let i = 0; i < 60; i++) expect((await a.post('/api/session', { ticket: 'B'.repeat(43) })).status).toBe(401)
    expect((await a.post('/api/session', { ticket: 'B'.repeat(43) })).status).toBe(429)
    const none = { headers: a.here({ 'content-type': undefined, origin: undefined }) }
    expect((await call(a.d.port, 'GET', '/api/bots', none)).status).toBe(401)
  })

  it('lets a page switch what Orca shows 10 times a minute, not more', async () => {
    const a = await up()
    const { token } = await a.session()
    const auth = { authorization: `Bearer ${token}` }
    for (let i = 0; i < 10; i++)
      expect((await a.post('/api/open', { botId: 'bot-1', number: 41 }, auth)).status).toBe(200)
    expect((await a.post('/api/open', { botId: 'bot-1', number: 41 }, auth)).status).toBe(429)
  })

  it('opens an item through the plugin for a live session: bot and item are checked, extra fields refused', async () => {
    const a = await up()
    const { token } = await a.session()
    const auth = { authorization: `Bearer ${token}` }
    expect((await a.post('/api/open', { botId: 'bot-1', number: 41 })).status).toBe(401)
    expect((await a.post('/api/open', { botId: 'bot-1', number: 41 }, auth)).status).toBe(200)
    expect(a.data.opened).toEqual([['bot-1', 41]])
    expect((await a.post('/api/open', { botId: 'bot-1' }, auth)).status).toBe(200)
    expect((await a.post('/api/open', { botId: 'bot-1' }, auth)).headers['retry-after']).toBeUndefined()
    expect((await a.post('/api/open', { botId: 'nobody', number: 41 }, auth)).json.code).toBe('no_such_bot')
    expect((await a.post('/api/open', { botId: 'bot-1', number: 99 }, auth)).json.code).toBe('no_such_item')
    expect((await a.post('/api/open', { botId: 'bot-1', number: 41, url: 'orca://x' }, auth)).status).toBe(400)
    expect((await a.post('/api/open', { botId: 'bot-1', number: -1 }, auth)).status).toBe(400)
    expect((await a.post('/api/open', '{', auth)).status).toBe(400)
  })

  it('ends a session on request, and never puts a ticket or token in a log, an alert or an error', async () => {
    const a = await up()
    const s = await a.session()
    const bad = await a.post('/api/session', { ticket: 'SECRET'.padEnd(43, 'x') })
    const end = await a.post('/api/session/end', {}, { authorization: `Bearer ${s.token}` })
    expect(end.status).toBe(200)
    const after = await call(a.d.port, 'GET', '/api/bots', {
      headers: a.here({ authorization: `Bearer ${s.token}`, 'content-type': undefined, origin: undefined }),
    })
    expect(after.status).toBe(401)
    const seen = [...a.logs, ...a.alerts, bad.text, after.text, JSON.stringify(after.headers)].join('\n')
    expect(seen).not.toContain(s.ticket)
    expect(seen).not.toContain(s.token)
    expect(seen).not.toContain('SECRET')
  })

  it('answers a failure of the data in fixed words and logs only its name', async () => {
    const a = await up()
    const { token } = await a.session()
    a.data.bots = async () => {
      throw Error(`orca died with ${token}`)
    }
    const failing = await call(a.d.port, 'GET', '/api/bots', {
      headers: a.here({ authorization: `Bearer ${token}`, 'content-type': undefined, origin: undefined }),
    })
    expect(failing.status).toBe(502)
    expect(failing.text).not.toContain(token)
    expect(a.logs.join('\n')).not.toContain(token)
    expect(a.logs.join('\n')).toContain('door: GET /api/bots failed: Error')
  })

  it('takes the next free port when its own is taken', async () => {
    // Hold the first listener open and request its actual port again. Two independent
    // ephemeral allocations need not be consecutive, particularly on Linux.
    let a = await up()
    while (a.d.port >= 65_535 || !(await isFree(a.d.port + 1))) a = await up()
    const b = await up({ port: a.d.port })
    expect(b.d.port).toBe(a.d.port + 1)
    vi.useRealTimers()
  })
})
