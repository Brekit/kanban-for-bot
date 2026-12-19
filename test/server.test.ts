// The board server's own rules: what it refuses, what it proves, and what it never says.
import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensure } from '../src/server/ensure'
import { serve } from '../src/server/serve'
import { connect } from 'node:net'
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { demoSnapshot } from '../src/core/demo'
import { allowedHost, handler, isPrivateAddress, proofOf } from '../src/server/http'
import { freePort } from './free-port'

const KEY = 'k'.repeat(43)
const SCRIPT = 'document.title = "empty page"'
const PAGE = `<!doctype html><title>empty page</title><script>${SCRIPT}</script>`

/** fetch() may not set Host, which is what these tests are about. */
function get(port: number, path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>((resolve, reject) => {
    const asked = request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
      let body = ''
      response.on('data', (part) => (body += String(part)))
      response.on('end', () => resolve({ status: response.statusCode!, body, headers: response.headers }))
    })
    asked.on('error', reject)
    asked.end()
  })
}

/** A request line written by hand, so the target can be anything. */
function raw(port: number, target: string) {
  return new Promise<string>((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    let text = ''
    socket.on('data', (part) => (text += String(part)))
    socket.on('close', () => resolve(text))
    socket.on('error', reject)
    socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`)
  })
}

describe('the board server', () => {
  let server: Server
  let port = 0
  let key: string | null = KEY
  let reads = 0
  let broken = false
  const logs: string[] = []
  const auth = { authorization: 'Bearer ' + KEY }

  beforeAll(async () => {
    const handle = handler({
      page: PAGE,
      instance: 'instance-1',
      version: 'build-1',
      log: (line) => logs.push(line),
      port: () => port,
      key: () => key,
      config: () => ({ hosts: ['board.example'], allowPublic: false, liveSeconds: 5 }),
      data: {
        bots: async () => {
          reads++
          if (broken) throw Error('could not parse item 7 of the list')
          return [{ id: 'bot-1', name: 'Nova' }]
        },
        overview: async () => ({ bots: [], others: 0 }),
        snapshot: async (botId, range) => (reads++, { ...demoSnapshot(), range }),
      },
    })
    server = createServer((a, b) => void handle(a, b))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as { port: number }).port
  })
  afterAll(() => void server.close())

  it('gives nothing but the empty page without the key', async () => {
    for (const path of ['/api/bots', '/api/board?bot=bot-1', '/api/board?bot=bot-1&demo=1', '/nothing']) {
      for (const headers of [{} as Record<string, string>, { authorization: 'Bearer wrong' }, { authorization: KEY }]) {
        const reply = await get(port, path, headers)
        expect(reply.status).toBe(401)
        expect(reply.body).not.toContain('Nova')
      }
    }
    expect((await get(port, `/api/bots?k=${KEY}`)).status).toBe(401)
    expect(reads).toBe(0)
    expect((await get(port, '/')).body).toContain('empty page')
  })

  it('serves bots and boards with the key', async () => {
    expect(JSON.parse((await get(port, '/api/bots', auth)).body)).toEqual({
      bots: [{ id: 'bot-1', name: 'Nova' }],
      version: 'build-1',
    })
    const board = JSON.parse((await get(port, '/api/board?bot=bot-1&range=week', auth)).body)
    expect(board.snapshot.range).toBe('week')
    expect(board.rev).toMatch(/^[0-9a-f]{40}$/)
    const demo = JSON.parse((await get(port, '/api/board?bot=bot-1&demo=1', auth)).body)
    expect(demo.snapshot.bot.name).toBe('Nova')
    expect((await get(port, '/api/board?bot=nobody&demo=1', auth)).status).toBe(404)
  })

  it('only reads, and refuses other host names and origins', async () => {
    const own = { ...auth, origin: `http://127.0.0.1:${port}` }
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])
      expect((await get(port, '/api/bots', own, method)).status).toBe(405)
    // A write without an Origin, or with another one, is not from the board's page.
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'])
      expect((await get(port, '/api/bots', auth, method)).status).toBe(403)
    expect((await get(port, '/api/bots', { ...auth, origin: 'http://evil.example' }, 'POST')).status).toBe(403)
    expect((await get(port, '/api/bots', { ...auth, host: `rebound.example:${port}` })).status).toBe(403)
    expect((await get(port, '/api/bots', { ...auth, host: `board.example:${port}` })).status).toBe(200)
    expect((await get(port, '/api/bots', { ...auth, origin: 'http://evil.example' })).status).toBe(403)
    expect((await get(port, '/api/bots', { ...auth, origin: `http://127.0.0.1:${port}` })).status).toBe(200)
  })

  it('allows exactly its one inline script, by hash, and says which build it is on every answer', async () => {
    const policy = (await get(port, '/')).headers['content-security-policy'] as string
    expect(policy).toContain(`script-src 'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'`)
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/)
    expect(JSON.parse((await get(port, '/api/bots', auth)).body).version).toBe('build-1')
    expect(JSON.parse((await get(port, '/api/bots', { authorization: 'Bearer x' })).body).version).toBe('build-1')
  })

  it('answers a failed read in fixed words and logs no arguments', async () => {
    broken = true
    const reply = await get(port, '/api/bots', auth)
    broken = false
    expect(reply.status).toBe(502)
    expect(reply.body).not.toMatch(/Command failed|SECRET|--bot|parse item/)
    // The log says what went wrong: the message and where, since the page only gets fixed words.
    expect(logs.join('\n')).toMatch(/GET \/api\/bots failed: Error: could not parse item 7 of the list\n\s+at /)
  })

  it('answers a target that is no URL with 400 and goes on serving', async () => {
    for (const target of ['//', '/\\', '///', 'http://', 'http://[::1', '//x:y']) {
      const reply = await raw(port, target)
      expect(reply, target).toMatch(/^HTTP\/1\.1 400 /)
      expect(reply).not.toContain('SECRET')
    }
    expect((await get(port, '/api/bots', auth)).status).toBe(200)
    expect(logs.join('\n')).not.toContain('Invalid URL')
  })

  it('serves the overview, says nothing changed to a page that has it, and says answering is not built', async () => {
    const first = JSON.parse((await get(port, '/api/overview', auth)).body)
    expect(first).toMatchObject({
      version: 'build-1',
      answers: { mode: 'off', why: 'unsupported' },
      bots: [],
      others: 0,
      poll: 5,
    })
    expect(first.rev).toMatch(/^[0-9a-f]{40}$/)
    const same = JSON.parse((await get(port, `/api/overview?since=${first.rev}`, auth)).body)
    expect(same).toMatchObject({ unchanged: true, rev: first.rev, bots: [] })
    const demo = JSON.parse((await get(port, '/api/overview?demo=1', auth)).body)
    expect(demo.bots.map((b: { name: string }) => b.name)).toEqual(['Nova', 'Tern', 'Marlow', 'Quill'])
    expect(demo.answers.why).toBe('demo')
    expect((await get(port, '/api/overview')).status).toBe(401)
  })

  it('always says the read door only reads', async () => {
    const session = JSON.parse((await get(port, '/api/session', auth)).body)
    expect(session).toMatchObject({ scopes: ['read'], answers: { mode: 'off', why: 'read_only' } })
    expect((await get(port, '/api/session')).status).toBe(401)
    // The network door answers 405 to everything but GET and HEAD, whatever the path.
    const own = { ...auth, origin: `http://127.0.0.1:${port}` }
    for (const path of ['/api/session', '/api/overview', '/api/answer', '/api/board'])
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'])
        expect((await get(port, path, own, method)).status).toBe(405)
    expect((await get(port, '/api/overview', auth, 'HEAD')).status).toBe(200)
  })

  it('proves it holds the key without being sent it, and obeys a removed key at once', async () => {
    const nonce = 'ab'.repeat(16)
    const reply = JSON.parse((await get(port, '/ping?c=' + nonce)).body)
    expect(reply).toEqual({ instance: 'instance-1', proof: proofOf(KEY, nonce, 'instance-1'), version: 'build-1' })
    key = null
    expect((await get(port, '/api/bots', auth)).status).toBe(401)
    key = KEY
  })

  it('knows local network and Tailscale addresses from public ones, and its own names', () => {
    for (const a of ['127.0.0.1', '::1', '10.1.2.3', '172.20.0.1', '192.168.1.9', '100.101.102.103', '::ffff:10.0.0.1'])
      expect(isPrivateAddress(a), a).toBe(true)
    for (const a of ['8.8.8.8', '100.128.0.1', '172.32.0.1', '2001:db8::1', ''])
      expect(isPrivateAddress(a), a).toBe(false)
    expect(allowedHost('[::1]:5000', 5000, [])).toBe(true)
    expect(allowedHost('localhost:5000', 5001, [])).toBe(false)
    expect(allowedHost(undefined, 80, [])).toBe(false)
  })
})

describe.skipIf(process.platform === 'win32')('starting the server again', () => {
  it('replaces the host names it allows at each start instead of adding to them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kwb-ensure-'))
    const cli = join(dir, 'orca')
    writeFileSync(cli, `#!/bin/sh\necho '{"ok":true,"result":{"bots":[]}}'\n`, { mode: 0o755 })
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const port = await freePort()
    const request = (hosts: string[], action: 'serve' | 'stop' = 'serve') => ({
      action,
      version: 'test-' + hosts.join(''),
      port,
      label: 'Here',
      hosts,
      allowPublic: false,
      publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    })
    const ctx = {
      dir,
      script: join(process.cwd(), 'server/board-server.cjs'),
      env: { PATH: '/usr/bin:/bin', HOME: dir, ORCA_CLI_COMMAND: cli },
      execPath: process.execPath,
    }
    const hostsNow = () => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).hosts as string[]
    try {
      expect((await ensure(request(['old.example']), ctx)).ok).toBe(true)
      expect(hostsNow()).toEqual(['old.example'])
      expect((await ensure(request(['new.example']), ctx)).ok).toBe(true)
      expect(hostsNow()).toEqual(['new.example'])
    } finally {
      await ensure(request([], 'stop'), ctx)
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('what the overview says about agents on public addresses', () => {
  const row = { key: 'a', kind: 'chat', title: 'Fix', state: 'working', since: 1, updatedAt: 2 }
  const agent = {
    ...row,
    tool: { name: 'Bash', input: 'cat /home/someone/notes TOOLINPUT' },
    said: 'LASTWORDS',
    asked: 'ASKEDTEXT',
    waitsOn: 'a review',
  }
  const bot = { id: 'bot-1', name: 'Nova', agents: [agent], needs: [], more: 0 }
  async function overviewWith(config: { allowPublic: boolean; activityText?: boolean }) {
    const handle = handler({
      page: PAGE,
      instance: 'i',
      version: 'v',
      port: () => at,
      key: () => KEY,
      config: () => ({ hosts: [], ...config }),
      data: {
        bots: async () => [],
        snapshot: async () => demoSnapshot(),
        overview: async () => ({ bots: [bot], others: 0 }) as never,
      },
    })
    const server = createServer((a, b) => void handle(a, b))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const at = (server.address() as { port: number }).port
    try {
      const reply = await get(at, '/api/overview', { authorization: 'Bearer ' + KEY, host: `localhost:${at}` })
      return JSON.parse(reply.body).bots[0].agents[0] as Record<string, unknown>
    } finally {
      server.close()
    }
  }
  it('sends activity text on private addresses, unless the setting is off', async () => {
    expect(await overviewWith({ allowPublic: false })).toMatchObject({
      said: 'LASTWORDS',
      asked: 'ASKEDTEXT',
      tool: { name: 'Bash' },
    })
    const off = await overviewWith({ allowPublic: false, activityText: false })
    expect(Object.keys(off)).not.toEqual(expect.arrayContaining(['tool']))
    expect(JSON.stringify(off)).not.toMatch(/TOOLINPUT|LASTWORDS|ASKEDTEXT/)
  })
  it('sends states only on public addresses, whatever the setting says', async () => {
    for (const activityText of [true, undefined]) {
      const agent = await overviewWith({ allowPublic: true, activityText })
      expect(JSON.stringify(agent)).not.toMatch(/TOOLINPUT|LASTWORDS|ASKEDTEXT/)
      expect(agent).toMatchObject({ key: 'a', title: 'Fix', state: 'working', waitsOn: 'a review' })
    }
  })
})

describe('the running server process', () => {
  it('lives through a request whose target is no URL, and through a handler that throws', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kwb-serve-'))
    writeFileSync(join(dir, 'key'), KEY + '\n')
    const port = await freePort()
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({ orca: join(dir, 'no-orca'), port, label: 'Here', hosts: [], allowPublic: false }),
    )
    const silent = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const server = await serve(dir, 'build-1', 'instance-1', PAGE)
    try {
      const at = (server.address() as { port: number }).port
      for (const target of ['//', '/\\', '///', 'http://', 'http://[::1', '//x:y'])
        expect(await raw(at, target), target).toMatch(/^HTTP\/1\.1 400 /)
      expect((await get(at, '/', { host: `localhost:${at}` })).status).toBe(200)
      // The orca program is missing: a failed read is a 502, and the process is still there.
      expect((await get(at, '/api/bots', { host: `localhost:${at}`, authorization: 'Bearer ' + KEY })).status).toBe(502)
    } finally {
      silent.mockRestore()
      await new Promise((done) => server.close(done))
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
