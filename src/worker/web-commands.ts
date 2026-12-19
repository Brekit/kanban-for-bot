// The status bar button and the commands around the web board: which bot, starting the board where
// that bot lives, opening it in the browser, and saying in place what went wrong.
import { clip, type Waiting } from './status'
import type { WindowBoard } from '../protocol'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Discovery, FoundBot } from './discovery'
import { focusIsLocal, openInOrcaTab, withoutKey, type OpenWhere, type TabMemory } from './browser-tab'
import type { Opener } from './jump'
import { focusedBot } from './open-board'
import type { TabRunner } from './tab'
import type { Cached } from './read-bot'
import type { WebBoard } from './web'

export interface WebCommandOptions {
  orca: OrcaWorkerApi
  web: WebBoard
  read: Cached
  discovery: Discovery
  status: { clearAlert(): void }
  /** Opens a link in the system's way: the browser for `http://`, the Orca app for `orca://`. */
  opener: Opener
  /** Runs `orca`'s browser tab commands. */
  tab: TabRunner
  /** The plugin's own loopback door, when it is listening. */
  door?: () => DoorLink | null
  /** Which tabs this plugin opened; the plugin's own unless a test brings one. */
  memory?: TabMemory
  /** Where the web board opens: `orca` (a browser tab, or the plugin's own tab where a browser tab cannot
   *  serve the page), `tab` (always the plugin's own tab) or `browser` (the system browser). */
  where: () => OpenWhere
  /** Hands the page to the floating window; `ok` only when the window took it. Without it, `float` is `orca`. */
  float?: () => Promise<{ ok: boolean; text: string }>
  /** Opens the plugin's own tab for the bot, on its Agents view. */
  ownTab: (found: FoundBot) => Promise<unknown>
  log: (line: string) => void
  demo: () => boolean
  defaultBot: () => string
  /** Logs, turns the named status bar item red and notifies; returns the message. */
  report(error: unknown, item?: string): Promise<string>
}

/** What the commands need of the door. */
export interface DoorLink {
  origin: string
  /** The door's key for `/ping` proofs, for the floating window's ticket file. */
  pingKey: string
  issue(holder?: 'tab' | 'window', board?: WindowBoard, allowed?: () => boolean): { ticket: string; id: string }
  /** Ends the session made of a ticket: the page it opened is gone. */
  end?(id: string): void
  /** Whether the ticket was traded within `ms`. */
  exchanged(id: string, ms: number): Promise<boolean>
}

const BUTTON = 'web'

/** What stopped the plugin's own tab, said plainly: no error codes, no paths of a computer, and no key. */
export function plainCause(message: string, found: FoundBot): string {
  const on = found.host.label
  if (/EACCES|EPERM|permission denied|read-only file system|EROFS/i.test(message))
    return `the home of ${found.bot.name} on ${on} cannot be written to, so the page file Tasks.botboard could not be created there`
  if (/ENOSPC|no space left/i.test(message)) return `there is no space left on ${on} for the page file Tasks.botboard`
  const one = withoutKey(message)
    .replace(/\s+/g, ' ')
    .replace(/\/(?:Users|home)\/[^\s:;,)]*/g, 'a folder')
    .trim()
  if (/(?:^|[\s'"])(?:\/|[A-Za-z]:[\\/])|[?#&](?:k|t)=/i.test(one)) return 'Orca could not open this workspace'
  return one.length > 200 ? `${one.slice(0, 197)}…` : one.replace(/[.\s]+$/, '')
}
const WHERE_ANSWERS =
  'To answer a bot from the board, use the plugin’s own tab (setting “Open the web board in” = tab) or the floating window.'
/** How long a tab has to trade its ticket at the door before the read link is used instead. */
export const DOOR_WAIT_MS = 6_000

export function webCommands(o: WebCommandOptions) {
  const { orca, web, log } = o
  const told = new Set<string>()
  /** The ticket of the door page this plugin put in an Orca tab last: that tab is replaced by the next. */
  let lastTicket: string | null = null
  /** Why the plugin's own tab could not be opened last time, in plain words for the owner. */
  let ownFailure = ''

  async function button(text: string, tooltip = 'Open Kanban for Bot') {
    if (o.demo()) tooltip = 'Open Kanban for Bot with demo data'
    await orca.host
      .call('statusBar.update', { id: BUTTON, text: clip(text, 64), icon: 'layers', tone: 'neutral', tooltip: clip(tooltip, 256) })
      .catch((error: unknown) => log(`statusBar.update failed: ${String(error)}`))
  }

  async function noBots(): Promise<never> {
    const why = o.discovery.problems().join('; ')
    throw Error(
      'Found no bots on this computer or a paired Orca server.' +
        (why ? ` Could not read: ${why}.` : ' Check that the server with your bots is paired and connected.'),
    )
  }

  /** The bot in front of the owner, else the default bot, else the only one; null when unclear.
   *  Asked for by a press, so nothing remembered from earlier counts. */
  async function current(): Promise<{ found: FoundBot | null; all: FoundBot[] }> {
    o.discovery.forget()
    const all = await o.discovery.all()
    if (!all.length) return noBots()
    if (o.demo()) return { found: null, all }
    const focus = await focusedBot(orca, o.read, o.discovery, all, log)
    if (focus.found) return { found: focus.found, all }
    const wanted = o.defaultBot()
    const matches = wanted ? all.filter((f) => f.bot.name === wanted) : []
    if (matches.length > 1) {
      const here = matches.filter((f) => f.host.key === focus.hostKey)
      if (here.length !== 1) throw Error('More than one computer has the default bot. Select the bot’s workspace and retry.')
      return { found: here[0]!, all }
    }
    return { found: matches[0] ?? (all.length === 1 ? all[0]! : null), all }
  }

  /** Starts (or finds) the board where the bot lives and returns the link with its key. */
  async function link(found: FoundBot): Promise<{ url: string } | { error: string }> {
    await button('Kanban: starting…', `Starting the board on ${found.host.label}`)
    try {
      const board = await web.open(found)
      o.status.clearAlert()
      await button('Kanban')
      const target = o.demo() ? 'demo=1' : 'bot=' + encodeURIComponent(found.bot.id)
      return { url: `${board.origin}/#k=${board.key}&${target}` }
    } catch (error) {
      return { error: await o.report(error, BUTTON) }
    }
  }

  /** Where `orca` reaches the computers that have bots, for a workspace of a paired server. */
  const serversOf = (list: FoundBot[]) =>
    list.flatMap((f) => {
      const name = (f.host.args[0] ?? '').replace(/^--environment=/, '')
      return name ? [name] : []
    })

  /** Shows a page of the board in a tab of Orca's browser, or in the system browser when the owner
   *  chose that or no tab could be made; then says why it is not in a tab. Returns that reason. */
  async function show(url: string, where: OpenWhere, found: FoundBot, silent = false): Promise<string | null> {
    if (where === 'orca') {
      try {
        await openInOrcaTab({ orca, tab: o.tab, log, ...(o.memory ? { memory: o.memory } : {}) }, url, serversOf([found]))
        return null
      } catch (error) {
        const why = plainCause(error instanceof Error ? error.message : String(error), found)
        log(`web: no Orca tab (${why}); using the system browser`)
        await o.opener(url)
        // One notification per reason and session; the reply of the command says it every time.
        if (!silent && !told.has(why)) {
          told.add(why)
          const note = `Opened in your browser instead: Orca’s browser tab could not be used (${why}).`
          await orca.host
            .call('notifications.show', { title: 'Kanban for Bot', body: note })
            .catch((e: unknown) => log(`notifications.show failed: ${String(e)}`))
        }
        return why
      }
    }
    await o.opener(url)
    return null
  }

  /** The page from the plugin's own door in an Orca tab. If the tab does not reach the door within
   *  a few seconds (its traffic may leave from another computer), the same tab is taken to the
   *  board server's read link. Returns null when the door could not be used at all. */
  async function viaDoor(found: FoundBot, finish: (text: string, reason?: string) => Promise<string>, silent: boolean): Promise<string | null> {
    const door = o.door?.()
    if (!door) return null
    const ticket = door.issue()
    const bot = o.demo() ? '&demo=1' : '&bot=' + encodeURIComponent(found.bot.id)
    let mover: { go(url: string): Promise<void> } | null = null
    try {
      await openInOrcaTab(
        { orca, tab: o.tab, log, placed: (tab) => (mover = tab), ...(o.memory ? { memory: o.memory } : {}) },
        `${door.origin}/#t=${ticket.ticket}${bot}`,
        serversOf([found]),
      )
    } catch {
      return null
    }
    if (await door.exchanged(ticket.id, DOOR_WAIT_MS)) {
      log('web: the Orca tab reached the local door')
      // The tab this one replaced is closed, so the session of its page is no longer needed.
      if (lastTicket) door.end?.(lastTicket)
      lastTicket = ticket.id
      // Keep the read door running for other devices; its trouble does not concern this tab.
      void web.open(found).catch(() => log('web: the read door could not be started'))
      return finish('Opened the Kanban page in an Orca tab.')
    }
    log('web: the Orca tab did not reach the local door; taking it to the read door')
    const result = await link(found)
    if ('error' in result) return result.error
    const read = result.url
    try {
      if (mover) await (mover as { go(url: string): Promise<void> }).go(read)
      else await show(read, 'orca', found, silent)
    } catch {
      return await o.report(Error('The board is running, but this computer could not open a browser.'), BUTTON)
    }
    const reason = 'This Orca tab could not reach the plugin’s own door.'
    if (!silent) await readOnlyNote(reason)
    return finish(`Opened the Kanban page in an Orca tab (read-only). ${WHERE_ANSWERS}`, reason)
  }

  /** Tells, once per reason and session, why the page that opened only reads and where answering works. */
  async function readOnlyNote(why: string) {
    if (told.has(`ro:${why}`)) return
    told.add(`ro:${why}`)
    await orca.host
      .call('notifications.show', {
        title: 'Kanban for Bot',
        body: `The Kanban page opened read-only: ${why}. ${WHERE_ANSWERS}`,
      })
      .catch((e: unknown) => log(`notifications.show failed: ${String(e)}`))
  }

  /** The plugin's own tab, straight on the Agents view. A tab of a server workspace is loaded from the
   *  server, where the page that accepts answers does not exist; the plugin's own tab is not. */
  async function inOwnTab(found: FoundBot, why: string): Promise<string | null> {
    try {
      await o.ownTab(found)
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      log(`web: the plugin's own tab could not be opened (${text})`)
      ownFailure = plainCause(text, found)
      return null
    }
    log(`web: opened the Kanban page in the plugin's own tab (${why})`)
    return 'Opened the Kanban page in the plugin’s own tab.'
  }

  /** `where` overrides the setting, for the command that always uses the system browser. */
  async function open(chosen?: FoundBot, force?: OpenWhere): Promise<string> {
    let where = force ?? o.where()
    let fallback = ''
    async function finish(text: string, cause = '') {
      o.status.clearAlert()
      if (fallback && !told.has(`fl:${fallback}`)) {
        told.add(`fl:${fallback}`)
        await orca.host
          .call('notifications.show', { title: 'Kanban for Bot', body: fallback })
          .catch((e: unknown) => log(`notifications.show failed: ${String(e)}`))
      }
      const reason = fallback || cause
      if (reason) {
        const label = /not installed/i.test(reason) ? 'Float not installed'
          : /not shown/i.test(reason) ? 'Float did not respond'
            : fallback ? 'Float unavailable' : /cannot be written/i.test(reason) ? 'read-only · no write access'
              : 'read-only · tab unavailable'
        await button('Kanban · ' + label, [fallback, cause, text].filter(Boolean).join(' '))
      } else await button('Kanban')
      return fallback ? `${fallback} Opened as with “Open the web board in” = orca instead: ${text}` : text
    }
    let found = chosen ?? null
    try {
      if (!found) {
        const now = await current()
        // The page shows every bot of one computer, so no bot has to be chosen: the one in front
        // of the owner decides which computer, else the first (this one before paired servers).
        found = now.found ?? now.all[0] ?? null
        if (!found) return await noBots()
      }
    } catch (error) {
      return await o.report(error, BUTTON)
    }
    if (where === 'float') {
      const tried = o.float ? await o.float() : { ok: false, text: 'The floating window is not available here.' }
      if (tried.ok) return finish(tried.text)
      // Report the fallback after opening. If that too fails, report just the error.
      log(`web: the floating window was not used (${tried.text})`)
      fallback = tried.text
      where = 'orca'
    }
    if (where === 'tab') {
      const done = await inOwnTab(found, 'chosen in the settings')
      if (done) return finish(done)
      return await o.report(Error(`The plugin’s own tab could not be opened: ${ownFailure}.`), BUTTON)
    }
    let browser = where === 'browser'
    let cause = ''
    if (where === 'orca') {
      // Orca loads a browser tab of a paired server's workspace from the server, where this computer's
      // door does not exist: with such a workspace in front the plugin's own tab is the page that answers.
      const focus = await focusIsLocal({ orca, tab: o.tab, log })
      if (focus === false || focus === 'none') {
        const done = await inOwnTab(
          found,
          focus === 'none' ? 'no workspace is in front' : 'the workspace in front is on a paired server',
        )
        if (done) return finish(done)
        browser = true
        cause = ownFailure
      } else {
        const done = await viaDoor(found, finish, !!fallback)
        if (done) return done
      }
    }
    const result = await link(found)
    if ('error' in result) return result.error
    const url = result.url
    let why: string | null
    try {
      why = await show(url, browser ? 'browser' : where, found, !!fallback)
    } catch {
      // The key stays out of logs and error texts, so nothing of the cause is kept.
      return await o.report(Error('The board is running, but this computer could not open a browser.'), BUTTON)
    }
    const place = where === 'orca' && !browser && why === null ? 'an Orca tab' : 'the browser'
    log(`web: opened the Kanban page of ${found.host.label} in ${place}`)
    const reason = why === null ? '' : ` Orca’s browser tab could not be used: ${why}.`
    // The page opened here only reads: say why, and where answering works.
    const own = cause ? ` The plugin’s own tab could not be opened: ${cause}.` : ''
    if (!fallback && !why) await readOnlyNote(
      cause
        ? `the plugin’s own tab could not be opened (${cause}), and the board server never accepts answers`
        : 'this page comes from the board server, which never accepts answers',
    )
    const notice = cause || why || (where === 'orca' ? 'The local page was unavailable.' : '')
    return finish(`Opened the Kanban page in ${place} (read-only).${own}${reason} ${WHERE_ANSWERS}`, notice)
  }

  /** For commands that need one bot and have no page to ask on. */
  async function require(): Promise<FoundBot> {
    const { found, all } = await current()
    const target = found ?? all[0]
    if (!target) return noBots()
    return target
  }

  /** Ends the board server on every computer that has bots. */
  async function stop(): Promise<string> {
    o.discovery.forget()
    const all = await o.discovery.all()
    if (!all.length) return noBots()
    const hosts = new Map(all.map((f) => [f.host.key, f]))
    const done: string[] = []
    const failures: string[] = []
    for (const found of hosts.values())
      await web.stop(found).then(
        () => done.push(found.host.label),
        (error: unknown) => failures.push(error instanceof Error ? error.message : String(error)),
      )
    if (failures.length) throw Error(failures.join(' '))
    const text = `The web board is stopped on ${done.join(', ')}.`
    await orca.host
      .call('notifications.show', { title: 'Kanban for Bot', body: text })
      .catch((error: unknown) => log(`notifications.show failed: ${String(error)}`))
    return text
  }

  /** Even a complete list can now belong only to a local namesake if the server vanished. */
  async function checkWaiting(waiting: Waiting[]): Promise<string | null> {
    if (!waiting.length) return null
    try {
      const { all } = await current()
      if (waiting.some(({ found }) => !all.some((b) => b.host.key === found.host.key && b.bot.id === found.bot.id)))
        return o.report(Error('A computer with waiting questions is unavailable. Retry after reconnecting.'))
      return null
    } catch (error) {
      return o.report(error)
    }
  }

  return { open, require, stop, checkWaiting }
}
