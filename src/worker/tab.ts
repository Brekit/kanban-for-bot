// Runs Orca's browser-tab commands (`tab list`, `tab create`, `goto`, `reload`, `tab switch`,
// `tab close`). These commands carry the board's link, and the link carries the access key, so they
// do not go through the shared runner of cli.ts: that one logs the arguments of a failed command and
// repeats Node's "Command failed: …" line, which holds them too.
//
// Here every value is one `--name=value` element, and a failure is one of a few fixed codes with a
// fixed text. Neither the arguments nor Node's message reach a log line, an error or a reply.
import { execFile } from 'node:child_process'
import { orcaPath } from './cli'

export type TabVerb = ['tab', 'list' | 'create' | 'switch' | 'close'] | ['goto'] | ['reload']
/** `true` is a switch (`--focus`), a string is `--name=value`. */
export type TabFlags = Record<string, string | true>
export type TabRunner = (verb: TabVerb, flags: TabFlags) => Promise<unknown>

/** Why a tab command failed: the code is one of `TEXT`'s, and the text is fixed. */
export class TabCommandError extends Error {
  constructor(readonly code: keyof typeof TEXT) {
    super(TEXT[code])
  }
}

const TEXT = {
  selector_not_found: 'Orca does not list that workspace',
  page_not_found: 'Orca no longer has that browser tab',
  orca_unavailable: 'Orca could not be reached to open a browser tab',
  timeout: 'Orca did not answer the browser tab command in time',
  in_bot_session: 'The board runs inside a bot session; open it from the Orca app as yourself',
  browser_use_disabled: 'Agent Browser Use is turned off in Orca (Settings > Browser > Agent Browser Use)',
  no_tab_command: 'This Orca has no browser tab command; update Orca',
  tab_failed: 'Orca refused the browser tab command',
} as const

/** Codes Orca itself answers with that this file passes on; any other becomes `tab_failed`. */
const known: Record<string, keyof typeof TEXT> = {
  selector_not_found: 'selector_not_found',
  // What Orca 1.4 sends for a tab that is gone; the other two names are older guesses, kept as aliases.
  browser_tab_not_found: 'page_not_found',
  browser_page_not_found: 'page_not_found',
  page_not_found: 'page_not_found',
  browser_use_disabled: 'browser_use_disabled',
  runtime_unavailable: 'orca_unavailable',
  no_tab_command: 'no_tab_command',
}

const sessionKeys = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']
// As long as Orca's own CLI waits for `tab create`.
export const TIMEOUT_MS = 60_000

/**
 * The JSON envelope in what `orca --json` printed. Orca prints it indented over several lines, and
 * a command may add a human line before or after it. The whole text first; then the first line that
 * starts with `{` (one-line output); then everything from that line to the last line ending in `}`.
 */
export function envelope(stdout: unknown): unknown {
  const text = String(stdout).trim()
  const attempt = (part: string): unknown => {
    try {
      return JSON.parse(part)
    } catch {
      return undefined
    }
  }
  const whole = attempt(text)
  if (whole !== undefined) return whole
  const lines = text.split('\n')
  const first = lines.findIndex((l) => l.trim().startsWith('{'))
  if (first < 0) return null
  const one = attempt(lines[first]!)
  if (one !== undefined) return one
  const last = lines.reduce((at, l, i) => (l.trim().endsWith('}') ? i : at), -1)
  return (last > first ? attempt(lines.slice(first, last + 1).join('\n')) : undefined) ?? null
}

/** The code in the `{ error: { code } }` envelope Orca prints on stdout, if there is one. An Orca
 *  without the `tab` command answers `invalid_argument` "Unknown command"; that is told apart by
 *  its message, which is only read here and never passed on. */
function codeOf(stdout: unknown): string | null {
  const json = envelope(stdout)
  const error = json && typeof json === 'object' && 'error' in json ? json.error : null
  if (!error || typeof error !== 'object' || !('code' in error) || typeof error.code !== 'string') return null
  const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
  return error.code === 'invalid_argument' && /unknown command/i.test(message) ? 'no_tab_command' : error.code
}

export const argsOf = (verb: TabVerb, flags: TabFlags) => [
  ...verb,
  ...Object.entries(flags).map(([name, value]) => (value === true ? `--${name}` : `--${name}=${value}`)),
  '--json',
]

/** A runner for tab commands bound to the configured `orca`. `log` gets the verb and the code only. */
export function tabRunner(configured: () => string, log: (line: string) => void = () => undefined): TabRunner {
  return async (verb, flags) => {
    const name = verb.join(' ')
    const fail = (code: keyof typeof TEXT): never => {
      log(`tab: ${name} failed (${code})`)
      throw new TabCommandError(code)
    }
    if (sessionKeys.some((key) => key in process.env)) return fail('in_bot_session')
    let path: string
    try {
      path = await orcaPath(configured())
    } catch {
      return fail('orca_unavailable')
    }
    return new Promise((resolve, reject) => {
      execFile(path, argsOf(verb, flags), { timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
        const failed = (code: keyof typeof TEXT) => {
          log(`tab: ${name} failed (${code})`)
          reject(new TabCommandError(code))
        }
        if (error) {
          if ('killed' in error && error.killed) return failed('timeout')
          if ('code' in error && error.code === 'ENOENT') return failed('orca_unavailable')
          return failed(known[codeOf(stdout) ?? ''] ?? 'tab_failed')
        }
        const json = envelope(stdout)
        if (json && typeof json === 'object' && 'ok' in json && json.ok === true)
          return resolve('result' in json ? json.result : null)
        return failed(known[codeOf(stdout) ?? ''] ?? 'tab_failed')
      })
    })
  }
}
