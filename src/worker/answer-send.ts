// Hands an answer to a bot: `orca orchestration send`, as a hand-off, from the plugin's own sender
// terminal. Orca refuses mail to another computer from a plain process, so the message goes out "from"
// a terminal Orca knows. That terminal is a plain shell the plugin makes and never types into.
//
// Everything here is built so that the owner's words, the link and the arguments stay out of every
// log line and every reply: a failure is one of a few fixed codes, and Node's own message is dropped.
// Each value is one `--name=value` element (Orca reads a lone value that begins with `--` as a flag),
// the message goes in on stdin, and no shell is involved.
import { execFile } from 'node:child_process'
import { orcaPath } from './cli'
import { selectorOf } from './browser-tab'
import { envelope } from './tab'

export const SENDER_TITLE = 'Kanban for Bot: answers go out from here (nothing is typed here)'
const TIMEOUT_MS = 45_000
/** Looking at terminals is quick when Orca is there; the send alone gets the long wait. */
export const LOOK_MS = 10_000
const sessionKeys = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']
const dropped =
  /^ORCA_(AGENT|BOT|TERMINAL|PANE|TAB|WORKTREE|WORKSPACE|PROJECT|STRUCTURED|ENVIRONMENT|PAIRING|REMOTE|CLI_COMMAND)/

/** The environment of a plain program: nothing that would make `orca` think a bot or a terminal asks. */
export const plainEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !dropped.test(name)))

/** Codes Orca answers with when it cannot say whether the message went. */
const UNKNOWN = new Set(['runtime_timeout', 'runtime_unavailable', 'operation_unknown'])

export type Reply =
  | { kind: 'ok'; json: Record<string, unknown> }
  | { kind: 'refused'; code: string }
  | { kind: 'unknown'; orcaRequestId: string | null }

const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** One run of `orca`. It resolves, never rejects: the outcome is a `Reply`. */
export type Exec = (args: string[], stdin?: string, allowed?: () => boolean) => Promise<Reply>

export function execOrca(configured: () => string, log: (line: string) => void): Exec {
  return async (args, stdin, allowed) => {
    const verb = args.filter((a) => !a.startsWith('-')).slice(0, 2).join(' ')
    const fail = (kind: string): Reply => {
      log(`answer: orca ${verb} failed (${kind})`)
      return { kind: 'refused', code: kind }
    }
    if (sessionKeys.some((key) => key in process.env)) return fail('in_bot_session')
    let path: string
    try {
      path = await orcaPath(configured())
    } catch {
      return fail('orca_missing')
    }
    if (allowed && !allowed()) return fail('read_only_session')
    return new Promise<Reply>((resolve) => {
      const child = execFile(
        path,
        [...args, '--json'],
        { timeout: args[0] === 'terminal' ? LOOK_MS : TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, env: plainEnv() },
        (error, stdout) => {
          let json: Record<string, unknown> | null = null
          try {
            json = object(envelope(stdout))
          } catch {
            json = null
          }
          const failure = object(json?.error)
          const code = typeof failure?.code === 'string' ? failure.code : null
          const requestId = [json, object(failure?.data), failure].reduce<string | null>((found, v) => {
            const id = v?.orchestrationRequestId
            return found ?? (typeof id === 'string' ? id : null)
          }, null)
          if (!error && json?.ok === true) return resolve({ kind: 'ok', json })
          const killed = !!error && 'killed' in error && error.killed === true
          if (killed || !json || (code && UNKNOWN.has(code))) {
            log(`answer: orca ${verb} gave no clear answer (${killed ? 'timeout' : (code ?? 'unreadable')})`)
            return resolve({ kind: 'unknown', orcaRequestId: requestId })
          }
          log(`answer: orca ${verb} refused (${code ?? 'error'})`)
          resolve({ kind: 'refused', code: code ?? 'error' })
        },
      )
      child.stdin?.on('error', () => undefined)
      child.stdin?.end(stdin ?? '')
    })
  }
}

export interface SenderHost {
  /** The focused workspace's id, or null. */
  focused(): Promise<string | null>
  /** Workspaces of this computer, the first being the one to use when none is focused. */
  local(): Promise<string[]>
}
export class SenderError extends Error {
  constructor(readonly code: 'no_workspace' | 'not_sent') {
    super(code)
  }
}

/** The terminal the answers go out from: made when the first answer is sent (never before), found
 *  again by its title after a restart of the plugin or Orca, made again if the owner closed it. */
export function sender(exec: Exec, host: SenderHost, log: (line: string) => void) {
  let handle: string | null = null
  let where = ''
  let making: Promise<string> | null = null

  const rows = (reply: Reply, key: string): Record<string, unknown>[] => {
    if (reply.kind !== 'ok') return []
    const list = object(reply.json.result)?.[key]
    return Array.isArray(list) ? list.map(object).filter((x): x is Record<string, unknown> => !!x) : []
  }
  const live = async (selector: string, want: string | null) => {
    const reply = await exec(['terminal', 'list', `--worktree=${selector}`])
    const found = rows(reply, 'terminals').filter(
      (t) => t.verdict === 'live' && typeof t.handle === 'string' && (want ? t.handle === want : t.title === SENDER_TITLE),
    )
    // A read that gave no clear answer (Orca stopped, slow) says nothing about the terminal.
    if (reply.kind === 'unknown') return 'unclear' as const
    return reply.kind === 'ok' ? ((found[0]?.handle as string | undefined) ?? null) : null
  }

  async function make(): Promise<string> {
    // Orca that does not answer is not the same as no workspace being open.
    let silent = 0
    const ids = [
      await host.focused().catch(() => (silent++, null)),
      ...(await host.local().catch(() => (silent++, []))),
    ]
    const tried = new Set<string>()
    for (const id of ids) {
      if (!id || tried.has(id)) continue
      tried.add(id)
      const selector = selectorOf(id)
      where = selector
      const found = await live(selector, null)
      if (found === 'unclear') throw new SenderError('not_sent')
      if (found) return found
      const reply = await exec(['terminal', 'create', `--worktree=${selector}`, `--title=${SENDER_TITLE}`])
      const terminal = object(object(reply.kind === 'ok' ? reply.json.result : null)?.terminal)
      if (typeof terminal?.handle === 'string') {
        log('answer: made the sender terminal')
        return terminal.handle
      }
    }
    log(`answer: no sender terminal could be made (${tried.size} workspaces tried)`)
    throw new SenderError(tried.size || silent === 2 ? 'not_sent' : 'no_workspace')
  }

  return {
    /** The handle of a live sender terminal. */
    async ensure(): Promise<string> {
      if (handle) {
        // Still there? (The owner may have closed it.) A read that cannot tell is taken as "there".
        const there = await live(where, handle)
        if (there === handle || there === 'unclear') return handle
        log('answer: the sender terminal is gone')
        handle = null
      }
      making ??= make()
        .then((h) => (handle = h))
        .finally(() => (making = null))
      return making
    },
    forget() {
      handle = null
    },
  }
}
export type Sender = ReturnType<typeof sender>

export interface Delivery {
  /** The bot's id (`bot:<id>`), as the plugin read it. */
  botId: string
  item: number
  subject: string
  body: string
  /** The paired server's selector, from discovery; null for this computer's own bots. */
  server: string | null
  /** A repeat of an earlier send: Orca's own id of that request. */
  retry?: string
}
export type Delivered =
  | { kind: 'sent'; orcaRequestId: string | null }
  | { kind: 'refused'; code: string }
  | { kind: 'unknown'; orcaRequestId: string | null }

/** The send itself. Check 20. */
export function deliver(exec: Exec, from: Sender) {
  return async (d: Delivery, allowed?: () => boolean): Promise<Delivered> => {
    let handle: string
    try {
      handle = await from.ensure()
    } catch (error) {
      return { kind: 'refused', code: error instanceof SenderError ? error.code : 'not_sent' }
    }
    const args = [
      'orchestration',
      'send',
      `--from=${handle}`,
      ...(d.server ? [`--on=${d.server}`] : []),
      `--to=bot:${d.botId}`,
      `--item=${d.item}`,
      '--type=handoff',
      `--subject=${d.subject}`,
      '--body-file=-',
      ...(d.retry ? [`--retry-request=${d.retry}`] : []),
      '--full',
    ]
    if (allowed && !allowed()) return { kind: 'refused', code: 'read_only_session' }
    const reply = await (allowed ? exec(args, d.body, allowed) : exec(args, d.body))
    if (reply.kind === 'ok') {
      const mutation = object(object(reply.json.result)?.mutation)
      const id = mutation?.requestId ?? object(reply.json.result)?.requestId
      return { kind: 'sent', orcaRequestId: typeof id === 'string' ? id : null }
    }
    return reply.kind === 'unknown' ? reply : { kind: 'refused', code: reply.code }
  }
}
export type Deliver = ReturnType<typeof deliver>
