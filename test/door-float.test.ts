// The page's "Floating window" button at the door: only for a session, only on a Mac, and the same hand-over.
import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { door as makeDoor, type Door, type DoorData } from '../src/worker/door'
import { tickets as makeTickets } from '../src/worker/tickets'
import { freePort } from './free-port'

const data = {
  bots: async () => [],
  snapshot: async () => ({}),
  overview: async () => ({}),
  open: async () => 'ok',
} as unknown as DoorData
const running: Door[] = []
afterEach(async () => {
  for (const d of running.splice(0)) await d.close()
})

async function up(mac: boolean, opened: string[] = []) {
  const tickets = makeTickets()
  const d = await makeDoor({
    page: '<!doctype html><script>1</script>',
    data,
    tickets,
    seconds: () => 5,
    log: () => undefined,
    alert: () => undefined,
    float: {
      mac: () => mac,
      open: async (board, allowed) => (opened.push(board ? `${board.hostKey}:${board.botId}:${allowed?.()}` : 'open'), 'Opened the Kanban page in the floating window.'),
    },
  }).start(await freePort())
  running.push(d)
  const post = (path: string, body: object, token?: string) =>
    new Promise<{ status: number; json: Record<string, unknown> }>((resolve, reject) => {
      const text = JSON.stringify(body)
      const r = request(
        {
          host: '127.0.0.1',
          port: d.port,
          method: 'POST',
          path,
          setHost: false,
          headers: {
            host: `127.0.0.1:${d.port}`,
            origin: `http://127.0.0.1:${d.port}`,
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(text)),
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
        },
        (res) => {
          const parts: Buffer[] = []
          res.on('data', (c: Buffer) => parts.push(c))
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(parts).toString('utf8')) }),
          )
        },
      )
      r.on('error', reject)
      r.end(text)
    })
  const token = async () => String((await post('/api/session', { ticket: tickets.issue().ticket })).json.token)
  return { post, token, d, tickets }
}

describe('POST /api/float', () => {
  it('hands the page to the window for a session on a Mac, and tells the page the button may show', async () => {
    const opened: string[] = []
    const a = await up(true, opened)
    const token = await a.token()
    const reply = await a.post('/api/float', {}, token)
    expect(reply.status).toBe(200)
    expect(reply.json.text).toBe('Opened the Kanban page in the floating window.')
    expect(opened).toEqual(['open'])
  })

  it('forwards only a complete board and does not upgrade a read-only session', async () => {
    const opened: string[] = []
    const a = await up(true, opened)
    const token = await a.token()
    expect((await a.post('/api/float', { botId: 'second' }, token)).status).toBe(400)
    expect((await a.post('/api/float', { botId: 'second', hostKey: 'remote' }, token)).status).toBe(200)
    expect(opened).toEqual(['remote:second:false'])
    const { ticket } = a.tickets.issue(undefined, ['read'], 12, 'window', { botId: 'second', hostKey: 'remote' })
    expect((await a.post('/api/session', { ticket })).json).toMatchObject({ window: true, bot: 'second', scopes: ['read'] })
  })

  it('says float:true in the session only on a Mac', async () => {
    const mac = await up(true)
    const other = await up(false)
    const info = async (a: Awaited<ReturnType<typeof up>>) =>
      (await a.post('/api/session', { ticket: a.tickets.issue().ticket })).json.float
    expect(await info(mac)).toBe(true)
    expect(await info(other)).toBe(false)
  })

  it('refuses without a session, and where there is no window to hand to', async () => {
    const opened: string[] = []
    const a = await up(true, opened)
    expect((await a.post('/api/float', {})).status).toBe(401)
    const off = await up(false, opened)
    const token = await off.token()
    expect((await off.post('/api/float', {}, token)).status).toBe(404)
    expect(opened).toEqual([])
  })

  it('takes no input and is limited to six a minute', async () => {
    const a = await up(true)
    const token = await a.token()
    expect((await a.post('/api/float', { url: 'x' }, token)).status).toBe(400)
    for (let i = 0; i < 6; i++) expect((await a.post('/api/float', {}, token)).status).toBe(200)
    expect((await a.post('/api/float', {}, token)).status).toBe(429)
  })
})
