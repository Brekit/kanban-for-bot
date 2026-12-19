// Fetches the overview, keeps it fresh, and feeds the Agents view. Used by the web page (through
// the server) and by the plugin's own tab (through the worker): both answer `overview.get`.
import { fill, words } from '../src/core/labels'
import type { Counter, Overview, OverviewBot } from '../src/core/overview'
import type { OverviewReply } from '../src/protocol'
import { clock } from './age'
import type { AgentsActions, AgentsCtx } from './agents-types'
import { incomplete, needKey, needsCount, quiet } from './agents-types'
import { createAnswers } from './answer-state'
import { createAgentsView } from './agents-view'
import type { AnswerReply } from '../src/core/answer'
import { startLive } from './live'
import { hideLive, retired } from './demo-change'
import type { createShell } from './shell'

type Shell = ReturnType<typeof createShell>
const DEFAULT_SECONDS = 5
/** The pace while the Board is on screen. */
const BOARD_SECONDS = 15

/** What a failed request says about where it went wrong: the web shim tags its errors. */
const kindOf = (error: unknown) => (error as { kind?: string } | null)?.kind

export interface AgentsPageOptions {
  shell: Shell
  locale: () => string
  demo: boolean
  /** Whether the Board is the view on screen: the overview is then asked at the idle pace, so the
   *  count, the Live line and "Agent now" stay true. */
  onBoard?: () => boolean
  tell(text: string): void
  /** Set when the page can show another bot's one-bot board. */
  showBoard?(bot: OverviewBot): void
  /** Called with each new overview (the board's side panel shows the "Agent now" part of it). */
  changed?(overview: Overview): void
}

export function agentsPage(o: AgentsPageOptions) {
  const view = createAgentsView()
  o.shell.agentsHost.appendChild(view.el)
  let overview: Overview | null = null
  let filter: Counter | 'all' = 'all'
  const open = new Set<string>()
  let okAt = 0
  let failedAt = 0
  let nextAt = 0
  let fatal = false
  let blocked = false
  const w = () => words(o.locale())
  const answers = createAnswers({
    // The tab calls the worker; the web page calls the door. Both give back the same reply.
    request: (input) => orca.plugin.request('answer.send', input) as Promise<AnswerReply>,
    now: Date.now,
    changed: () => draw(),
    online: () => !failedAt,
  })

  const act: AgentsActions = {
    openItem: (bot, number) => {
      void Promise.resolve(
        orca.plugin.request('board.open', {
          botId: bot.id,
          bot: bot.name,
          kind: number === undefined ? 'home' : 'item',
          ...(number === undefined ? {} : { number }),
          ...(o.demo ? { demo: true } : {}),
        }),
      ).then(o.tell, (e: unknown) => o.tell(String(e instanceof Error ? e.message : e)))
    },
    showNeed: (bot, number) => {
      const need = bot.needs.find((n) => n.number === number)
      if (!need) return
      const key = needKey(bot, need)
      open.clear()
      open.add(key)
      draw()
      const card = view.focusNeed(key)
      card?.scrollIntoView({ block: 'nearest' })
      card?.focus({ preventScroll: true })
    },
    setFilter: (f) => {
      filter = f
      draw()
    },
    toggleNeed: (key) => {
      // One card open at a time: the agents stay on the first screen.
      if (open.has(key)) open.delete(key)
      else {
        open.clear()
        open.add(key)
      }
      draw()
    },
    toggleEarlier: () => undefined,
    ...(o.showBoard ? { showBoard: o.showBoard } : {}),
    retry: () => live.now(),
    blockAnswers: () => {
      void Promise.resolve(orca.plugin.request('answer.block', {})).then(
        () => {
          blocked = true
          if (overview) overview.answers = { mode: 'off', why: 'read_only' }
          draw()
          live.now()
        },
        (error: unknown) => {
          o.tell(String(error))
          live.now()
        },
      )
    },
  }

  function draw() {
    if (!overview) return
    const ctx: AgentsCtx = {
      overview,
      w: w(),
      locale: o.locale(),
      now: Date.now(),
      filter,
      open,
      act,
      answers,
      online: !failedAt,
    }
    view.update(ctx)
    o.shell.setNeeds(needsCount(overview))
  }

  async function fetchOverview(): Promise<Overview> {
    const reply: OverviewReply = await orca.plugin.request(
      'overview.get',
      { since: overview?.rev ?? null, ...(o.demo ? { demo: true } : {}) },
      { timeoutMs: 120_000 },
    )
    if ('overview' in reply) return reply.overview
    const parts: string[] = []
    for (let index = 0; index < reply.chunks; index++)
      parts.push((await orca.plugin.request('board.chunk', { rev: reply.rev, index })).data)
    return JSON.parse(parts.join('')) as Overview
  }

  async function once() {
    try {
      const next = await fetchOverview()
      if (retired.signal.aborted) return
      if (!o.demo && next.answers?.mode === 'off' && next.answers.why === 'demo') return hideLive(o.locale())
      overview =
        next.unchanged && overview
          ? {
              ...overview,
              at: next.at,
              answers: next.answers,
              version: next.version,
              ...(next.poll === undefined ? {} : { poll: next.poll }),
              ...(next.dataAt === undefined ? {} : { dataAt: next.dataAt }),
            }
          : next
      if (blocked) overview.answers = { mode: 'off', why: 'read_only' }
      okAt = Date.now()
      failedAt = 0
      fatal = false
      if (incomplete(overview)) o.shell.setBanner(w().partial, () => live.now())
      else o.shell.setBanner(null)
      draw()
      o.changed?.(overview)
    } catch (error) {
      failedAt ||= Date.now()
      const kind = kindOf(error)
      const t = clock(okAt || failedAt, o.locale())
      if (kind === 'key') {
        // Nothing will change until the owner opens the board from Orca again: stop asking.
        fatal = true
        live.stop()
        o.shell.setBanner(w().noKeyPage)
        paint()
      } else if (kind === 'older') o.shell.setBanner(String((error as Error).message), () => live.now())
      else if (kind === 'orca') o.shell.setBanner(w().orcaSilent, () => live.now())
      else if (kind === 'server' || !overview) {
        const text = kind === 'server' ? fill(w().serverSilent, { t }) : String((error as Error)?.message ?? error)
        o.shell.setBanner(text, () => live.now())
      } else o.shell.setBanner(String((error as Error)?.message ?? error), () => live.now())
      // Without a picture yet, there is nothing else on the page: the banner says it.
      throw error
    }
  }

  const live = startLive(
    async () => {
      if (!fatal) await once()
    },
    () => {
      const seconds = Math.min(60, Math.max(2, overview?.poll ?? DEFAULT_SECONDS))
      return o.onBoard?.() ? Math.max(BOARD_SECONDS, seconds) : seconds
    },
    (state) => {
      nextAt = Date.now() + state.next * 1000
      paint()
    },
  )

  /** The "Live · 4 s" line, kept true by the second. */
  function paint() {
    if (!okAt && !failedAt) return
    const ago = Math.round((Date.now() - okAt) / 1000)
    if (fatal) o.shell.setLive(w().keyLive, false)
    else if (failedAt) {
      const left = Math.max(1, Math.ceil((nextAt - Date.now()) / 1000))
      o.shell.setLive(fill(w().offlineRetry, { n: left }), false)
    } else if (ago > Math.max(20, 3 * (overview?.poll ?? DEFAULT_SECONDS))) {
      // No good answer for a few intervals, whatever the request is doing: not "Live".
      o.shell.setLive(fill(w().staleLive, { n: ago }), false)
    } else if (overview && quiet(overview, Date.now())) {
      // Answers keep coming, but from the last finished read: the line tells the age of the data.
      const q = quiet(overview, Date.now())!
      o.shell.setLive(
        fill(w().noDataFrom, { c: q.computers.join(', ') || w().thisComputer, t: clock(q.since, o.locale()) }),
        false,
      )
    } else if (overview && incomplete(overview)) o.shell.setLive(w().partial, false)
    else o.shell.setLive(fill(w().live, { n: ago }), true)
  }
  const clockTimer = setInterval(() => {
    paint()
    // Ages ("6 min") move with the clock; nothing else about the page does.
    if (!document.hidden && overview) draw()
  }, 1000)

  return {
    start: () => live.now(),
    refresh: () => live.now(),
    latest: () => overview,
    stop: () => {
      live.stop()
      clearInterval(clockTimer)
      answers.clear()
      open.clear()
      overview = null
    },
  }
}
