// Worker: reads a bot's board for the editor tabs that show it, keeps visible ones fresh, runs
// the commands and the status bar items (the web board button and "Needs you"). It never writes to
// bots or items.
import { createHash } from 'node:crypto'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ClosedRange, Snapshot } from '../core/model'
import { itemLink } from '../core/board'
import { demoBoard, demoOverview } from '../core/demo-overview'
import { DEMO_BOT } from '../core/demo'
import { DEFAULT_PORT, liveSeconds } from '../core/web'
import { chunkChars, replyBytes, type BoardReply, type BoardTarget } from '../protocol'
import { openWhere } from './browser-tab'
import { runner } from './cli'
import type { OverviewReply, WindowBoard } from '../protocol'
import { finishOverview, overviewReader } from './read-overview'
import { liveContent } from './overview-live'
import { cleanFloat } from './float'
import { floatCommands } from './float-command'
import { overviewFor } from './door-data'
import { doorHost } from './door-start'
import { tickets as makeTickets } from './tickets'
import { tabRunner } from './tab'
import { answerHours, wireAnswers } from './answers'
import { refuse } from './answer'
import { discovery as makeDiscovery, localLabel, type FoundBot } from './discovery'
import { openBoard } from './open-board'
import { limited, memo, readBot } from './read-bot'
import { reporting } from './reporting'
import { mostWaiting, needsYouStatus } from './status'
import { openItem, systemOpener, type Opener } from './jump'
import { webBoard } from './web'
import { webCommands } from './web-commands'

interface Watch {
  target: BoardTarget
  range: ClosedRange
  panels: Map<string, boolean>
  snapshot: Snapshot | null
  rev: string
  readAt: number
  reading: Promise<void> | null
  error: string | null
}

export const revOf = (s: Snapshot) =>
  createHash('sha1')
    .update(JSON.stringify({ ...s, fetchedAt: 0 }))
    .digest('hex')

/** What a test brings so that it never touches the account's real home or a port the plugin really uses. */
export interface ActivateEnv {
  /** The home folder for the floating window's ticket files (the account's home when absent). */
  home?: string
  /** The port the door listens on, instead of the setting. */
  doorPort?: number
}

export default async function activate(orca: OrcaWorkerApi, opener: Opener = systemOpener, env: ActivateEnv = {}) {
  const tickets = makeTickets()
  let settings = { ...(await orca.settings.get()) }
  const demo = () => settings.demo === true
  const log = (m: string) => orca.log(m)
  const run = runner(() => String(settings.orcaPath || ''), log)
  const tab = tabRunner(() => String(settings.orcaPath || ''), log)
  // One limit of four `orca` at once for the whole process: the reads and the discovery share it.
  const limit = limited(run)
  const read = memo(run, limit)
  const discovery = makeDiscovery(limit, log)
  log(`activate: Kanban for Bot on ${localLabel()} (${process.platform}), PATH ${process.env.PATH ?? '(unset)'}`)
  const answers = wireAnswers({
    orca,
    settings: () => settings,
    run,
    read,
    discovery,
    orcaPath: () => String(settings.orcaPath || ''),
    log,
  })
  const status = needsYouStatus(orca, read, discovery, log)
  const watches = new Map<string, Watch>()
  const chunks = new Map<string, string[]>()
  function changeDemo() {
    tickets.setDemo(demo())
    status.setDemo(demo())
    if (!demo()) return
    watches.clear()
    chunks.clear()
    orca.panels.post('board.changed', { botId: '', rev: '', demo: true })
  }
  if (demo()) changeDemo()
  let updates = Promise.resolve()
  orca.settings.onDidChange(() => {
    const next = orca.settings.get()
    updates = updates.then(async () => {
      const before = demo()
      settings = { ...(await next) }
      if (before !== demo()) changeDemo()
      if (settings.answers !== true) tickets.dropAnswers()
    }).catch((e: unknown) => log(String(e)))
  })
  const visible = () => [...watches.values()].filter((w) => [...w.panels.values()].some(Boolean))

  async function load(watch: Watch) {
    const snapshot = await readBot(read, await discovery.find(watch.target.botId, watch.target.bot), watch.range, log)
    if (watches.get(watch.target.botId) !== watch) return
    snapshot.range = watch.range
    const rev = revOf(snapshot)
    watch.readAt = Date.now()
    watch.error = null
    if (rev === watch.rev) return
    watch.snapshot = snapshot
    watch.rev = rev
    orca.panels.post('board.changed', { botId: watch.target.botId, rev })
  }
  function refresh(watch: Watch) {
    watch.reading ??= load(watch)
      .catch((error: unknown) => {
        watch.error = error instanceof Error ? error.message : String(error)
        log(`board: reading ${watch.target.bot} failed: ${watch.error}`)
      })
      .finally(() => (watch.reading = null))
    return watch.reading
  }

  /** A reply over the size limit goes in parts that `board.chunk` hands out. */
  function split(rev: string, json: string) {
    const parts: string[] = []
    for (let i = 0; i < json.length; ) {
      let end = Math.min(i + chunkChars, json.length)
      // Never split a surrogate pair: a lone half does not survive the bridge's encoding.
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1]!)) end--
      parts.push(json.slice(i, end))
      i = end
    }
    chunks.set(rev, parts)
    if (chunks.size > 4) chunks.delete(chunks.keys().next().value!)
    return { rev, chunks: parts.length }
  }

  orca.panels.handle('board.mode', async (_, { panel }) => ({ demo: tickets.panelDemo(panel.id) }))
  orca.panels.handle('board.get', async (input, { panel }) => {
    const sample = () => {
      const bot = input.demo && !demo() ? { id: input.botId, name: input.bot } : DEMO_BOT
      const snapshot = { ...demoBoard(bot.id, bot.name), range: input.range }
      return { demo: true, snapshot, rev: revOf(snapshot) }
    }
    if (tickets.panelDemo(panel.id, input.demo)) return sample()
    let watch = watches.get(input.botId)
    if (!watch) {
      watch = {
        target: input,
        range: input.range,
        panels: new Map(),
        snapshot: null,
        rev: '',
        readAt: 0,
        reading: null,
        error: null,
      }
      watches.set(input.botId, watch)
    }
    watch.panels.set(panel.id, true)
    const rangeChanged = watch.range !== input.range
    watch.range = input.range
    if (!watch.snapshot || rangeChanged || input.fresh) {
      if (rangeChanged || !watch.snapshot) watch.reading = null
      await refresh(watch)
    } else if (Date.now() - watch.readAt > 10_000) {
      // A board seen moments ago opens at once; a newer read arrives as `board.changed`.
      void refresh(watch)
    }
    if (tickets.panelDemo(panel.id)) return sample()
    if (!watch.snapshot) {
      watches.delete(input.botId)
      throw Error(watch.error ?? 'The board could not be read.')
    }
    const json = JSON.stringify(watch.snapshot)
    if (Buffer.byteLength(json) <= replyBytes) return { rev: watch.rev, snapshot: watch.snapshot } satisfies BoardReply
    return split(watch.rev, json)
  })
  const overviews = overviewReader(read, log)
  const current = liveContent(() => overviewFor({ discovery, overviews }))
  orca.panels.handle('overview.get', async ({ since, demo }, { panel }) => {
    let made = tickets.panelDemo(panel.id, demo)
    tickets.startPanel(panel.id, !made && answers.settings().answers, answerHours(settings.answersHours))
    const live = made ? null : await current()
    let content = live ? await answers.mark(live.content) : demoOverview()
    if (!made && tickets.panelDemo(panel.id)) {
      made = true
      content = demoOverview()
    }
    const mode = answers.mode(made)
    const until = tickets.panelUntil(panel.id)
    const overview = finishOverview(content, {
      version: 'plugin',
      answers: mode.mode === 'off' ? mode : until ? { ...mode, until } : { mode: 'off', why: 'read_only' },
      since,
      poll: liveSeconds(settings.webLiveSeconds),
      ...(live && !made ? { dataAt: live.at } : {}),
    })
    const json = JSON.stringify(overview)
    if (Buffer.byteLength(json) <= replyBytes) return { overview } satisfies OverviewReply
    return split(overview.rev, json)
  })
  // The tab of the plugin answers through the same module; Orca's bridge stands in for the door's
  // checks 1 to 8, since only Orca's own tab can call it.
  orca.panels.handle('answer.send', async (input, { panel }) =>
    tickets.panelDemo(panel.id) ? refuse('demo') : answers.send(input, {
      entry: 'tab', session: 'tab', remote: '', agent: '',
      allowed: () => !demo() && !!tickets.panelUntil(panel.id),
    }),
  )
  orca.panels.handle('answer.block', async (_, { panel }) => {
    if (tickets.panelUntil(panel.id)) tickets.dropAnswers()
    return null
  })
  orca.panels.handle('board.chunk', async ({ rev, index }, { panel }) => {
    if (tickets.panelDemo(panel.id)) throw Error('Demo data')
    const part = chunks.get(rev)?.[index]
    if (part === undefined) throw Error('Board changed while loading. Reload.')
    return { data: part }
  })
  orca.panels.handle('board.visibility', async (input, { panel }) => {
    if (tickets.panelDemo(panel.id, input.demo)) return null
    const watch = watches.get(input.botId)
    if (!watch) return null
    if (input.visible) {
      watch.panels.set(panel.id, true)
      if (Date.now() - watch.readAt > 10_000) void refresh(watch)
    } else watch.panels.set(panel.id, false)
    return null
  })
  orca.panels.handle('board.refresh', async (input, { panel }) => {
    if (tickets.panelDemo(panel.id, input.demo)) return null
    const watch = watches.get(input.botId)
    if (watch) {
      watch.readAt = 0
      await refresh(watch)
    }
    void status.refresh().catch(log)
    return null
  })
  orca.panels.handle('board.open', async (input, { panel }) => {
    if (tickets.panelDemo(panel.id, input.demo)) return 'Demo: nothing is opened.'
    if (input.kind === 'item' && input.number !== undefined) {
      log(`open item: ${itemLink(input.botId, input.number)}`)
      try {
        return succeeded(await openItem(opener, input.botId, input.number))
      } catch (error) {
        throw Error(
          await report(Error(`Could not hand ${itemLink(input.botId, input.number)} to Orca: ${String(error)}`)),
        )
      }
    }
    try {
      return succeeded(await openTab(await discovery.find(input.botId, input.bot)))
    } catch (error) {
      throw Error(await report(error))
    }
  })

  const web = webBoard({
    run,
    read,
    log,
    orcaConfigured: () => String(settings.orcaPath || ''),
    port: () => Number(settings.webPort) || DEFAULT_PORT,
    allowPublic: () => settings.webPublic === true,
    liveSeconds: () => Number(settings.webLiveSeconds),
    activityText: () => settings.webActivityText !== false,
  })
  const openTab = (found: FoundBot) => openBoard(orca, read, found, log, web.writeBoardFile)
  const { report, succeeded, command, button } = reporting(orca, status, log)

  // The loopback door: the page again, from this worker, for bots on every computer.
  const host = doorHost({
    orca,
    settings: () => settings,
    tickets,
    answers,
    read,
    discovery,
    overviews,
    opener,
    openTab,
    demo,
    log,
    port: env.doorPort,
    float: () => ({ mac: floating.mac, open: windowFromPage }),
  })
  void host.start()
  const doorLink = host.link
  const floating = floatCommands({
    settings: () => settings,
    ...(env.home ? { home: env.home } : {}),
    door: doorLink,
    notify: (text) =>
      void orca.host.call('notifications.show', { title: 'Kanban for Bot', body: text }).catch(() => undefined),
    log,
  })
  orca.panels.handle('float.state', async () => ({ mac: floating.mac }))
  async function windowFromPage(board?: WindowBoard, allowed?: () => boolean) {
    if (demo()) return 'Demo: nothing is opened.'
    if (board) {
      const match = (await discovery.all()).some((f) => f.host.key === board.hostKey && f.bot.id === board.botId)
      if (!match || !/^[A-Za-z0-9._-]{1,128}$/.test(board.botId)) return 'The selected bot is unavailable.'
    }
    return (await floating.tried(board, allowed)).text
  }
  orca.panels.handle('float.open', async ({ botId, hostKey }, { panel }) => ({
    text: tickets.panelDemo(panel.id) ? 'Demo: nothing is opened.'
      : await windowFromPage(botId && hostKey ? { botId, hostKey } : undefined, () => !!tickets.panelUntil(panel.id)),
  }))
  const boards = webCommands({
    door: doorLink,
    orca,
    web,
    read,
    discovery,
    status,
    opener,
    tab,
    where: () => openWhere(settings.openIn),
    float: floating.tried,
    ownTab: (found) => openBoard(orca, read, found, log, web.writeBoardFile, 'agents'),
    log,
    demo,
    defaultBot: () => String(settings.defaultBot || ''),
    report,
  })
  button('kanban-for-bot.web', () => boards.open())
  button('kanban-for-bot.open', () => boards.open())
  button('kanban-for-bot.browser', () => boards.open(undefined, 'browser'))
  command('kanban-for-bot.float', floating.open)
  command('kanban-for-bot.tab', async () => openTab(await boards.require()))
  command('kanban-for-bot.stop', async () => {
    tickets.clear()
    await cleanFloat(env.home).catch(() => 0)
    return boards.stop()
  })
  button('kanban-for-bot.needs-you', async () => {
    if (status.resume() || demo()) return boards.open()
    const waiting = await status.refresh()
    const failure = await boards.checkWaiting(waiting)
    if (failure) return failure
    // One question: straight to it, where Orca shows the quick replies and the reply box.
    if (waiting.length === 1) return succeeded(await openItem(opener, waiting[0]!.found.bot.id, waiting[0]!.number))
    return boards.open(mostWaiting(waiting))
  })

  // Visible boards refresh on a timer and soon after agents change status; the status bar on a
  // slower timer. Hidden boards are not read.
  let soon: ReturnType<typeof setTimeout> | undefined
  const nudge = () => {
    clearTimeout(soon)
    soon = setTimeout(() => {
      for (const w of visible()) void refresh(w)
    }, 3000)
  }
  orca.events.on('agent.status.changed', nudge)
  const tick = setInterval(() => {
    for (const w of visible()) if (Date.now() - w.readAt >= itemsMs() - 500) void refresh(w)
  }, 5000)
  const itemsMs = () => Math.max(15, Number(settings.itemsSeconds) || 30) * 1000
  const statusMs = () => Math.max(30, Number(settings.statusSeconds) || 60) * 1000
  let statusTimer: ReturnType<typeof setTimeout>
  const statusLoop = () => {
    void (demo() ? Promise.resolve() : status.refresh().then(() => undefined))
      .catch((e: unknown) => log(String(e)))
      .finally(() => (statusTimer = setTimeout(statusLoop, statusMs())))
  }
  statusLoop()
  return () => {
    tickets.clear()
    void cleanFloat(env.home).catch(() => 0)
    host.close()
    clearInterval(tick)
    clearTimeout(statusTimer)
    clearTimeout(soon)
  }
}
