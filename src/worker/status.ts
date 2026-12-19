// The "Needs you" status bar item: questions waiting on the owner across every reachable bot.
import type { OrcaWorkerApi } from 'orca/worker'
import { itemsPage } from '../core/normalize'
import { computerLabels, type Discovery, type FoundBot } from './discovery'
import type { Cached } from './read-bot'

// Orca refuses longer values (PLUGIN_STATUS_BAR_TEXT_MAX_LENGTH, ..._TOOLTIP_MAX_LENGTH).
const TEXT_MAX = 64
const TOOLTIP_MAX = 256
/** `text` cut to `max` characters, ending in an ellipsis when cut. */
export const clip = (text: string, max: number) => (text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…')

export interface Waiting {
  found: FoundBot
  number: number
  title: string
}

/** Use the exact roster entry for the busiest bot. Ties keep roster order. */
export function mostWaiting(waiting: Waiting[]): FoundBot | undefined {
  const counts = new Map<FoundBot, number>()
  for (const { found } of waiting) counts.set(found, (counts.get(found) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

export function needsYouStatus(orca: OrcaWorkerApi, read: Cached, discovery: Discovery, log: (m: string) => void) {
  let last: Waiting[] = []
  let shown = ''
  let generation = 0
  let mode: 'live' | 'demo' | 'paused' = 'live'
  function setDemo(enabled: boolean) {
    ++generation
    clearAlert()
    last = []
    mode = enabled ? 'demo' : 'paused'
    showMode()
  }
  function showMode() {
    if (mode === 'live') return
    const enabled = mode === 'demo'
    const text = enabled ? 'Demo data' : 'Open Kanban to resume'
    for (const id of ['needs-you', 'web']) {
      void orca.host.call('statusBar.update', {
        id,
        text: id === 'web' ? 'Kanban' : 'Needs you · ' + text,
        tooltip: enabled ? 'Demo data. No live questions or answers.' : 'Open Kanban again to see live questions.',
        icon: id === 'web' ? 'layers' : 'bell',
        tone: 'neutral',
      }).catch((e: unknown) => log(String(e)))
    }
  }
  function resume() {
    if (mode !== 'paused') return false
    mode = 'live'
    void refresh().catch((e: unknown) => log(String(e)))
    return true
  }
  // While an alert shows, the regular count waits; a retry (any command) clears it.
  let alertUntil = 0
  const ALERT_MS = 10 * 60_000
  async function refresh(): Promise<Waiting[]> {
    if (mode !== 'live') return []
    const pass = ++generation
    const bots = await discovery.all(true)
    if (pass !== generation) return []
    let partial = discovery.problems().length > 0
    const previous = (found: FoundBot) => {
      partial = true
      return last.filter((w) => w.found.bot.id === found.bot.id && w.found.host.key === found.host.key)
    }
    const lists = await Promise.all(
      bots.map(async (found) => {
        if (found.offline) return previous(found)
        try {
          const page = itemsPage(
            await read(
              [
                'bot',
                'item',
                'list',
                `--bot=${found.bot.name}`,
                '--status=needs_you',
                '--limit=100',
                ...found.host.args,
              ],
              0,
            ),
          )
          if (page.next) partial = true
          return page.tasks.map((t) => ({ found, number: t.number, title: t.title }))
        } catch (error) {
          log(`needs-you read for ${found.bot.name}: ${String(error)}`)
          return previous(found)
        }
      }),
    )
    if (pass !== generation) return []
    last = lists.flat()
    const computer = computerLabels(bots)
    const text = partial ? `Needs you ${last.length || '?'} · incomplete` : `Needs you ${last.length}`
    const note = partial ? 'Some computers or bots did not answer or returned a partial list. Counts may be stale.\n' : ''
    const details = last.length
      ? last
          .slice(0, 8)
          .map((w) => {
            const label = computer(w.found)
            return `${w.found.bot.name}${label ? ' · ' + label : ''} #${w.number} ${w.title}`
          })
          .join('\n') + (last.length > 8 ? `\n+${last.length - 8} more` : '')
      : partial ? 'Open the board to check.' : 'No bot questions wait for you. Click to open the board.'
    const tooltip = note + details
    const key = text + tooltip
    if (key !== shown && Date.now() >= alertUntil) {
      shown = key
      await orca.host.call('statusBar.update', {
        id: 'needs-you',
        text: clip(text, TEXT_MAX),
        icon: 'bell',
        tooltip: clip(tooltip, TOOLTIP_MAX),
        tone: partial || last.length ? 'warning' : 'neutral',
      })
      if (pass !== generation) showMode()
    }
    // Never jump directly to a stale item as though it were the only waiting question.
    return partial || pass !== generation ? [] : last
  }
  /** Shows a failure in Orca's own window, where it cannot be missed the way an OS notification
   *  can (notifications off, Focus, or Orca in front). */
  const HINT = '\n\nClick to retry. Logs: orca plugin logs brekit.kanban-for-bot (or local.kanban-for-bot)'
  async function alert(title: string, detail: string, id = 'needs-you') {
    if (mode !== 'live') return
    if (id === 'needs-you') {
      alertUntil = Date.now() + ALERT_MS
      shown = ''
    }
    await orca.host
      .call('statusBar.update', {
        id,
        text: clip(title, TEXT_MAX),
        icon: 'error',
        tone: 'danger',
        tooltip: clip(detail, TOOLTIP_MAX - HINT.length) + HINT,
      })
      .catch((error: unknown) => log(`statusBar.update failed: ${String(error)}`))
    showMode()
  }
  function clearAlert() {
    alertUntil = 0
    shown = ''
  }
  return { refresh, setDemo, resume, alert, clearAlert, current: () => last }
}
