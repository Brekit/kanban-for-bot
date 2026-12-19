// What an agent of the Agents page is doing, how rows are joined to live agents, and which rows
// fill the page's 12 places. Pure, like overview.ts.
import type { LiveAgent } from './agents'
import { isLiveWorker, type Task, type Worker } from './model'
import type { AgentState, OverviewAgent } from './overview'

export const MAX_ROWS = 12
export const QUIET_MS = 10 * 60_000
const FINISHED_MS = 60 * 60_000
const FAILED = /error|fail|crash|abort/i

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null
/** At most `max` characters with the ellipsis, cut between graphemes: never inside an emoji or
 *  before a combining mark. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const room = max - 1
  let end = 0
  if (segmenter) {
    for (const { segment } of segmenter.segment(text.slice(0, room + 32))) {
      if (end + segment.length > room) break
      end += segment.length
    }
  } else {
    end = room
    if (/[\uD800-\uDBFF]/.test(text[end - 1] ?? '')) end--
  }
  return text.slice(0, end) + '…'
}

/** The one place that says what an agent is doing. */
export function stateOf(live: LiveAgent | null, needsYou: boolean, waitText: boolean, now: number): AgentState {
  if (needsYou) return 'needs_you'
  if (live) {
    if (live.state === 'blocked' || live.state === 'waiting') return 'needs_orca'
    if (live.interrupted || (live.outcome && /cancel|interrupt/i.test(live.outcome))) return 'interrupted'
    if (live.state === 'working') {
      if (live.mode === 'monitoring') return 'watching'
      return live.updatedAt === null || now - live.updatedAt <= QUIET_MS ? 'working' : 'quiet'
    }
    if (live.outcome && FAILED.test(live.outcome)) return 'failed'
  }
  if (waitText) return 'waiting'
  return live ? 'done' : 'idle'
}

/** Rows that are live now come first, then watching, then what settled. */
const priority = (s: AgentState) =>
  s === 'needs_you' || s === 'needs_orca'
    ? 0
    : s === 'working'
      ? 1
      : s === 'quiet'
        ? 2
        : s === 'waiting'
          ? 3
          : s === 'watching'
            ? 4
            : s === 'failed' || s === 'interrupted' || s === 'never_started'
              ? 5
              : 6
const isFailure = (s: AgentState) => s === 'failed' || s === 'interrupted' || s === 'never_started'

export function liveFields(live: LiveAgent | null): Partial<OverviewAgent> {
  if (!live) return {}
  return {
    ...(live.agent ? { agent: live.agent } : {}),
    ...(live.tool ? { tool: { name: clip(live.tool.name, 40), input: clip(live.tool.input, 80) } } : {}),
    ...(live.said ? { said: clip(live.said, 200) } : {}),
    ...(live.children ? { children: live.children } : {}),
  }
}

const active = (a: LiveAgent) => a.state === 'working' || a.state === 'blocked' || a.state === 'waiting'
/** Resolve each workspace as a group. A title shared by two running workers or agents
 *  is ambiguous. A session with no title is useful only when there is one possible owner. */
export function matchWorkers(workers: Worker[], candidates: LiveAgent[]) {
  const links = workers.filter((w) => isLiveWorker(w.state) && !w.neverStarted)
  const running = candidates.filter((a) => active(a) && !a.interrupted && !a.home)
  const matched = new Map<string, LiveAgent>()
  for (const w of links) {
    const same = links.filter((other) => other.title === w.title)
    const active = same.filter((other) => other.state === 'working')
    if (same.length > 1 && (active.length !== 1 || active[0] !== w)) continue
    const exact = running.filter((a) => a.title === w.title)
    if (exact.length === 1) matched.set(w.ref, exact[0]!)
  }
  if (links.length === 1 && running.length === 1 && !running[0]!.title)
    matched.set(links[0]!.ref, running[0]!)
  return matched
}

/** A worker's row. Only a link Orca calls working (or does not know) takes live fields; a
 *  settled one shows what the link says. A link Orca calls working is never shown as finished. */
export function workerRow(w: Worker, task: Task, live: LiveAgent | null, parent: string | undefined, now: number) {
  let state: AgentState
  if (w.neverStarted) state = 'never_started'
  else if (w.state === 'failed') state = 'failed'
  else if (w.state === 'stopped') state = 'interrupted'
  else if (w.state === 'completed') state = 'done'
  else if (!isLiveWorker(w.state)) state = 'idle'
  else {
    state = stateOf(live, false, false, now)
    if (w.state === 'working' && (state === 'done' || state === 'idle')) {
      const at = Math.max(live?.updatedAt ?? 0, w.startedAt ?? 0)
      state = !at || now - at <= QUIET_MS ? 'working' : 'quiet'
    }
  }
  const joined = isLiveWorker(w.state) ? live : null
  const row: OverviewAgent = {
    key: `worker:${w.ref}`,
    kind: 'worker',
    ...(parent ? { parent } : {}),
    title: clip(w.title, 120),
    state,
    since: w.startedAt ?? joined?.startedAt ?? null,
    updatedAt: joined?.updatedAt ?? w.settledAt ?? w.startedAt,
    item: { number: task.number, title: clip(task.title, 120) },
    ...liveFields(joined),
    ...(w.agent && !joined?.agent ? { agent: w.agent } : {}),
    ...(w.progress && !joined?.said ? { said: clip(w.progress, 200) } : {}),
    ...(state === 'failed' && w.reason ? { reason: clip(w.reason, 200) } : {}),
  }
  return row
}

export interface Arranged {
  agents: OverviewAgent[]
  more: number
  earlier: number
  earlierFailed: number
}

/** Settled rows over an hour old fold into one line; the rest go live first, a worker under its
 *  chat. The Home row is never cut and a row Orca calls working is never folded. */
export function arrange(rows: OverviewAgent[], pinned: Set<string>, now: number): Arranged {
  const folds = (r: OverviewAgent) =>
    r.kind !== 'home' &&
    !pinned.has(r.key) &&
    (r.state === 'done' || r.state === 'idle' || (isFailure(r.state) && r.updatedAt !== null)) &&
    (r.updatedAt ?? 0) < now - FINISHED_MS
  const folded = rows.filter(folds)
  const shown = rows.filter((r) => !folds(r))
  const tops = shown.filter((r) => !r.parent || !shown.some((p) => p.key === r.parent))
  const kids = (r: OverviewAgent) => shown.filter((c) => c.parent === r.key)
  const rank = (r: OverviewAgent) => Math.min(priority(r.state), ...kids(r).map((c) => priority(c.state)))
  tops.sort((a, b) => rank(a) - rank(b) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const ordered = tops.flatMap((t) => [
    t,
    ...kids(t).sort((a, b) => priority(a.state) - priority(b.state) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
  ])
  // Choose globally by activity before restoring the chat grouping for display.
  const rankRow = (r: OverviewAgent) => r.kind === 'home' ? -1 : priority(r.state)
  const selected = new Set([...ordered].sort((a, b) => rankRow(a) - rankRow(b)).slice(0, MAX_ROWS))
  const agents = ordered.filter((r) => selected.has(r))
  return {
    agents,
    more: ordered.length - agents.length,
    earlier: folded.length,
    earlierFailed: folded.filter((r) => isFailure(r.state)).length,
  }
}
