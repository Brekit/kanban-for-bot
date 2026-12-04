// Runs the `orca` CLI read-only and unwraps its `{ ok, result }` envelope.
// Adapted from guilatrova/bot-kanban-board (MIT), src/worker/cli.ts.
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'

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
export async function orcaPath(configured: string): Promise<string> {
  if (resolved && resolved.configured === configured) return resolved.path
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  const dirs = [
    ...(process.env.PATH || '').split(delimiter).filter(Boolean),
    '/Applications/Orca.app/Contents/Resources/bin',
    join(homedir(), 'Applications/Orca.app/Contents/Resources/bin'),
    join(config, 'orca/cli/bin'),
    join(config, 'orca/linux-orca-cli-shim'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
  const candidates = configured ? [configured] : dirs.map((dir) => join(dir, 'orca'))
  for (const path of candidates) {
    try {
      await access(path, constants.X_OK)
      resolved = { configured, path }
      return path
    } catch {
      continue
    }
  }
  throw new CliError(
    `Cannot find the orca command line tool (looked in ${configured || [...new Set(dirs)].join(', ')}). ` +
      'Set its full path in the plugin settings (Orca path), for example /Applications/Orca.app/Contents/Resources/bin/orca.',
    'orca',
  )
}

export const label = (args: string[]) => ['orca', ...args.filter((a) => !a.startsWith('-')).slice(0, 3)].join(' ')

export type Runner = (args: string[]) => Promise<unknown>

/** A runner bound to the configured executable; every call adds `--json`. */
export function runner(configured: () => string, log: (line: string) => void = () => undefined): Runner {
  let reported = ''
  return async (args) => {
    const command = label(args)
    if (sessionKeys.some((key) => key in process.env))
      throw new CliError('The board runs inside a bot session. Open it from the Orca app as yourself.', command)
    let path: string
    try {
      path = await orcaPath(configured())
    } catch (error) {
      log(`cli: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
    if (path !== reported) {
      reported = path
      log(`cli: using ${path}`)
    }
    let stdout: string
    try {
      ;({ stdout } = await execute(path, [...args, '--json'], { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }))
    } catch (error) {
      const out = error && typeof error === 'object' && 'stdout' in error ? String(error.stdout) : ''
      const envelope = parse(out)
      const message =
        envelopeError(envelope)?.message ??
        (error instanceof Error ? error.message.split('\n').slice(-2).join(' ').trim() : 'Command failed')
      log(`cli: orca ${args.join(' ')} failed: ${message}`)
      throw new CliError(message, command, envelopeError(envelope)?.code ?? null)
    }
    const json = parse(stdout)
    if (json && typeof json === 'object' && 'ok' in json && json.ok === true && 'result' in json) return json.result
    throw new CliError(envelopeError(json)?.message ?? 'Invalid Orca response', command, envelopeError(json)?.code)
  }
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
