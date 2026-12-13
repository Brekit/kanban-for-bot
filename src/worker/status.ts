// The "Needs you" status bar item: questions waiting on the owner across every reachable bot.
import type { OrcaWorkerApi } from 'orca/worker'
import { itemsPage } from '../core/normalize'
import type { Discovery, FoundBot } from './discovery'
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

export function needsYouStatus(orca: OrcaWorkerApi, read: Cached, discovery: Discovery, log: (m: string) => void) {
  let last: Waiting[] = []
  let shown = ''
  // While an alert shows, the regular count waits; a retry (any command) clears it.
  let alertUntil = 0
  const ALERT_MS = 10 * 60_000
  async function refresh(): Promise<Waiting[]> {
    const bots = await discovery.all()
    const lists = await Promise.all(
      bots.map(async (found) => {
        try {
          const page = itemsPage(
            await read(
              [
                'bot',
                'item',
                'list',
                '--bot',
                found.bot.name,
                '--status',
                'needs_you',
                '--limit',
                '100',
                ...found.host.args,
              ],
              0,
            ),
          )
          return page.tasks.map((t) => ({ found, number: t.number, title: t.title }))
        } catch (error) {
          log(`needs-you read for ${found.bot.name}: ${String(error)}`)
          return []
        }
      }),
    )
    last = lists.flat()
    const text = `Needs you ${last.length}`
    const tooltip = last.length
      ? last
          .slice(0, 8)
          .map((w) => `${w.found.bot.name} #${w.number} ${w.title}`)
          .join('\n') + (last.length > 8 ? `\n+${last.length - 8} more` : '')
      : 'No bot questions wait for you. Click to open the board.'
    const key = text + tooltip
    if (key !== shown && Date.now() >= alertUntil) {
      shown = key
      await orca.host.call('statusBar.update', {
        id: 'needs-you',
        text: clip(text, TEXT_MAX),
        icon: 'bell',
        tooltip: clip(tooltip, TOOLTIP_MAX),
        tone: last.length ? 'warning' : 'neutral',
      })
    }
    return last
  }
  /** Shows a failure in Orca's own window, where it cannot be missed the way an OS notification
   *  can (notifications off, Focus, or Orca in front). */
  const HINT = '\n\nClick to retry. Logs: orca plugin logs brekit.kanban-for-bot (or local.kanban-for-bot)'
  async function alert(title: string, detail: string, id = 'needs-you') {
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
  }
  function clearAlert() {
    alertUntil = 0
    shown = ''
  }
  return { refresh, alert, clearAlert, current: () => last }
}
