// Runs on the computer the bot lives on, each time the button is pressed: writes what is missing,
// and leaves exactly one board server of the current version running. Safe to run again and again.
import { execFileSync, spawn } from 'node:child_process'
import { constants, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { request } from 'node:http'
import type { EnsureReply, EnsureRequest } from '../core/web'
import { workingOrca } from '../worker/cli'
import { machineAddresses, proofOf } from './http'
import { newId, paths, readJson, readKey, writeJson, type ServerConfig, type ServerState } from './serve'

const START_TIMEOUT = 15_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Whether the server `state` describes answers on this machine and holds our key. */
function alive(dir: string, state: ServerState): Promise<boolean> {
  const key = readKey(dir)
  if (!key) return Promise.resolve(false)
  const nonce = randomBytes(16).toString('hex')
  return new Promise((resolve) => {
    const asked = request(
      { host: '127.0.0.1', port: state.port, path: `/ping?c=${nonce}`, timeout: 3000 },
      (response) => {
        let body = ''
        response.on('data', (part) => (body += String(part)))
        response.on('end', () => {
          try {
            const reply = JSON.parse(body) as { proof?: string }
            resolve(reply.proof === proofOf(key, nonce, state.instance))
          } catch {
            resolve(false)
          }
        })
      },
    )
    asked.on('timeout', () => asked.destroy())
    asked.on('error', () => resolve(false))
    asked.end()
  })
}

/** Whether `pid` is a board server of this bundle: its command line runs this script with `serve`.
 *  Asked of the system (`ps`), so a number another program has taken since does not count. A system
 *  without `ps` (Windows) says no, and only a server that answers its ping is then ended. */
function isOurServer(pid: number, script: string): boolean {
  try {
    const line = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000 })
    return line.includes(script) && /\sserve\s/.test(line)
  } catch {
    return false
  }
}

const endProcess = (pid: number) => {
  try {
    process.kill(pid)
  } catch {
    // Already gone.
  }
}

async function locked<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const lock = paths(dir).lock
  const until = Date.now() + START_TIMEOUT + 5000
  for (;;) {
    try {
      mkdirSync(lock)
      break
    } catch (error) {
      if (Date.now() > until) throw Error(`Another start is stuck. Delete ${lock} and try again.`, { cause: error })
      try {
        if (Date.now() - statSync(lock).mtimeMs > START_TIMEOUT * 2) rmSync(lock, { recursive: true, force: true })
      } catch {
        // Released meanwhile.
      }
      await sleep(200)
    }
  }
  try {
    return await body()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

/** The environment of a plain program on this computer: nothing that would make `orca` think a
 *  bot, an agent or one particular terminal is asking. */
export function serverEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const drop =
    /^ORCA_(AGENT|BOT|TERMINAL|PANE|TAB|WORKTREE|WORKSPACE|PROJECT|STRUCTURED|ENVIRONMENT|PAIRING|REMOTE|CLI_COMMAND)/
  return Object.fromEntries(Object.entries(env).filter(([name]) => !drop.test(name)))
}

function createFile(file: { path: string; content: string }) {
  try {
    writeFileSync(file.path, file.content, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
      throw Error(`Could not create ${file.path}: ${(error as Error).message}`, { cause: error })
  }
}

function seal(publicKey: string, secret: string) {
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
  const sealed = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, secret)
  return sealed.toString('base64')
}

export interface EnsureContext {
  dir: string
  /** This bundle, run again with `serve`. */
  script: string
  env: NodeJS.ProcessEnv
  execPath: string
  /** How long a started server may take to answer; a test shortens it. */
  startTimeoutMs?: number
}

export async function ensure(req: EnsureRequest, ctx: EnsureContext): Promise<EnsureReply> {
  if (req.file) createFile(req.file)
  if (req.action === 'file') return { ok: true }
  const { dir } = ctx
  const file = paths(dir)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  return locked(dir, async () => {
    const state = readJson<ServerState>(file.state)
    // A new key is written before asking the server: it reads the key file on every request, so a
    // server that was running when the key was deleted answers to the new key and is kept.
    if (req.action === 'serve') {
      if (!readKey(dir)) writeFileSync(file.key, randomBytes(32).toString('base64url') + '\n', { mode: 0o600 })
      chmodSync(file.key, 0o600)
    }
    const running = state !== null && (await alive(dir, state))
    // A server of this bundle that does not answer (no key file, a program in the way) is still
    // ours to end: it holds the port and, with a key, answers the whole network.
    const leftover = state !== null && !running && isOurServer(state.pid, ctx.script)
    if (req.action === 'stop') {
      if (running || leftover) endProcess(state.pid)
      rmSync(file.state, { force: true })
      return { ok: true }
    }
    const before = readJson<ServerConfig>(file.config)
    const env = { ...serverEnv(ctx.env), ELECTRON_RUN_AS_NODE: '1' }
    // Asked for real, from the environment the server will have: a board that cannot read is not opened.
    let orca: string
    try {
      orca = await workingOrca(ctx.env.ORCA_CLI_COMMAND ?? '', env, before?.orca)
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
    writeJson(file.config, {
      orca,
      // The port that worked last time keeps old bookmarks working.
      port: state?.port ?? req.port,
      label: req.label,
      // Replaced at each start: a name the owner no longer uses must not stay allowed.
      hosts: [...new Set(req.hosts)].slice(0, 10),
      allowPublic: req.allowPublic,
      liveSeconds: req.liveSeconds,
      activityText: req.activityText,
    } satisfies ServerConfig)

    let current = state
    let started = false
    if (!running || state.version !== req.version) {
      if (running || leftover) {
        endProcess(state.pid)
        await sleep(300)
      }
      const instance = newId()
      const log = openSync(file.log, 'w', 0o600)
      const child = spawn(ctx.execPath, [ctx.script, 'serve', dir, req.version, instance], {
        detached: true,
        stdio: ['ignore', log, log],
        env,
        cwd: dir,
      })
      child.unref()
      closeSync(log)
      const until = Date.now() + (ctx.startTimeoutMs ?? START_TIMEOUT)
      current = null
      while (Date.now() < until && child.exitCode === null) {
        const next = readJson<ServerState>(file.state)
        if (next?.instance === instance && (await alive(dir, next))) {
          current = next
          break
        }
        await sleep(150)
      }
      if (!current) {
        // Not confirmed, so not kept: a server we cannot reach would still listen for the network.
        if (child.pid) endProcess(child.pid)
        if (readJson<ServerState>(file.state)?.instance === instance) rmSync(file.state, { force: true })
        const tail = readFileSync(file.log, 'utf8').trim().split('\n').slice(-3).join(' | ').slice(-600)
        return { ok: false, error: `The board server did not start. ${tail || 'It wrote nothing to ' + file.log}` }
      }
      started = true
    }
    return {
      ok: true,
      server: {
        port: current!.port,
        instance: current!.instance,
        sealedKey: seal(req.publicKey, readKey(dir)!),
        addresses: machineAddresses(),
        started,
      },
    }
  })
}
