// Hands the Kanban page to "Kanban Float", the always-on-top macOS window, by the contract in that
// app's README: a ticket file with a random name in ~/.orca/kanban-for-bot/float/ (folder 0700,
// file 0600) and `open -a <app> kanbanfloat://open?v=1&f=<name>`. The link carries a file name,
// never the ticket, the address or any other secret, and no text shown to the owner repeats them.
// The plugin never downloads or installs the app.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, lstat, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { DoorLink } from './web-commands'

export const FLOAT_BUNDLE_ID = 'io.github.brekit.kanban-float'
const APP_NAME = 'Kanban Float.app'
const TICKET_LIFE_MS = 60_000
const FILE = /^[0-9a-f]{32}\.json(\.tmp)?$/
/** How long the plugin waits for the window to trade its ticket before saying it did not start. */
const TRADE_MS = 10_000
/** The Info.plist key (an integer) with which version of this contract the app speaks; this plugin speaks only this one. */
export const CONTRACT_KEY = 'KanbanFloatContract'
export const CONTRACT = 2
/** The account's home folder. The app ignores $HOME, so the plugin does too. */
const accountHome = () => userInfo().homedir

export interface FloatOptions {
  hostKey?: string
  allowed?: () => boolean
  platform?: string
  /** The user's home; a test brings a temporary one. */
  home?: string
  /** The `floatAppPath` setting. */
  configured: string
  door: () => DoorLink | null
  /** The bot the page opens on, when it matters. */
  bot?: string
  /** Reads one top-level key of an Info.plist (any plist format) as text; null when it cannot. */
  plistValue?: (plist: string, key: string) => Promise<string | null>
  /** Tells the owner something without a link in it (an Orca notification). */
  notify?: (text: string) => void
  /** Runs `open`. */
  open?: (args: string[]) => Promise<void>
  now?: () => number
  log: (line: string) => void
}

/** A refusal whose text is for the owner: what to do, never a link or a ticket. */
export class FloatError extends Error {}

const run = promisify(execFile)
const plutil = async (plist: string, key: string) =>
  run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist], { timeout: 5_000 }).then(
    (r) => r.stdout.trim(),
    () => null,
  )
const systemOpen = async (args: string[]) => void (await run('/usr/bin/open', args, { timeout: 10_000 }))

export const INSTALL_HELP =
  'Kanban Float is an optional window for Apple silicon Macs with macOS 13 or later. ' +
  'Download https://github.com/Brekit/kanban-for-bot/releases/download/v0.4.0/KanbanFloat-86d1436-source.zip ' +
  'and unzip it. With Swift 6 installed, run `cd KanbanFloat-86d1436 && ./build.sh` from the parent folder. ' +
  'Set Kanban Float app path to the full path of build/Kanban Float.app. You can also use Kanban in Orca without Float.'

/** The same, in one sentence, for a page that has a button for the window. */
export const NOT_INSTALLED =
  'Kanban Float is not installed on this Mac: the Kanban for Bot page on GitHub says how to build it.'

/** The app, where the setting, /Applications or ~/Applications has one with the right bundle id. */
export async function findApp(o: Pick<FloatOptions, 'configured' | 'home' | 'plistValue'>): Promise<string | null> {
  const home = o.home ?? accountHome()
  const read = o.plistValue ?? plutil
  const places = [o.configured.trim(), `/Applications/${APP_NAME}`, join(home, 'Applications', APP_NAME)].filter(
    Boolean,
  )
  for (const place of places) {
    const plist = join(place, 'Contents', 'Info.plist')
    const there = await stat(plist).then(
      (s) => s.isFile(),
      () => false,
    )
    if (there && (await read(plist, 'CFBundleIdentifier')) === FLOAT_BUNDLE_ID) return place
  }
  return null
}

/** Makes sure the ticket folder is a real folder of this user that only this user can use. */
async function folder(home: string): Promise<string> {
  const base = join(home, '.orca', 'kanban-for-bot')
  const dir = join(base, 'float')
  await mkdir(base, { recursive: true })
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const info = await lstat(dir)
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new FloatError('The ticket folder for the floating window is not a plain folder.')
  if (typeof process.getuid === 'function' && info.uid !== process.getuid())
    throw new FloatError('The ticket folder for the floating window belongs to another user.')
  await chmod(dir, 0o700)
  return dir
}

/** Removes ticket files this plugin wrote that nobody took, once they are old enough to be dead. */
export async function cleanFloat(home: string = accountHome(), now: () => number = Date.now): Promise<number> {
  const dir = join(home, '.orca', 'kanban-for-bot', 'float')
  let removed = 0
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!FILE.test(name)) continue
    const info = await lstat(join(dir, name)).catch(() => null)
    if (info && (info.isSymbolicLink() || !info.isFile() || now() - info.mtimeMs > TICKET_LIFE_MS)) {
      await rm(join(dir, name), { force: true })
      removed++
    }
  }
  return removed
}

/** Opens the floating window on the page of the plugin's door. Returns what to tell the owner. */
export async function openFloat(o: FloatOptions): Promise<string> {
  return (await handOver(o)).text
}

/** What a hand-over came to: `ok` only when the window took the ticket. Throws a `FloatError` when it cannot start. */
export async function handOver(o: FloatOptions): Promise<{ ok: boolean; text: string }> {
  if ((o.platform ?? process.platform) !== 'darwin')
    throw new FloatError('The floating window is only available on macOS.')
  const app = await findApp(o)
  if (!app) throw new FloatError(INSTALL_HELP)
  const spoken = Number(await (o.plistValue ?? plutil)(join(app, 'Contents', 'Info.plist'), CONTRACT_KEY))
  if (spoken > CONTRACT)
    throw new FloatError(
      'This Kanban Float is newer than this plugin knows. Update the Kanban for Bot plugin, then press the command again.',
    )
  if (spoken !== CONTRACT)
    throw new FloatError(
      'This Kanban Float is older than this plugin expects. Update Kanban Float (build it again from its source), then press the command again.',
    )
  const door = o.door()
  if (!door)
    throw new FloatError('The plugin’s page server is not running on this computer. Reload the plugin or restart Orca.')
  const home = o.home ?? accountHome()
  const now = o.now ?? Date.now
  const dir = await folder(home)
  await cleanFloat(home, now)
  const name = randomBytes(16).toString('hex')
  const file = join(dir, `${name}.json`)
  const bot = o.bot && /^[A-Za-z0-9._-]{1,128}$/.test(o.bot) ? o.bot : undefined
  const board = bot && o.hostKey ? { botId: bot, hostKey: o.hostKey } : undefined
  const ticket = door.issue('window', board, o.allowed)
  // Written under a name the app does not look for and renamed whole, so it never sees half a file.
  await writeFile(
    `${file}.tmp`,
    JSON.stringify({
      v: 1,
      origin: door.origin,
      ticket: ticket.ticket,
      pingKey: door.pingKey,
      ...(bot ? { bot } : {}),
      expires: now() + TICKET_LIFE_MS,
    }),
    { mode: 0o600, flag: 'wx' },
  )
  await chmod(`${file}.tmp`, 0o600)
  await rename(`${file}.tmp`, file)
  try {
    await (o.open ?? systemOpen)(['-a', app, `kanbanfloat://open?v=1&f=${name}`])
  } catch {
    await rm(file, { force: true })
    o.log('float: open failed')
    throw new FloatError(
      'Kanban Float is installed but did not open. Open the app once from Finder, then press the command again.',
    )
  }
  // The ticket traded at the door is the sign that the window took it; a ping is not.
  if (!(await door.exchanged(ticket.id, TRADE_MS))) {
    // The file stays: the app may still take the ticket for up to a minute (it keeps asking the door),
    // and the sweep removes it once it is dead. Said so, because it can go either way.
    o.log('float: the window did not take the ticket in time')
    const text =
      'Kanban Float has not shown the page yet. It keeps trying for up to a minute, so the board may still appear. If it does not, open the app once from Finder (macOS may be asking about it), then run the command again.'
    o.notify?.(text)
    return { ok: false, text }
  }
  o.log('float: the window took the ticket')
  return { ok: true, text: 'Opened the Kanban page in the floating window.' }
}
