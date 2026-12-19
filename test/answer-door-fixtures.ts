// A loopback door wired to the real answer module, the real journal (in a temporary folder) and the
// fake `orca` of answer-fixtures: what a POST to /api/answer does, from the socket to the program.
import { request } from 'node:http'
import { connect } from 'node:net'
import { afterEach } from 'vitest'
import { demoOverview } from '../src/core/demo-overview'
import { demoSnapshot } from '../src/core/demo'
import { door as makeDoor, type Door, type DoorData } from '../src/worker/door'
import { tickets as makeTickets } from '../src/worker/tickets'
import { world, type World } from './answer-fixtures'
import { freePort } from './free-port'

export const PAGE = '<!doctype html><script>console.log(1)</script>'
export interface Reply {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
  json: Record<string, unknown>
}
export function call(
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
/** Writes the request as it is, so a header the HTTP client would add or fix can be left out. */
export const raw = (port: number, text: string) =>
  new Promise<{ status: number; text: string }>((resolve) => {
    let out = ''
    const socket = connect(port, '127.0.0.1', () => socket.write(text))
    socket
      .on('data', (c) => (out += c))
      .on('close', () => resolve({ status: Number(out.split(' ')[1]), text: out }))
      .on('error', () => resolve({ status: 0, text: out }))
    setTimeout(() => socket.destroy(), 1500)
  })

const running: Door[] = []
const worlds: World[] = []
export const cleanup = () =>
  afterEach(async () => {
    for (const d of running.splice(0)) await d.close()
    for (const w of worlds.splice(0)) w.cleanup()
  })

export async function up(o: {
  settings?: Record<string, unknown>
  clock?: () => number
  withAnswers?: boolean
  bots?: DoorData['bots']
} = {}) {
  const w = world({ settings: o.settings })
  worlds.push(w)
  const clock = o.clock ?? Date.now
  const tickets = makeTickets(clock)
  const doorLogs: string[] = []
  const alerts: string[] = []
  const d = await makeDoor({
    page: PAGE,
    data: {
      bots: o.bots ?? (async () => [{ id: 'bot-1', name: 'Nova' }]),
      snapshot: async () => demoSnapshot(),
      overview: async () => demoOverview(Date.now()),
      open: async () => 'ok',
    },
    tickets,
    seconds: () => 5,
    log: (l) => doorLogs.push(l),
    alert: (a) => alerts.push(a),
    ...(o.withAnswers === false
      ? {}
      : { answers: { settings: w.wired.settings, send: w.wired.send, mark: w.wired.mark } }),
  }).start(await freePort())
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
  const session = async (scopes: ('read' | 'answer')[] = ['read', 'answer'], hours = 12) => {
    const t = tickets.issue(undefined, scopes, hours)
    const reply = await post('/api/session', { ticket: t.ticket })
    return {
      ticket: t.ticket,
      token: String(reply.json.token),
      reply,
      auth: { authorization: `Bearer ${reply.json.token}` },
    }
  }
  /** Every text the plugin produced for the owner or its log, to look for what must not be there. */
  const everything = (replies: Reply[]) =>
    [
      ...replies.map((r) => r.text + JSON.stringify(r.headers)),
      ...doorLogs,
      ...w.logs,
      ...alerts,
      ...w.notices,
      ...Object.values(w.files()),
    ].join('\n')
  return { d, w, tickets, here, post, session, doorLogs, alerts, everything }
}
export type Up = Awaited<ReturnType<typeof up>>
