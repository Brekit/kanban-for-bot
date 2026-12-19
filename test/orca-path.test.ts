// The computer a bot lives on names its `orca` in many ways, or not at all. Here the real `ensure`
// starts the real built server with a made-up home and a fake CLI, and the page's data is read.
import { generateKeyPairSync } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { boardData } from '../src/server/data'
import { ensure } from '../src/server/ensure'
import { CliError } from '../src/worker/cli'
import * as f from './fixtures'
import { freePort } from './free-port'

const { publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'der' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})

const answering = `const a = process.argv.slice(2)
const out = (result) => process.stdout.write(JSON.stringify({ ok: true, result }))
if (a[0] === 'bot' && a[1] === 'list') out({ bots: [{ id: '${f.BOT_ID}', name: 'Nova' }] })
else out({ items: [], chats: [], worktrees: [], nextCursor: null })
`
const refusing = `process.stdout.write(JSON.stringify({ ok: false, error: { code: 'down', message: 'Orca is not running.' } }))
process.exit(1)
`

describe.skipIf(process.platform === 'win32')('finding orca on the computer the bot lives on', () => {
  let root = ''
  let home = ''
  let dir = ''
  let port = 0
  const at = (...parts: string[]) => join(root, ...parts)

  async function cli(path: string, body = answering) {
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, `#!${process.execPath}\n${body}`)
    await chmod(path, 0o755)
  }
  /** A terminal's environment: no `orca` anywhere unless the test puts one there. */
  const terminal = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    HOME: home,
    PATH: `${at('path')}:/usr/bin:/bin`,
    ORCA_USER_DATA_PATH: at('no-orca-here'),
    ...extra,
  })
  const press = (env: NodeJS.ProcessEnv, version = 'v1', action: 'serve' | 'stop' = 'serve') =>
    ensure(
      {
        action,
        version,
        port,
        label: 'Studio',
        hosts: [],
        allowPublic: false,
        publicKey: publicKey.toString('base64'),
      },
      { dir, env, execPath: process.execPath, script: resolve('server/board-server.cjs') },
    )
  /** The reply's two halves, whichever it is. */
  const served = (reply: Awaited<ReturnType<typeof press>>) => (reply as { server: { port: number } }).server
  const refused = (reply: Awaited<ReturnType<typeof press>>) => (reply as { error: string }).error
  const written = async () => JSON.parse(await readFile(join(dir, 'config.json'), 'utf8')).orca as string
  async function bots(at: number) {
    const key = (await readFile(join(dir, 'key'), 'utf8')).trim()
    const response = await fetch(`http://127.0.0.1:${at}/api/bots`, { headers: { authorization: 'Bearer ' + key } })
    return { status: response.status, body: (await response.json()) as { bots?: unknown; error?: string } }
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'kfb orca '))
    home = at('home')
    port = await freePort()
  })
  afterEach(async () => {
    await press(terminal(), 'v1', 'stop')
    for (const name of ['path', 'bindir', 'elsewhere', 'data']) await rm(at(name), { recursive: true, force: true })
    port = await freePort()
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  it.each([
    ['ORCA_CLI_COMMAND is not set', undefined, 'path/orca'],
    ['it is the bare name orca', 'orca', 'path/orca'],
    ['it is the bare name of a dev build', 'orca-dev', 'path/orca-dev'],
    ['it is a full path', 'elsewhere', 'elsewhere/orca'],
    ['it is a full path that is gone', '/nowhere/bin/orca', 'path/orca'],
    ['only ORCA_CLI_BIN_DIR has it', 'orca', 'bindir/orca'],
  ])(
    'writes the full path and serves the page when %s',
    async (_: string, command: string | undefined, expected: string) => {
      dir = at('data')
      await cli(at(expected))
      // What 0.3.0 left behind.
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'config.json'), JSON.stringify({ orca: 'orca', port, label: 'Studio', hosts: [] }))
      const extra = {
        ...(command ? { ORCA_CLI_COMMAND: command === 'elsewhere' ? at('elsewhere', 'orca') : command } : {}),
        ...(expected.startsWith('bindir') ? { ORCA_CLI_BIN_DIR: at('bindir') } : {}),
      }
      const reply = await press(terminal(extra))
      expect(reply).toMatchObject({ ok: true })
      expect(await written()).toBe(at(expected))
      expect(await bots(served(reply).port)).toEqual({
        status: 200,
        body: { bots: [{ id: f.BOT_ID, name: 'Nova' }], version: expect.any(String) },
      })
    },
    30_000,
  )

  it.each([
    ['does not answer', refusing],
    ['is nowhere to be found', null],
  ])(
    'starts nothing and says why when orca %s',
    async (_: string, body: string | null) => {
      dir = at('data')
      if (body) await cli(at('path', 'orca'), body)
      const reply = await press(terminal({ ORCA_CLI_COMMAND: 'orca' }))
      expect(reply.ok).toBe(false)
      expect(refused(reply)).toMatch(/does not work on the bot’s computer\. In Orca there, open a terminal/)
      if (body) expect(refused(reply)).toContain(`${at('path', 'orca')}: Orca is not running`)
      expect(refused(reply)).not.toMatch(/\.\)|\.\.|plugin settings/)
      await expect(readFile(join(dir, 'state.json'))).rejects.toThrow()
    },
    60_000,
  )

  it('looks again when an Orca update moved the path it wrote', async () => {
    dir = at('data')
    await cli(at('elsewhere', 'orca'))
    const reply = await press(terminal({ ORCA_CLI_COMMAND: at('elsewhere', 'orca') }))
    expect(await written()).toBe(at('elsewhere', 'orca'))
    await rm(at('elsewhere'), { recursive: true })
    await cli(at('path', 'orca'))
    expect((await bots(served(reply).port)).status).toBe(200)
  }, 30_000)

  it('says on the page what helps on that computer when orca stops working', async () => {
    dir = at('data')
    await cli(at('path', 'orca'))
    const reply = await press(terminal())
    await cli(at('path', 'orca'), refusing)
    const page = await bots(served(reply).port)
    expect(page.status).toBe(502)
    expect(page.body.error).toMatch(/^The orca command line tool does not work on the bot’s computer\./)
    expect(page.body.error).not.toMatch(/did not answer|plugin settings|\.\)/)
  }, 60_000)

  it('says in fixed words that a working CLI got no answer, and keeps the reason in the log', async () => {
    const run = () => Promise.reject(new CliError('Orca is not running.', 'orca bot list'))
    const logs: string[] = []
    await expect(
      boardData(
        run,
        () => 'Studio',
        (l) => logs.push(l),
      ).bots(),
    ).rejects.toThrow('Orca on Studio did not answer. Check that Orca is running there, then refresh.')
    expect(logs.join('\n')).toContain('Orca is not running.')
  })
})
