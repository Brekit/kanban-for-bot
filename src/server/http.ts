// The board server's HTTP side, the one a network can reach. It only reads and never answers a bot:
// GET and HEAD, and nothing but the empty page and a proof of identity without the access key.
// Answering from the page goes only through the plugin's local door and its own tab, never through
// this server. The key travels in the Authorization header (the link keeps it
// in the URL fragment, which browsers never send), so it cannot end up in a request log.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BlockList, isIP } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'
import { gzipSync } from 'node:zlib'
import { demoBoard, demoOverview } from '../core/demo-overview'
import type { ClosedRange, Snapshot } from '../core/model'
import type { Answers, OverviewContent } from '../core/overview'
import { withoutActivityText } from './activity'
import { finishOverview } from '../worker/read-overview'
import { liveSeconds, type BotsReply, type SnapshotReply, type WebBot } from '../core/web'

/** An error whose text may go to the page. Any other error is logged and answered in fixed words. */
export class PublicError extends Error {}

export interface BoardData {
  bots(): Promise<WebBot[]>
  snapshot(botId: string, range: ClosedRange, fresh: boolean): Promise<Snapshot>
  /** Every bot's agents and questions, shared by all viewers. */
  overview(): Promise<OverviewContent>
}
export interface HandlerOptions {
  page: string
  instance: string
  /** The build this server runs; every answer carries it, and a page that sees it change reloads. */
  version: string
  port: () => number
  /** Read on every request, so deleting or replacing the key file takes effect at once. */
  key: () => string | null
  config: () => { hosts: string[]; allowPublic: boolean; liveSeconds?: number; activityText?: boolean }
  data: BoardData
  log?: (line: string) => void
}

const local = new BlockList()
for (const [net, bits] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  // Tailscale and other carrier-grade NAT addresses.
  ['100.64.0.0', 10],
] as const)
  local.addSubnet(net, bits, 'ipv4')
local.addAddress('::1', 'ipv6')
local.addSubnet('fc00::', 7, 'ipv6')
local.addSubnet('fe80::', 10, 'ipv6')

export function isPrivateAddress(address: string): boolean {
  const plain = address.replace(/^::ffff:/i, '').split('%')[0]!
  const family = isIP(plain)
  return family !== 0 && local.check(plain, family === 4 ? 'ipv4' : 'ipv6')
}

export function machineAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => !a.internal && a.family === 'IPv4' && !a.address.startsWith('169.254.'))
    .map((a) => a.address)
}

/** The Host header must name this machine: a page on another domain that resolves here (DNS
 *  rebinding) is refused. */
export function allowedHost(header: string | undefined, port: number, extra: string[]): boolean {
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(header ?? '')
  if (!match || Number(match[2] ?? 80) !== port) return false
  const name = match[1]!.replace(/^\[|\]$/g, '').toLowerCase()
  const own = hostname().toLowerCase().replace(/\.local$/, '')
  return ['localhost', '127.0.0.1', '::1', own, own + '.local', ...machineAddresses(), ...extra]
    .map((h) => h.toLowerCase())
    .includes(name)
}

export const proofOf = (key: string, nonce: string, instance: string) =>
  createHmac('sha256', key).update(`${nonce}.${instance}`).digest('hex')

function authorized(request: IncomingMessage, key: string | null): boolean {
  if (!key) return false
  const given = Buffer.from(request.headers.authorization ?? '')
  const wanted = Buffer.from('Bearer ' + key)
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

/** The SHA-256 source of the page's one inline script, as a CSP `script-src` value. */
export function scriptHash(page: string): string | null {
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)]
  if (scripts.length !== 1) return null
  return `'sha256-${createHash('sha256').update(scripts[0]![1]!).digest('base64')}'`
}

/** The page is one inline script and style; the policy lets that script (by its hash, so no other
 *  inline script runs) talk to this server and no other. */
export const policy = (script: string | null) =>
  `default-src 'none'; script-src ${script ?? "'none'"}; style-src 'unsafe-inline'; font-src data:; img-src data:; ` +
  "connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export function send(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  type: string,
  body: string,
  csp: string,
) {
  const zip = body.length > 1024 && /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''))
  const out = zip ? gzipSync(body) : Buffer.from(body)
  response.writeHead(status, {
    'content-type': type,
    'content-length': out.length,
    ...(zip ? { 'content-encoding': 'gzip' } : {}),
    'cache-control': 'no-store',
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  })
  response.end(request.method === 'HEAD' ? undefined : out)
}

export function handler(o: HandlerOptions) {
  // Computed once, from the page this server serves.
  const csp = policy(scriptHash(o.page))
  const json = (request: IncomingMessage, response: ServerResponse, status: number, value: unknown) =>
    send(
      request,
      response,
      status,
      'application/json; charset=utf-8',
      JSON.stringify({ ...(value as object), version: o.version }),
      csp,
    )

  return async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, error: string) => json(request, response, status, { error })
    // Parsed once: a target that is no URL (`//`, `http://`) is a bad request, not a crash.
    let path = '?'
    try {
      const config = o.config()
      const { hosts, allowPublic } = config
      if (!allowPublic && !isPrivateAddress(request.socket.remoteAddress ?? ''))
        return refuse(403, 'This board does not serve public internet addresses.')
      if (!allowedHost(request.headers.host, o.port(), hosts)) return refuse(403, 'Unknown host name.')
      const origin = request.headers.origin
      const reads = request.method === 'GET' || request.method === 'HEAD'
      const own = `http://${request.headers.host}`
      // A read may come without Origin; a page sends it with every POST, so a POST without one
      // (or with another) is not from the board's own page.
      if (reads ? origin !== undefined && origin !== own : origin !== own) return refuse(403, 'Cross-origin request.')
      if (!reads) {
        response.setHeader('allow', 'GET, HEAD')
        return refuse(405, 'The board only reads.')
      }
      let url: URL
      try {
        url = new URL(request.url ?? '/', 'http://board')
      } catch {
        return refuse(400, 'Bad request.')
      }
      path = url.pathname
      if (url.pathname === '/') return send(request, response, 200, 'text/html; charset=utf-8', o.page, csp)
      const key = o.key()
      if (url.pathname === '/ping') {
        const nonce = url.searchParams.get('c') ?? ''
        if (!key || !/^[a-f0-9]{16,64}$/.test(nonce)) return refuse(400, 'Bad request.')
        return json(request, response, 200, { instance: o.instance, proof: proofOf(key, nonce, o.instance) })
      }
      if (!authorized(request, key))
        return refuse(401, 'This link has no valid key. Open the board with the Kanban button in Orca.')
      if (url.pathname === '/api/bots')
        return json(request, response, 200, { bots: await o.data.bots() } satisfies BotsReply)
      if (url.pathname === '/api/session')
        return json(request, response, 200, { scopes: ['read'], answers: { mode: 'off', why: 'read_only' } })
      if (url.pathname === '/api/overview') {
        const demo = url.searchParams.get('demo') === '1'
        // This server never answers: its page only reads, and offers "Answer in Orca".
        const answers: Answers = { mode: 'off', why: demo ? 'demo' : 'unsupported' }
        const read = demo ? demoOverview() : await o.data.overview()
        // Public addresses get states only; so does a server whose owner turned the text off.
        const content = allowPublic || config.activityText === false ? withoutActivityText(read) : read
        return json(request, response, 200, finishOverview(content, {
          version: o.version,
          answers,
          since: url.searchParams.get('since'),
          poll: liveSeconds(config.liveSeconds),
        }))
      }
      if (url.pathname === '/api/board') {
        const botId = url.searchParams.get('bot') ?? ''
        const wanted = url.searchParams.get('range')
        const range: ClosedRange = wanted === 'week' || wanted === 'all' ? wanted : 'today'
        let snapshot: Snapshot
        if (url.searchParams.get('demo') === '1') {
          const bot = (await o.data.bots()).find((b) => b.id === botId)
          if (!bot) return refuse(404, 'No such bot on this server.')
          snapshot = { ...demoBoard(bot.id, bot.name), range }
        } else snapshot = await o.data.snapshot(botId, range, url.searchParams.get('fresh') === '1')
        const rev = createHash('sha1')
          .update(JSON.stringify({ ...snapshot, fetchedAt: 0 }))
          .digest('hex')
        return json(request, response, 200, { rev, snapshot } satisfies SnapshotReply)
      }
      return refuse(404, 'Not found.')
    } catch (error) {
      if (error instanceof PublicError) return refuse(502, error.message)
      // What went wrong goes to the server's log; the page gets fixed words, never raw text.
      const why = error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error)
      o.log?.(`http: ${request.method} ${path} failed: ${why}`)
      return refuse(502, 'The board server could not read Orca. Its log on that computer says why.')
    }
  }
}
