// Worker: reads a bot's board for the editor tabs that show it, keeps visible ones fresh, runs
// the palette commands and the "Needs you" status bar item. It never writes to bots or items.
import { createHash } from 'node:crypto'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ClosedRange, Snapshot } from '../core/model'
import { itemLink } from '../core/board'
import { demoSnapshot } from '../core/demo'
import { chunkChars, replyBytes, type BoardReply, type BoardTarget } from '../protocol'
import { runner } from './cli'
import { discovery as makeDiscovery, localLabel } from './discovery'
import { openBoard, focusedBot } from './open-board'
import { memo, readBot } from './read-bot'
import { clip, needsYouStatus } from './status'
import { openItem, systemOpener, type Opener } from './jump'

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

export const revOf = (s: Snapshot) => createHash('sha1').update(JSON.stringify({ ...s, fetchedAt: 0 })).digest('hex')

export default async function activate(orca: OrcaWorkerApi, opener: Opener = systemOpener) {
  let settings = await orca.settings.get()
  orca.settings.onDidChange(() => {
    void orca.settings.get().then((s) => (settings = s))
  })
  const demo = () => settings.demo === true
  /** Demo data: the setting, or a board file that asks for it. */
  const isDemo = (target: { demo?: boolean }) => demo() || target.demo === true
  const log = (m: string) => orca.log(m)
  const run = runner(() => String(settings.orcaPath || ''), log)
  const read = memo(run)
  const discovery = makeDiscovery(run, log)
  log(`activate: Kanban for Bot on ${localLabel()} (${process.platform}), PATH ${process.env.PATH ?? '(unset)'}`)
  const status = needsYouStatus(orca, read, discovery, log)
  const watches = new Map<string, Watch>()
  const chunks = new Map<string, string[]>()
  const visible = () => [...watches.values()].filter((w) => [...w.panels.values()].some(Boolean))

  async function load(watch: Watch) {
    const snapshot = isDemo(watch.target)
      ? { ...demoSnapshot(), bot: { ...demoSnapshot().bot, id: watch.target.botId, name: watch.target.bot } }
      : await readBot(read, await discovery.find(watch.target.botId, watch.target.bot), watch.range, log)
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

  orca.panels.handle('board.get', async (input, { panel }) => {
    let watch = watches.get(input.botId)
    if (!watch) {
      watch = { target: input, range: input.range, panels: new Map(), snapshot: null, rev: '', readAt: 0, reading: null, error: null }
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
    if (!watch.snapshot) {
      watches.delete(input.botId)
      throw Error(watch.error ?? 'The board could not be read.')
    }
    const json = JSON.stringify(watch.snapshot)
    if (Buffer.byteLength(json) <= replyBytes) return { rev: watch.rev, snapshot: watch.snapshot } satisfies BoardReply
    const parts: string[] = []
    for (let i = 0; i < json.length; ) {
      let end = Math.min(i + chunkChars, json.length)
      // Never split a surrogate pair: a lone half does not survive the bridge's encoding.
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1]!)) end--
      parts.push(json.slice(i, end))
      i = end
    }
    chunks.set(watch.rev, parts)
    if (chunks.size > 4) chunks.delete(chunks.keys().next().value!)
    return { rev: watch.rev, chunks: parts.length }
  })
  orca.panels.handle('board.chunk', async ({ rev, index }) => {
    const part = chunks.get(rev)?.[index]
    if (part === undefined) throw Error('Board changed while loading. Reload.')
    return { data: part }
  })
  orca.panels.handle('board.visibility', async (input, { panel }) => {
    const watch = watches.get(input.botId)
    if (!watch) return null
    if (input.visible) {
      watch.panels.set(panel.id, true)
      if (Date.now() - watch.readAt > 10_000) void refresh(watch)
    } else watch.panels.set(panel.id, false)
    return null
  })
  orca.panels.handle('board.refresh', async (input) => {
    const watch = watches.get(input.botId)
    if (watch) {
      watch.readAt = 0
      await refresh(watch)
    }
    void status.refresh().catch(log)
    return null
  })
  orca.panels.handle('board.open', async (input) => {
    if (input.kind === 'item' && input.number !== undefined) {
      if (isDemo(input)) return `Demo: would open orca://bot/${input.botId}?botItem=${input.number}`
      log(`open item: ${itemLink(input.botId, input.number)}`)
      try {
        return succeeded(await openItem(opener, input.botId, input.number))
      } catch (error) {
        throw Error(await report(Error(`Could not hand ${itemLink(input.botId, input.number)} to Orca: ${String(error)}`)))
      }
    }
    if (isDemo(input)) return 'Demo data: no workspace to open.'
    try {
      return succeeded(await openBoard(orca, read, await discovery.find(input.botId, input.bot), log))
    } catch (error) {
      throw Error(await report(error))
    }
  })

  async function openFor(found: Awaited<ReturnType<typeof focusedBot>>) {
    if (found) return openBoard(orca, read, found, log)
    const all = await discovery.all()
    const wanted = String(settings.defaultBot || '')
    const target = (wanted && all.find((f) => f.bot.name === wanted)) || all[0]
    if (!target) {
      const why = discovery.problems().join('; ')
      throw Error(
        'Found no bots on this computer or a paired Orca server.' +
          (why ? ` Could not read: ${why}.` : ' Check that the server with your bots is paired and connected.'),
      )
    }
    log(`open: no bot workspace in focus; opening ${wanted && target.bot.name === wanted ? 'the default bot' : 'the first bot'}, ${target.bot.name}`)
    return openBoard(orca, read, target, log)
  }
  /** A failure the owner must see: the plugin log, a red status bar item in Orca's window, and
   *  an OS notification (which macOS may not show while Orca is in front). */
  const report = async (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error)
    log(`failed: ${text}`)
    await status.alert('Kanban for Bot: could not open', text)
    const shown = (await orca.host
      .call('notifications.show', { title: 'Kanban for Bot could not open the board', body: clip(text, 1000) })
      .catch((e: unknown) => (log(`notifications.show failed: ${String(e)}`), null))) as { delivered?: boolean } | null
    if (shown && shown.delivered === false) log('notifications.show: the system did not show the notification')
    return text
  }
  /** A finished open: log it and put the status bar back from any earlier alert. */
  function succeeded(text: string) {
    log(text)
    status.clearAlert()
    void status.refresh().catch((e: unknown) => log(String(e)))
    return text
  }
  const command = (name: string, body: () => Promise<string>) =>
    orca.commands.register(name, async () => {
      log(`${name}: start`)
      status.clearAlert()
      try {
        return succeeded(await body())
      } catch (error) {
        return report(error)
      }
    })
  command('kanban-for-bot.open', async () => openFor(await focusedBot(orca, read, discovery, log)))
  command('kanban-for-bot.needs-you', async () => {
    const waiting = await status.refresh()
    // One question: straight to it, where Orca shows the quick replies and the reply box.
    if (waiting.length === 1) return await openItem(opener, waiting[0]!.found.bot.id, waiting[0]!.number)
    if (waiting.length > 1) {
      const counts = new Map<string, number>()
      for (const w of waiting) counts.set(w.found.bot.id, (counts.get(w.found.bot.id) ?? 0) + 1)
      const top = [...counts].sort((a, b) => b[1] - a[1])[0]![0]
      return await openBoard(orca, read, waiting.find((w) => w.found.bot.id === top)!.found, log)
    }
    return await openFor(await focusedBot(orca, read, discovery, log))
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
  const tick = setInterval(
    () => {
      for (const w of visible()) if (Date.now() - w.readAt >= itemsMs() - 500) void refresh(w)
    },
    5000,
  )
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
    clearInterval(tick)
    clearTimeout(statusTimer)
    clearTimeout(soon)
  }
}
