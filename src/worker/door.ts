// The loopback door: the same page the board server serves, from the plugin's own worker on
// 127.0.0.1, with data the worker reads itself, so bots on every paired computer are on it.
//
// It has no long-lived key. A button press makes a one-time ticket (tickets.ts); the page trades it
// at `POST /api/session` for a session token. Every request is held to the same header checks, and
// no answer carries an `Access-Control-*` header, so no other page can read or drive it.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import type { ClosedRange, Snapshot } from '../core/model'
import { demoBoard, demoOverview } from '../core/demo-overview'
import type { AnswerReply } from '../core/answer'
import type { Answers, OverviewContent } from '../core/overview'
import { liveSeconds, PORT_TRIES, type WebBot } from '../core/web'
import { policy, proofOf, scriptHash, send } from '../server/http'
import { finishOverview } from './read-overview'
import type { WindowBoard } from '../protocol'
import type { Entrance } from './answer'
import type { Session, Tickets } from './tickets'
import { body, pathOf, Refusal, strict, targetOf } from './door-http'

export type OpenResult = 'ok' | 'no_bot' | 'no_item'
export interface DoorData {
  incomplete?(): boolean
  bots(): Promise<WebBot[]>
  snapshot(botId: string, range: ClosedRange, fresh: boolean): Promise<Snapshot>
  overview(): Promise<OverviewContent>
  /** Takes the owner to a bot's item (or the bot itself) in Orca. Bot and item are checked against
   *  what the worker itself has read, never trusted as sent. */
  open(botId: string, number: number | undefined): Promise<OpenResult>
}
export interface DoorOptions {
  page: string
  data: DoorData
  tickets: Tickets
  seconds: () => number
  log: (line: string) => void
  /** Whether the "Demo data" setting is on: the page then shows the made-up boards. */
  demo?: () => boolean
  /** The page's "Floating window" button: whether this plugin runs where the window exists, and the hand-over. */
  float?: { mac(): boolean; open(board?: WindowBoard, allowed?: () => boolean): Promise<string> }
  /** Something the owner should be told (a ticket used twice). */
  alert: (text: string) => void
  /** Answering: the settings, read when asked, and the module that answers (checks 9 to 22). */
  answers?: {
    settings(): { answers: boolean; answersText: boolean }
    send(raw: unknown, who: Entrance): Promise<AnswerReply>
    /** What the page shows next to each waiting question: that it was answered. */
    mark(content: OverviewContent): Promise<OverviewContent>
  }
}
export interface Door {
  port: number
  instance: string
  /** 64 hex characters, new at every start; the floating window checks the door with it. */
  pingKey: string
  origin: string
  close(): Promise<void>
}

const MAX_BODY = 16_384
const FAILS = 10
const OPENS_PER_MINUTE = 10
const FLOATS_PER_MINUTE = 6
/** Wrong tickets tried at the trade: far more than a person makes, and still a wall for guessing. */
const BAD_TRADES = 60

const GET_PATHS = ['/', '/ping', '/api/session', '/api/bots', '/api/overview', '/api/board']
const POST_PATHS = ['/api/session', '/api/session/end', '/api/session/block', '/api/open', '/api/answer', '/api/float']

export function door(o: DoorOptions) {
  const csp = policy(scriptHash(o.page))
  const instance = randomBytes(12).toString('hex')
  const pingKey = randomBytes(32).toString('hex')
  const fails: number[] = []
  const badTrades: number[] = []
  const opens: number[] = []
  const floats: number[] = []
  let port = 0

  const recent = (list: number[], ms: number) => {
    const from = Date.now() - ms
    while (list.length && list[0]! < from) list.shift()
    return list.length
  }
  const failure = () => void fails.push(Date.now())

  const demoOf = (live: Session) => {
    if (o.demo?.()) live.demo = true
    return !!live.demo
  }
  const reading = new WeakMap<IncomingMessage, Session>()
  const answer = (request: IncomingMessage, response: ServerResponse, status: number, value: object) => {
    // A read started before the settings changed must never publish its former contents.
    const live = reading.get(request)
    if (live && demoOf(live)) {
      status = 409
      value = { demo: true, code: 'demo', error: 'Demo data' }
    }
    send(
      request,
      response,
      status,
      'application/json; charset=utf-8',
      JSON.stringify({ ...value, version: 'plugin' }),
      csp,
    )
  }

  /** The checks every request passes, in order. They say what is wrong in fixed words only. */
  function check(request: IncomingMessage): { reads: boolean; path: string } {
    const remote = (request.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
    if (remote !== '127.0.0.1' && remote !== '::1')
      throw new Refusal(403, 'remote', 'This door only serves this computer.')
    const host = request.headers.host ?? ''
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
      throw new Refusal(403, 'host', 'Unknown host name.')
    const method = request.method ?? ''
    const reads = method === 'GET' || method === 'HEAD'
    const origin = request.headers.origin
    if (reads ? origin !== undefined && origin !== `http://${host}` : origin !== `http://${host}`)
      throw new Refusal(403, 'origin', 'Cross-origin request.')
    const site = request.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin' && !(reads && site === 'none'))
      throw new Refusal(403, 'origin', 'Cross-origin request.')
    // A target that is not a path (`//`, `http://`, `//x:y`) is the sender's mistake: 400, nothing more.
    if (!targetOf(request)) throw new Refusal(400, 'bad_request', 'Bad request.')
    const path = pathOf(request)
    if (reads ? !GET_PATHS.includes(path) : method !== 'POST' || !POST_PATHS.includes(path)) {
      const known = GET_PATHS.includes(path) || POST_PATHS.includes(path)
      if (!known) throw new Refusal(404, 'not_found', 'Not found.')
      throw new Refusal(405, 'method', 'That method is not allowed here.', {
        allow: GET_PATHS.includes(path) ? 'GET, HEAD' : 'POST',
      })
    }
    if (!reads) {
      if (!/^application\/json(\s*;.*)?$/i.test(request.headers['content-type'] ?? ''))
        throw new Refusal(415, 'content_type', 'Send JSON.')
      if (request.headers['transfer-encoding'] !== undefined) throw new Refusal(411, 'length', 'Send a Content-Length.')
      const length = request.headers['content-length']
      if (length === undefined || !/^\d+$/.test(length)) throw new Refusal(411, 'length', 'Send a Content-Length.')
      if (Number(length) > MAX_BODY) throw new Refusal(413, 'too_big', 'That is too much.')
    }
    // The ping and the page itself never wait on the limit: they show the door is alive, and they hold
    // no secret. A request with a live session is not the noise that is counted. A trade has its own count.
    const exempt = reads && (path === '/' || path === '/ping')
    const trade = !reads && path === '/api/session'
    const limited = trade
      ? recent(badTrades, 60_000) >= BAD_TRADES
      : recent(fails, 60_000) >= FAILS && !o.tickets.session(request.headers.authorization)
    if (!exempt && limited)
      throw new Refusal(429, 'rate_limited', 'Too many failed tries. Wait a minute.', { 'retry-after': '60' })
    return { reads, path }
  }

  function sessionOf(request: IncomingMessage) {
    const live = o.tickets.session(request.headers.authorization)
    if (!live) {
      failure()
      throw new Refusal(401, 'no_session', 'This page has no live session. Press Kanban in Orca.')
    }
    return live
  }
  /** What answering means for this session, right now. */
  const answersOf = (live: Session, demo = false): Answers => {
    if (demo || demoOf(live)) return { mode: 'off', why: 'demo' }
    const set = o.answers?.settings()
    if (!o.answers) return { mode: 'off', why: 'read_only' }
    if (!set?.answers) return { mode: 'off', why: 'setting' }
    if (!live.scopes.includes('answer')) return { mode: 'off', why: 'read_only' }
    return { mode: set.answersText ? 'text' : 'choices', ...(live.expiresAt ? { until: live.expiresAt } : {}) }
  }
  const info = (live: Session) => ({
    scopes: live.scopes,
    expiresAt: live.expiresAt,
    window: live.holder === 'window',
    demo: demoOf(live),
    float: o.float?.mac() === true,
    answers: answersOf(live),
    // The page may ask the plugin to open an item in Orca, which avoids Orca's confirmation for
    // a link to another app.
    open: true,
  })

  async function route(request: IncomingMessage, response: ServerResponse) {
    const { reads, path } = check(request)
    if (reads) {
      if (path === '/') return send(request, response, 200, 'text/html; charset=utf-8', o.page, csp)
      if (path === '/ping') {
        // Answers at once, without waiting for any read of Orca, so a busy worker is still alive to
        // the window. The proof shows the answer comes from this door and not from another program
        // that took its port.
        const nonce = targetOf(request)?.searchParams.get('c') ?? ''
        if (!/^[a-f0-9]{16,64}$/.test(nonce)) throw new Refusal(400, 'bad_request', 'Bad request.')
        // A program (the window), not a page, has no Sec-Fetch-Site; its once-a-minute ask is logged.
        if (request.headers['sec-fetch-site'] === undefined) o.log('door: ping from a program')
        return answer(request, response, 200, { instance, proof: proofOf(pingKey, nonce, instance) })
      }
      const live = sessionOf(request)
      const url = targetOf(request)!
      if (path === '/api/session') return answer(request, response, 200, info(live))
      const demo = demoOf(live) || url.searchParams.get('demo') === '1'
      if (!demo) reading.set(request, live)
      const made = demo ? { demo: true } : {}
      if (path === '/api/bots') {
        const bots = demo ? demoOverview().bots.map(({ id, name }) => ({ id, name })) : await o.data.bots()
        return answer(request, response, 200, { bots, ...made, ...(!demo && o.data.incomplete?.() ? { incomplete: true } : {}) })
      }
      if (path === '/api/overview') {
        const content = demo
          ? demoOverview()
          : await (o.answers ? o.answers.mark(await o.data.overview()) : o.data.overview())
        const overview = finishOverview(content, {
          version: 'plugin',
          answers: answersOf(live, demo),
          since: url.searchParams.get('since'),
          poll: liveSeconds(o.seconds()),
        })
        return answer(request, response, 200, { ...overview, ...made })
      }
      const botId = url.searchParams.get('bot') ?? ''
      const wanted = url.searchParams.get('range')
      const range: ClosedRange = wanted === 'week' || wanted === 'all' ? wanted : 'today'
      let snapshot: Snapshot
      if (demo) {
        const bot = demoOverview().bots.find((b) => b.id === botId)
        if (!bot) throw new Refusal(409, 'demo', 'Demo data')
        snapshot = { ...demoBoard(bot.id, bot.name), range }
      } else snapshot = await o.data.snapshot(botId, range, url.searchParams.get('fresh') === '1')
      if (!demo && live.board?.botId === botId && live.board.hostKey !== snapshot.bot.hostKey)
        throw new Refusal(404, 'no_such_bot', 'The selected bot is no longer on this computer.')
      const rev = createHash('sha1')
        .update(JSON.stringify({ ...snapshot, fetchedAt: 0 }))
        .digest('hex')
      return answer(request, response, 200, { rev, snapshot, ...made })
    }
    const input = await body(request)
    if (path === '/api/session') {
      strict(input, ['ticket'])
      if (typeof input.ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.ticket)) {
        badTrades.push(Date.now())
        throw new Refusal(401, 'bad_ticket', 'This link has expired. Press Kanban in Orca.')
      }
      const trade = o.tickets.trade(input.ticket)
      if (!trade.ok) {
        badTrades.push(Date.now())
        if (trade.reason === 'ticket_used') {
          o.log(`door: a ticket was presented twice${trade.ended ? '; the session it made was ended' : ''}`)
          o.alert(
            trade.ended
              ? 'A Kanban page link was used a second time, so the page it opened was closed. If that was not you, press Kanban in Orca again.'
              : 'A Kanban page link was used a second time. If that was not you, press Kanban in Orca again.',
          )
          throw new Refusal(409, 'ticket_used', 'This link was already used. Press Kanban in Orca.')
        }
        throw new Refusal(401, 'bad_ticket', 'This link has expired. Press Kanban in Orca.')
      }
      o.log(`door: a page traded its ticket (${o.tickets.size().sessions} live sessions)`)
      return answer(request, response, 200, {
        token: trade.token,
        ...(!demoOf(trade.session) && trade.session.board ? { bot: trade.session.board.botId } : {}),
        ...info(trade.session),
      })
    }
    const live = sessionOf(request)
    if (path === '/api/session/end') {
      strict(input, [])
      o.tickets.end(request.headers.authorization)
      return answer(request, response, 200, { ok: true })
    }
    if (path === '/api/session/block') {
      strict(input, [])
      if (live.scopes.includes('answer')) {
        o.tickets.dropAnswers()
        o.log('door: answers blocked on all active pages')
      }
      return answer(request, response, 200, { ok: true, ...info(live) })
    }
    if (demoOf(live)) throw new Refusal(403, 'demo', 'Demo: nothing is sent or opened.')
    if (path === '/api/answer') {
      // Check 8: a live session with the right to answer. Then checks 9 to 22, in the answer module.
      if (!o.answers) throw new Refusal(403, 'answers_off', 'Answers are not available.')
      if (!live.scopes.includes('answer')) throw new Refusal(403, 'read_only_session', 'This page is read-only.')
      const reply = await o.answers.send(input, {
        entry: 'local',
        allowed: () => !demoOf(live) && o.tickets.session(request.headers.authorization)?.scopes.includes('answer') === true,
        session: live.id,
        remote: (request.socket.remoteAddress ?? '').replace(/^::ffff:/, ''),
        agent: String(request.headers['user-agent'] ?? ''),
      })
      const { retryAfter, ...shown } = reply.body as typeof reply.body & { retryAfter?: number }
      if (retryAfter) response.setHeader('retry-after', String(retryAfter))
      return answer(request, response, reply.status, shown)
    }
    if (path === '/api/float') {
      strict(input, ['botId', 'hostKey'])
      const { botId, hostKey } = input
      let board: WindowBoard | undefined
      if (botId !== undefined || hostKey !== undefined) {
        if (typeof botId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(botId) ||
            typeof hostKey !== 'string' || !hostKey || hostKey.length > 128)
          throw new Refusal(400, 'bad_request', 'The selected board is not valid.')
        board = { botId, hostKey }
      }
      if (!o.float?.mac()) throw new Refusal(404, 'not_found', 'Not found.')
      if (recent(floats, 60_000) >= FLOATS_PER_MINUTE)
        throw new Refusal(429, 'rate_limited', 'Too many requests.', { 'retry-after': '60' })
      floats.push(Date.now())
      const allowed = () => o.tickets.session(request.headers.authorization)?.scopes.includes('answer') === true
      return answer(request, response, 200, { text: await o.float.open(board, allowed) })
    }
    // /api/open
    strict(input, ['botId', 'number'])
    const { botId, number } = input
    if (
      typeof botId !== 'string' ||
      !botId ||
      botId.length > 128 ||
      (number !== undefined && !(Number.isInteger(number) && (number as number) > 0))
    )
      throw new Refusal(400, 'bad_request', 'The request is not valid.')
    if (recent(opens, 60_000) >= OPENS_PER_MINUTE)
      throw new Refusal(429, 'rate_limited', 'Too many requests.', { 'retry-after': '60' })
    opens.push(Date.now())
    const result = await o.data.open(botId, number as number | undefined)
    if (result === 'no_bot') throw new Refusal(404, 'no_such_bot', 'No such bot.')
    if (result === 'no_item') throw new Refusal(404, 'no_such_item', 'No such task.')
    return answer(request, response, 200, { ok: true })
  }

  const server: Server = createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      if (error instanceof Refusal) {
        o.log(`door: ${request.method} ${pathOf(request)} refused (${error.code})`)
        response.setHeader('content-type', 'application/json; charset=utf-8')
        for (const [name, value] of Object.entries(error.extra)) response.setHeader(name, value)
        // An answer is always told in the same shape: what happened, a code, a fixed text.
        if (pathOf(request) === '/api/answer')
          return answer(request, response, error.status, {
            outcome: 'refused',
            ...(error.code === 'demo' ? { demo: true } : {}),
            code: error.code,
            message: error.message,
          })
        return answer(request, response, error.status, { error: error.message, code: error.code })
      }
      // Fixed words to the page; the name of the failure to the log, never its message.
      o.log(`door: ${request.method} ${pathOf(request)} failed: ${error instanceof Error ? error.name : 'error'}`)
      if (pathOf(request) === '/api/answer')
        return answer(request, response, 502, {
          outcome: 'refused',
          code: 'not_sent',
          message: 'Not sent. Orca did not take the message, so nothing reached the bot.',
        })
      answer(request, response, 502, { error: 'The plugin could not read Orca. Its log says why.', code: 'orca' })
    })
  })

  return {
    /** Listens on `wanted`, or the next free port. */
    async start(wanted: number): Promise<Door> {
      for (let i = 0; i < PORT_TRIES; i++) {
        const candidate = wanted + i
        if (candidate > 65_535) break
        const ok = await new Promise<boolean>((resolve, reject) => {
          const failed = (error: NodeJS.ErrnoException) => {
            server.off('listening', up)
            if (error.code === 'EADDRINUSE') resolve(false)
            else reject(error)
          }
          const up = () => {
            server.off('error', failed)
            resolve(true)
          }
          server.once('error', failed)
          server.once('listening', up)
          server.listen(candidate, '127.0.0.1')
        })
        if (ok) {
          port = candidate
          return {
            port,
            instance,
            pingKey,
            origin: `http://127.0.0.1:${port}`,
            close: () => new Promise((resolve) => (server.close(() => resolve()), server.closeAllConnections())),
          }
        }
      }
      throw Error('No free port for the Kanban page on this computer.')
    },
  }
}
