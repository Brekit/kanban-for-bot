// The board server's HTTP side. It only reads: GET, and nothing but the empty page and a proof of
// identity without the access key. The key travels in the Authorization header (the link keeps it
// in the URL fragment, which browsers never send), so it cannot end up in a request log.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BlockList, isIP } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'
import { gzipSync } from 'node:zlib'
import { demoSnapshot } from '../core/demo'
import type { ClosedRange, Snapshot } from '../core/model'
import type { BotsReply, SnapshotReply, WebBot } from '../core/web'

export interface BoardData {
  bots(): Promise<WebBot[]>
  snapshot(botId: string, range: ClosedRange, fresh: boolean): Promise<Snapshot>
}
export interface HandlerOptions {
  page: string
  instance: string
  port: () => number
  /** Read on every request, so deleting or replacing the key file takes effect at once. */
  key: () => string | null
  config: () => { hosts: string[]; allowPublic: boolean }
  data: BoardData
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

/** The page is one inline script and style; the policy lets it talk to this server and no other. */
const csp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; " +
  "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

function send(request: IncomingMessage, response: ServerResponse, status: number, type: string, body: string) {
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
  const json = (request: IncomingMessage, response: ServerResponse, status: number, value: unknown) =>
    send(request, response, status, 'application/json; charset=utf-8', JSON.stringify(value))

  return async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, error: string) => json(request, response, status, { error })
    try {
      const { hosts, allowPublic } = o.config()
      if (!allowPublic && !isPrivateAddress(request.socket.remoteAddress ?? ''))
        return refuse(403, 'This board does not serve public internet addresses.')
      if (!allowedHost(request.headers.host, o.port(), hosts)) return refuse(403, 'Unknown host name.')
      const origin = request.headers.origin
      if (origin && origin !== `http://${request.headers.host}`) return refuse(403, 'Cross-origin request.')
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD')
        return refuse(405, 'The board only reads.')
      }
      const url = new URL(request.url ?? '/', 'http://board')
      if (url.pathname === '/') return send(request, response, 200, 'text/html; charset=utf-8', o.page)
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
      if (url.pathname === '/api/board') {
        const botId = url.searchParams.get('bot') ?? ''
        const wanted = url.searchParams.get('range')
        const range: ClosedRange = wanted === 'week' || wanted === 'all' ? wanted : 'today'
        let snapshot: Snapshot
        if (url.searchParams.get('demo') === '1') {
          const bot = (await o.data.bots()).find((b) => b.id === botId)
          if (!bot) return refuse(404, 'No such bot on this server.')
          const demo = demoSnapshot()
          snapshot = { ...demo, range, bot: { ...demo.bot, id: bot.id, name: bot.name } }
        } else snapshot = await o.data.snapshot(botId, range, url.searchParams.get('fresh') === '1')
        const rev = createHash('sha1')
          .update(JSON.stringify({ ...snapshot, fetchedAt: 0 }))
          .digest('hex')
        return json(request, response, 200, { rev, snapshot } satisfies SnapshotReply)
      }
      return refuse(404, 'Not found.')
    } catch (error) {
      return refuse(502, error instanceof Error ? error.message : String(error))
    }
  }
}
