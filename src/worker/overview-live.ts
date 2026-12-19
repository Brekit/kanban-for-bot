// The overview the plugin's tab asks for every few seconds must not wait on a slow computer: reads
// of bots on a paired server can take many seconds, and a page that hears nothing for that long
// calls itself "No answer". One read runs at a time (a second ask shares it); an ask that is still
// waiting after `wait` ms is given what the last finished read said, with the time that read finished,
// so the page can tell how old its data is while the slow one carries on.
import type { OverviewContent } from '../core/overview'

export interface Live {
  content: OverviewContent
  /** When the read that made the content finished. */
  at: number
}

export function liveContent(
  read: () => Promise<OverviewContent>,
  wait = 8_000,
  now: () => number = Date.now,
): () => Promise<Live> {
  let last: Live | null = null
  let flight: Promise<Live> | null = null
  return async () => {
    flight ??= read()
      .then((content) => (last = { content, at: now() }))
      .finally(() => (flight = null))
    const mine = flight
    if (!last) return mine
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), wait)))
    // A read that fails after the ask gave up is not an unhandled rejection: the next ask reads again.
    mine.catch(() => undefined)
    try {
      return (await Promise.race([mine, late])) ?? last
    } finally {
      clearTimeout(timer)
    }
  }
}
