// Opens a bot's board as a tab in the bot's own workspace (its home folder), beside its chats.
// The web board (web.ts) is the other way to see it.
//
// The workspace id comes from `orca worktree ps` on the bot's host, not from `workspace.list`:
// on a desktop paired to an Orca server, `workspace.list` is this machine's own catalog and has
// no row for the server's workspaces, while the window (which runs `workspace.open` and
// `editor.open`) lists them under the same `folder:` id the server reports.
import { access, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { BOARD_FILE, serializeBoardFile } from '../core/boardfile'
import { homeRowOf, workspaceOwner } from '../core/agents'
import type { Discovery, FoundBot, Host } from './discovery'
import type { Cached } from './read-bot'

type Log = (line: string) => void

async function exists(path: string) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** A failed step, named the way the log names it, with what the owner can do about it. */
export class OpenError extends Error {
  constructor(
    readonly step: string,
    message: string,
  ) {
    super(message)
  }
}

type WriteRemote = (found: FoundBot, file: { path: string; content: string }) => Promise<void>

/** Creates `Tasks.botboard` in the bot's home if it is missing (on a paired server through
 *  `writeRemote`) and opens it as a tab in that workspace. */
export async function openBoard(
  orca: OrcaWorkerApi,
  read: Cached,
  found: FoundBot,
  log: Log = () => undefined,
  writeRemote?: WriteRemote,
  /** The view the tab opens on (kept in the plugin's own storage, which the tab's page reads). */
  view?: 'agents' | 'board',
): Promise<string> {
  const where = `${found.bot.name} on ${found.host.label}`
  log(`open: ${where} [${found.host.args.join(' ') || 'local'}]`)
  const ps = await read(['worktree', 'ps', ...found.host.args], 15_000).catch((error: unknown) => {
    throw new OpenError('worktree ps', `Could not list workspaces on ${found.host.label}: ${reason(error)}`)
  })
  const home = homeRowOf(ps, found.bot.name)
  if (!home)
    throw new OpenError(
      'home',
      `Orca on ${found.host.label} lists no home workspace for ${found.bot.name}. Open the bot once in Orca there.`,
    )
  log(`open: home ${home.path} is workspace ${home.workspaceId}`)
  const content = serializeBoardFile({ bot: found.bot.name, botId: found.bot.id, host: found.host.label })
  if (found.host.key === 'local') {
    const file = join(home.path, BOARD_FILE)
    // Written only when the owner asks for the board, and never over an existing file.
    if (!(await exists(file))) {
      await writeFile(file, content, { flag: 'wx' })
      log(`open: created ${file}`)
    }
  } else if (writeRemote) {
    // `editor.open` reports success for a file that is not there, so it has to exist first.
    await writeRemote(found, { path: BOARD_FILE, content })
    log(`open: ${BOARD_FILE} is in ${home.path} on ${found.host.label}`)
  }
  if (view) await Promise.resolve(orca.storage.set('view-mode', view)).catch((error: unknown) => log(`open: could not set the view (${reason(error)})`))
  try {
    await orca.host.call('workspace.open', { workspaceId: home.workspaceId })
    log('open: workspace.open ok')
  } catch (error) {
    log(`open: workspace.open failed: ${reason(error)}`)
    throw new OpenError(
      'workspace.open',
      `Orca could not switch to ${found.bot.name}'s workspace (${reason(error)}). Is ${found.host.label} connected?`,
    )
  }
  try {
    await orca.host.call('editor.open', { workspaceId: home.workspaceId, path: BOARD_FILE })
    log('open: editor.open ok')
  } catch (error) {
    log(`open: editor.open failed: ${reason(error)}`)
    throw new OpenError(
      'editor.open',
      `Orca could not open ${BOARD_FILE} in ${found.bot.name}'s home on ${found.host.label}: ${reason(error)}. ` +
        'Use the Kanban button in the status bar instead: it opens the board in your browser.',
    )
  }
  return `Opened ${found.bot.name}'s board.`
}

/** A missing server folder must not fall through to a local bot with the same name.
 *  Distinguish an ordinary workspace from a workspace we could not locate at all. */
export async function focusedBot(
  orca: OrcaWorkerApi,
  read: Cached,
  discovery: Discovery,
  bots: FoundBot[],
  log: Log,
): Promise<{ found: FoundBot | null; hostKey?: string }> {
  const unavailable = () => Error(
    'The focused workspace is unavailable or ambiguous. Retry after reconnecting, or select the bot’s workspace explicitly.',
  )
  const context = await orca.host.call('workspace.readContext', {}).catch(() => { throw unavailable() })
  const workspaceId = context?.workspaceId
  if (!workspaceId) return { found: null }
  const hosts = new Map<string, Host>()
  for (const b of bots) hosts.set(b.host.key, b.host)
  const locate = async (host: Host) => {
    try {
      const owner = workspaceOwner(await read(['worktree', 'ps', ...host.args], 0), workspaceId)
      return owner && { host, bot: owner.bot }
    } catch (error) {
      log(`focus: worktree ps on ${host.label} failed: ${reason(error)}`)
      return null
    }
  }
  let matches = (await Promise.all([...hosts.values()].map(locate))).filter((row) => row !== null)
  // The workspace in front can be on a computer that has no bots of its own.
  if (!matches.length) {
    const rest = (await discovery.hosts()).filter((h) => !hosts.has(h.key))
    matches = (await Promise.all(rest.map(locate))).filter((row) => row !== null)
  }
  const match = matches[0]
  if (!match || matches.length !== 1) throw unavailable()
  if (!match.bot) return { found: null, hostKey: match.host.key }
  const owners = bots.filter((b) => b.host.key === match.host.key && b.bot.name === match.bot)
  if (owners.length !== 1) throw unavailable()
  return { found: owners[0]! }
}
