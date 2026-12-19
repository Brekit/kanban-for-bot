// Gets the web board running on the computer a bot lives on, and returns the address this computer
// can open it at. On this computer the server is installed and started directly; on a paired server
// both are done through a short-lived terminal there, with the `orca` CLI, so nothing has to be
// installed or typed on the server by hand.
import { execFile } from 'node:child_process'
import { constants, createHash, generateKeyPairSync, privateDecrypt, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, posix } from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { homeRowOf } from '../core/agents'
import { obj } from '../core/parse'
import { environmentEndpoint, findReply, liveSeconds, type EnsureReply, type EnsureRequest } from '../core/web'
import { proofOf } from '../server/http'
import { orcaPath, type Runner } from './cli'
import type { FoundBot } from './discovery'
import type { Cached } from './read-bot'
import { ensureCommand, NEED_FILES, NO_NODE, uploadCommands } from './shell'

const execute = promisify(execFile)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** The cause as part of a sentence: without its own final period. */
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, '')

export interface WebOptions {
  run: Runner
  read: Cached
  log: (line: string) => void
  orcaConfigured: () => string
  port: () => number
  allowPublic: () => boolean
  liveSeconds?: () => number
  activityText?: () => boolean
  /** The built server, read once. */
  bundle?: () => Promise<Buffer>
  /** Overridden in tests. */
  platform?: NodeJS.Platform
  replyTimeoutMs?: number
  appNodes?: string[]
}

export interface BoardAddress {
  /** `http://address:port`, without the key. */
  origin: string
  key: string
  started: boolean
}

const builtServer = () => readFile(new URL('../../server/board-server.cjs', import.meta.url))

/** `~/.orca/bots/<bot>` keeps the board's files in `~/.orca/kanban-for-bot`. Empty when the home is
 *  somewhere else: the server then uses the same folder under its `$HOME`. */
export function dataDirOf(
  home: string,
  path: { basename: typeof basename; dirname: typeof dirname; join: typeof join },
) {
  const bots = path.dirname(home)
  return path.basename(bots) === 'bots' ? path.join(path.dirname(bots), 'kanban-for-bot') : ''
}

/** The bot's home on the computer it lives on, whether or not anything was ever opened in it. */
export async function botHome(read: Cached, found: FoundBot) {
  const ps = await read(['worktree', 'ps', ...found.host.args], 15_000).catch((error: unknown) => {
    throw Error(
      `Could not list workspaces on ${found.host.label}: ${reason(error)}. Check that Orca is running and connected there.`,
    )
  })
  const home = homeRowOf(ps, found.bot.name)
  if (!home)
    throw Error(
      `Orca on ${found.host.label} lists no home folder for ${found.bot.name}. ` +
        'Open the bot once in Orca (click it in the sidebar), then press the button again.',
    )
  return home
}

/** The server itself cannot run the board; `detail` says what would change that. */
const setupError = (label: string, detail: string) => Error(`Could not set up the board on ${label}: ${detail}`)

/** The setup terminal failed, which is usually passing. */
const terminalError = (label: string, detail: string) =>
  setupError(
    label,
    `${detail} Press the button again. If it repeats, check that a terminal opens in this bot’s home folder there.`,
  )

export function webBoard(o: WebOptions) {
  let bundle: Promise<{ code: Buffer; version: string; payload: string }> | null = null
  const load = () =>
    (bundle ??= (o.bundle ?? builtServer)().then((code) => ({
      code,
      version: createHash('sha256').update(code).digest('hex').slice(0, 16),
      payload: gzipSync(code, { level: 9 }).toString('base64'),
    })))
  const flights = new Map<string, Promise<EnsureReply>>()

  /** Types one command into a new terminal on the server and returns what it replied. */
  async function terminal(found: FoundBot, workspaceId: string, command: string): Promise<string> {
    const at = found.host.args
    const label = found.host.label
    const created = obj(
      obj(
        await o.run([
          'terminal',
          'create',
          `--worktree=${workspaceId}`,
          '--title=Kanban for Bot setup',
          `--command=${command}`,
          ...at,
        ]),
      ).terminal,
    )
    const handle = String(created.handle)
    try {
      if (created.hostPlatform === 'win32')
        throw setupError(
          label,
          'the web board needs a macOS or Linux server, and this one runs Windows. ' +
            'Use "Open Kanban for Bot as a tab in Orca" instead.',
        )
      const until = Date.now() + (o.replyTimeoutMs ?? 45_000)
      for (;;) {
        const shown = obj(obj(await o.run(['terminal', 'read', `--terminal=${handle}`, '--limit=500', ...at])).terminal)
        const lines = Array.isArray(shown.tail) ? shown.tail.map(String) : []
        const reply = findReply(lines.join('\n'))
        if (reply !== null) return Buffer.from(reply, 'base64').toString('utf8')
        if (Date.now() > until || shown.status === 'exited') {
          const last = lines.slice(-3).join(' | ').slice(-300)
          throw terminalError(label, `the terminal there gave no answer${last ? ` (last lines: ${last})` : ''}.`)
        }
        await sleep(400)
      }
    } finally {
      await o
        .run(['terminal', 'close', `--terminal=${handle}`, ...at])
        .catch((error: unknown) => o.log(`web: closing the setup terminal failed: ${reason(error)}`))
    }
  }

  async function remote(found: FoundBot, request: Omit<EnsureRequest, 'version'>): Promise<EnsureReply> {
    const home = await botHome(o.read, found)
    const { version, payload } = await load()
    const target = { dir: dataDirOf(home.path, posix), version, appNodes: o.appNodes }
    const body = JSON.stringify({ ...request, ...boardFileAt(request, home.path, posix.join), version })
    let answer = await terminal(found, home.workspaceId, ensureCommand(target, body))
    if (answer === NEED_FILES) {
      o.log(`web: installing the board server on ${found.host.label}`)
      // Windows limits a command line to 32k characters, Linux one argument to 128k.
      const commands = uploadCommands(
        target,
        payload,
        (o.platform ?? process.platform) === 'win32' ? 20_000 : 60_000,
        body,
      )
      for (const command of commands) answer = await terminal(found, home.workspaceId, command)
    }
    if (answer === NO_NODE)
      throw setupError(
        found.host.label,
        'no Node.js 18 or newer was found there. Install Node.js on that server, then press the button again.',
      )
    if (answer === NEED_FILES) throw terminalError(found.host.label, 'the server’s files could not be written.')
    return JSON.parse(answer) as EnsureReply
  }

  async function local(found: FoundBot, request: Omit<EnsureRequest, 'version'>): Promise<EnsureReply> {
    const home = await botHome(o.read, found)
    const { code, version } = await load()
    const dir = dataDirOf(home.path, { basename, dirname, join }) || join(homedir(), '.orca', 'kanban-for-bot')
    const app = join(dir, 'app', version)
    const script = join(app, 'board-server.cjs')
    await mkdir(app, { recursive: true, mode: 0o700 })
    if ((await stat(script).catch(() => null))?.size !== code.length) {
      await writeFile(script + '.tmp', code, { mode: 0o600 })
      await rename(script + '.tmp', script)
    }
    const body = JSON.stringify({ ...request, ...boardFileAt(request, home.path, join), version })
    const { stdout } = await execute(process.execPath, [script, 'ensure', Buffer.from(body).toString('base64')], {
      timeout: 45_000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ORCA_CLI_COMMAND: await orcaPath(o.orcaConfigured()) },
    })
    const reply = findReply(stdout)
    if (reply === null) throw Error('The board server gave no answer on this computer. Press the button again.')
    return JSON.parse(Buffer.from(reply, 'base64').toString('utf8')) as EnsureReply
  }

  /** `request.file.path` is the file's name in the bot's home; the home is filled in here. */
  function boardFileAt(
    request: { file?: EnsureRequest['file'] },
    home: string,
    joined: (a: string, b: string) => string,
  ) {
    return request.file ? { file: { ...request.file, path: joined(home, request.file.path) } } : {}
  }

  /** One `ensure` at a time per computer: pressing twice starts nothing twice. */
  function ensure(found: FoundBot, request: Omit<EnsureRequest, 'version'>): Promise<EnsureReply> {
    const key = JSON.stringify([found.host.key, request.action, request.file?.path ?? '', found.bot.id])
    let flight = flights.get(key)
    if (!flight) {
      flight = (found.host.key === 'local' ? local : remote)(found, request).finally(() => flights.delete(key))
      flights.set(key, flight)
    }
    return flight
  }

  /** The address Orca itself reaches this server at, for a paired server. */
  async function endpointHost(found: FoundBot): Promise<string | null> {
    if (found.host.key === 'local') return null
    try {
      return environmentEndpoint(
        await o.read(['environment', 'list'], 30_000),
        (found.host.args[0] ?? '').replace(/^--environment=/, ''),
      )
    } catch (error) {
      o.log(`web: orca environment list failed: ${reason(error)}`)
      return null
    }
  }

  /** Asks `address` to prove it is the server we just set up, without sending it the key. */
  async function proves(origin: string, key: string, instance: string): Promise<boolean> {
    const nonce = randomBytes(16).toString('hex')
    try {
      const reply = obj(await (await fetch(`${origin}/ping?c=${nonce}`, { signal: AbortSignal.timeout(2500) })).json())
      return reply.proof === proofOf(key, nonce, instance)
    } catch {
      return false
    }
  }

  async function open(found: FoundBot, file?: EnsureRequest['file']): Promise<BoardAddress> {
    const endpoint = await endpointHost(found)
    const pair = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    const loopback = (h: string) => h === 'localhost' || h.startsWith('127.') || h === '::1'
    const reply = await ensure(found, {
      action: 'serve',
      port: o.port(),
      label: found.host.label,
      hosts: endpoint ? [endpoint] : [],
      allowPublic: o.allowPublic(),
      liveSeconds: liveSeconds(o.liveSeconds?.()),
      activityText: o.activityText?.() ?? true,
      publicKey: pair.publicKey.toString('base64'),
      ...(file ? { file } : {}),
    })
    if (!reply.ok) throw Error(`Could not start the board on ${found.host.label}: ${reply.error}`)
    const server = reply.server!
    const key = privateDecrypt(
      { key: pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(server.sealedKey, 'base64'),
    ).toString('utf8')
    const candidates =
      found.host.key === 'local'
        ? ['127.0.0.1']
        : [...new Set([...(endpoint ? [endpoint] : []), ...preferTailscale(server.addresses)])].filter(
            // A loopback address is this computer unless Orca itself reaches the server through it.
            (h) => !loopback(h) || h === endpoint,
          )
    const origins = candidates.map((h) => `http://${h.includes(':') ? `[${h}]` : h}:${server.port}`)
    const answered = await Promise.all(origins.map((origin) => proves(origin, key, server.instance)))
    const origin = origins.find((_, i) => answered[i])
    if (!origin)
      throw Error(
        `The board is running on ${found.host.label} (port ${server.port}), but this computer cannot reach it at ` +
          `${candidates.join(', ') || 'any address'}. Allow incoming TCP connections on port ${server.port} in that ` +
          'server’s firewall, or connect both computers to the same network or Tailscale, then press the button again.' +
          (o.allowPublic()
            ? ''
            : ' Public internet addresses are refused unless you allow them in the plugin settings.'),
      )
    o.log(`web: ${found.host.label} board at ${origin} (${server.started ? 'started' : 'already running'})`)
    return { origin, key, started: server.started }
  }

  /** Writes the board file in the bot's home, wherever the bot lives. */
  async function writeBoardFile(found: FoundBot, file: { path: string; content: string }) {
    const reply = await ensure(found, {
      action: 'file',
      port: o.port(),
      label: found.host.label,
      hosts: [],
      allowPublic: false,
      publicKey: '',
      file,
    })
    if (!reply.ok)
      throw Error(`Could not create ${file.path} for ${found.bot.name} on ${found.host.label}: ${reply.error}`)
  }

  async function stop(found: FoundBot) {
    const reply = await ensure(found, {
      action: 'stop',
      port: o.port(),
      label: found.host.label,
      hosts: [],
      allowPublic: false,
      publicKey: '',
    })
    if (!reply.ok) throw Error(`Could not stop the board on ${found.host.label}: ${reply.error}`)
  }

  return { open, writeBoardFile, stop }
}
export type WebBoard = ReturnType<typeof webBoard>

/** Tailscale first: it works from anywhere and is encrypted. */
function preferTailscale(addresses: string[]) {
  const tail = (a: string) => {
    const [first, second] = a.split('.').map(Number)
    return first === 100 && second! >= 64 && second! < 128
  }
  return [...addresses].sort((a, b) => Number(tail(b)) - Number(tail(a)))
}
