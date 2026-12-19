// Runs the `orca` CLI read-only and unwraps its `{ ok, result }` envelope.
// Adapted from guilatrova/bot-kanban-board (MIT), src/worker/cli.ts.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { isExecutable, isPath, orcaCandidates, orcaNames, searchDirs } from './find-orca'

const execute = promisify(execFile)
const timeoutMs = 45_000
// A worker started from a bot's own session would act as that bot; the board must read as the owner.
const sessionKeys = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']

export class CliError extends Error {
  constructor(
    message: string,
    readonly command: string,
    readonly code: string | null = null,
  ) {
    super(message)
  }
}

let resolved: { configured: string; path: string } | null = null
/** The plugin's own `orca`: the setting when it is a path, else its name (or `orca`) searched for. */
export async function orcaPath(configured: string): Promise<string> {
  if (resolved && resolved.configured === configured && (await isExecutable(resolved.path))) return resolved.path
  const dirs = searchDirs(process.env)
  const candidates = isPath(configured) ? [configured] : dirs.map((dir) => join(dir, configured || 'orca'))
  for (const path of candidates) {
    if (!(await isExecutable(path))) continue
    resolved = { configured, path }
    return path
  }
  throw new CliError(
    `Cannot find the orca command line tool (looked in ${isPath(configured) ? configured : dirs.join(', ')}). ` +
      'Set its full path in the plugin settings (Orca executable path), ' +
      'for example /Applications/Orca.app/Contents/Resources/bin/orca',
    'orca',
  )
}

export const UNAVAILABLE = 'orca_unavailable'

/** The first `orca` on this computer that really answers from `env`, or why none does. `wanted` is
 *  what the terminal or the last run named; it may be empty, a bare name, or a path now gone. */
export async function workingOrca(wanted: string, env: NodeJS.ProcessEnv, last = '', budgetMs = 20_000) {
  const dirs = searchDirs(env)
  const until = Date.now() + budgetMs
  const failed: string[] = []
  for (const path of await orcaCandidates(wanted, dirs, last)) {
    const left = until - Date.now()
    if (left <= 0) break
    try {
      await invoke(path, ['bot', 'list'], { env, timeout: Math.min(10_000, left) })
      return path
    } catch (error) {
      failed.push(`${path}: ${(error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, '')}`)
    }
  }
  const detail = failed.length
    ? failed.join('; ')
    : `looked for ${orcaNames(wanted).join(' and ')} in ${dirs.join(', ')}`
  throw new CliError(
    'The orca command line tool does not work on the bot’s computer. In Orca there, open a terminal, ' +
      `check that "orca bot list" runs, then press the Kanban button again (${detail})`,
    'orca',
    UNAVAILABLE,
  )
}

/** What the board server runs: the path `ensure` wrote, looked for again once it is gone. */
export function serverOrca(env: NodeJS.ProcessEnv = process.env) {
  let known: { configured: string; path: string } | null = null
  return async (configured: string): Promise<string> => {
    if (known && known.configured === configured && (await isExecutable(known.path))) return known.path
    const path = await workingOrca(configured, env)
    known = { configured, path }
    return path
  }
}

export const label = (args: string[]) => ['orca', ...args.filter((a) => !a.startsWith('-')).slice(0, 3)].join(' ')

export type Runner = (args: string[]) => Promise<unknown>

/** A runner bound to the configured executable; every call adds `--json`. */
export function runner(
  configured: () => string,
  log: (line: string) => void = () => undefined,
  resolve: (configured: string) => Promise<string> = orcaPath,
): Runner {
  let reported = ''
  return async (args) => {
    const command = label(args)
    if (sessionKeys.some((key) => key in process.env))
      throw new CliError('The board runs inside a bot session. Open it from the Orca app as yourself.', command)
    let path: string
    try {
      path = await resolve(configured())
    } catch (error) {
      log(`cli: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
    if (path !== reported) {
      reported = path
      log(`cli: using ${path}`)
    }
    try {
      return await invoke(path, args, { timeout: timeoutMs })
    } catch (error) {
      // The command's label (its first words) and Orca's own message; never the arguments.
      log(`cli: ${command} failed: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  }
}

async function invoke(path: string, args: string[], options: { timeout: number; env?: NodeJS.ProcessEnv }) {
  const command = label(args)
  let stdout: string
  try {
    ;({ stdout } = await execute(path, [...args, '--json'], { ...options, maxBuffer: 64 * 1024 * 1024 }))
  } catch (error) {
    const out = error && typeof error === 'object' && 'stdout' in error ? String(error.stdout) : ''
    const envelope = parse(out)
    // Node's own message repeats the whole command line, so it is never used.
    const code = error && typeof error === 'object' && 'code' in error ? error.code : null
    const killed = !!error && typeof error === 'object' && 'killed' in error && error.killed === true
    const message =
      envelopeError(envelope)?.message ??
      (killed ? 'Timed out' : code === 'ENOENT' || code === 'EACCES' ? 'Could not start' : 'Command failed')
    throw new CliError(message, command, envelopeError(envelope)?.code ?? null)
  }
  const json = parse(stdout)
  if (json && typeof json === 'object' && 'ok' in json && json.ok === true && 'result' in json) return json.result
  throw new CliError(envelopeError(json)?.message ?? 'Invalid Orca response', command, envelopeError(json)?.code)
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Some commands print a JSON line, then a human summary line.
    const first = text.split('\n').find((line) => line.trim().startsWith('{'))
    try {
      return first ? JSON.parse(first) : null
    } catch {
      return null
    }
  }
}
function envelopeError(json: unknown): { message: string; code: string | null } | null {
  if (!json || typeof json !== 'object' || !('error' in json)) return null
  const e = json.error
  if (!e || typeof e !== 'object') return null
  return {
    message: 'message' in e && typeof e.message === 'string' ? e.message : 'Orca error',
    code: 'code' in e && typeof e.code === 'string' ? e.code : null,
  }
}
