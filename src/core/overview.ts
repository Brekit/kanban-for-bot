// The Agents page's data: every bot's agents and the questions waiting for the owner, derived from
// what `orca` already says. Pure; the server and the plugin's worker both build it with this file.
// Times are absolute; the page works out "2 min ago", so the content does not change with the clock.
import type { ChatInfo, LiveAgent } from './agents'
import { DAY } from './board'
import { isClosed, isLiveWorker, type Question, type Task } from './model'
import { plainAsk, plainTitle } from './ask-text'
import type { WorkRow } from './normalize'
import { arrange, clip, liveFields, matchWorkers, stateOf, workerRow } from './overview-rows'

export { MAX_ROWS, QUIET_MS, stateOf } from './overview-rows'

export type AgentState =
  | 'needs_you'
  | 'needs_orca'
  | 'working'
  | 'quiet'
  | 'watching'
  | 'waiting'
  | 'failed'
  | 'interrupted'
  | 'never_started'
  | 'idle'
  | 'done'

/** The filter a state is counted under. */
export type Counter = 'needs' | 'working' | 'waiting' | 'failed' | 'idle'
export const counterOf = (state: AgentState): Counter =>
  state === 'needs_you' || state === 'needs_orca'
    ? 'needs'
    : state === 'working' || state === 'quiet'
      ? 'working'
      : state === 'watching' || state === 'waiting'
        ? 'waiting'
        : state === 'failed' || state === 'interrupted' || state === 'never_started'
          ? 'failed'
          : 'idle'

export interface OverviewAgent {
  key: string
  kind: 'home' | 'chat' | 'worker'
  parent?: string
  title: string
  agent?: string
  state: AgentState
  since: number | null
  updatedAt: number | null
  item?: { number: number; title: string }
  tool?: { name: string; input: string }
  said?: string
  asked?: string
  /** `asked` is the answer this board itself sent, not a question: the page says so in words. */
  askedBy?: 'board'
  waitsOn?: string
  reason?: string
  children?: number
  /** The agent of this chat also waits on a permission prompt in Orca, though a question of the
   *  chat keeps the row "needs you": the page lists it under "Answered in Orca only" as well. */
  prompt?: true
}

export interface NeedQuestion {
  digest?: string
  eventId: string | null
  gist?: string
  text: string
  decisions: {
    question: string
    multi?: boolean
    replies: { label: string; detail?: string; recommended?: boolean }[]
  }[]
  images?: number
}
export interface Need {
  number: number
  uid: string
  title: string
  version: number
  lastEventId: string | null
  since: number
  chat?: { title: string; kind: string }
  question: NeedQuestion | null
  answered?: { eventId: string; at: number; outcome: 'sent' | 'unknown' }
}

export interface OverviewBot {
  id: string
  hostKey: string
  /** The computer's name for the owner ("Studio", "This computer"). */
  host?: string
  name: string
  agent: string | null
  paused: boolean
  specialty?: string
  ok: boolean
  error?: string
  /** When this bot was last read well, if it is not now. Its questions and agents are then from that read. */
  lastOkAt?: number
  counts: { needs_you: number; in_progress: number; waiting: number; planned: number }
  needs: Need[]
  agents: OverviewAgent[]
  /** Rows left out of `agents` for the 12-row limit. */
  more: number
  /** Agents that settled over an hour ago, folded into one line. */
  earlier: number
  /** How many of those `earlier` rows failed, were stopped or never started. */
  earlierFailed: number
  /** Present only when `worktree ps` failed for this bot's computer: the agents are then the last
   *  good read (or none) and may be out of date. */
  live?: { ok: false; lastOkAt?: number }
  /** The item list or the agents list was cut short. */
  cut?: true
}

export interface Answers {
  mode: 'off' | 'choices' | 'text'
  why?: 'setting' | 'read_only' | 'demo' | 'unsupported'
  until?: number
}

export interface OverviewContent {
  /** One or more host or bot lists failed, even if no bot was known yet. */
  incomplete?: true
  bots: OverviewBot[]
  /** Agents in workspaces with no bot: only counted. */
  others: number
}
export interface Overview extends OverviewContent {
  version: string
  rev: string
  at: number
  unchanged?: true
  /** Seconds between the page's asks (the "webLiveSeconds" setting). */
  poll?: number
  /** When the read these bots come from finished: older than the answer when the last read is shown again. */
  dataAt?: number
  answers: Answers
}

export interface BotData {
  tasks: Task[]
  chats: ChatInfo[]
  work: Map<string, WorkRow>
  agents: LiveAgent[]
  /** `worktree ps` was cut by Orca. */
  truncated: boolean
  /** The item list has more than the pages read. */
  more?: boolean
  /** An item that did not parse was left out. */
  skipped?: boolean
  /** The CLI's own counts of open items, where it gave them. */
  counts?: Partial<OverviewBot['counts']>
  /** `worktree ps` failed: since when the agents are from. */
  live?: { ok: false; lastOkAt?: number }
}
export interface BotInput {
  ref: {
    id: string
    hostKey: string
    hostLabel?: string
    name: string
    agent: string | null
    paused: boolean
    specialty: string | null
  }
  data: BotData | null
  /** What the last good read said, shown while a newer read fails (the question cards stay on screen). */
  last?: BotData
  error?: string
  lastOkAt?: number
}

/** A question as the page and the answer module see it: clipped, with the same limits everywhere. */
export function needQuestion(q: Question): NeedQuestion {
  return {
    eventId: q.eventId,
    ...(q.gist ? { gist: clip(q.gist, 200) } : {}),
    text: clip(q.text, 8000),
    decisions: q.decisions.map((d) => ({
      question: clip(d.question, 200),
      ...(d.multi ? { multi: true } : {}),
      replies: d.replies.map((r) => ({
        label: clip(r.label, 120),
        ...(r.detail ? { detail: clip(r.detail, 300) } : {}),
        ...(r.recommended ? { recommended: true } : {}),
      })),
    })),
    ...(q.images ? { images: q.images } : {}),
  }
}

function askedFields(raw: string | null): Partial<OverviewAgent> {
  if (!raw) return {}
  const ask = plainAsk(raw)
  return ask.text
    ? { asked: clip(ask.text, ask.board ? 80 : 200), ...(ask.board ? { askedBy: 'board' as const } : {}) }
    : {}
}

export function buildBot(input: BotInput, now: number): OverviewBot {
  const { ref } = input
  const data = input.data ?? input.last
  const head = {
    id: ref.id,
    hostKey: ref.hostKey,
    ...(ref.hostLabel ? { host: ref.hostLabel } : {}),
    name: ref.name,
    agent: ref.agent,
    paused: ref.paused,
    ...(ref.specialty ? { specialty: clip(ref.specialty, 200) } : {}),
  }
  if (!data)
    return {
      ...head,
      ok: false,
      error: input.error ?? 'unreadable',
      ...(input.lastOkAt ? { lastOkAt: input.lastOkAt } : {}),
      counts: { needs_you: 0, in_progress: 0, waiting: 0, planned: 0 },
      needs: [],
      agents: [],
      more: 0,
      earlier: 0,
      earlierFailed: 0,
    }
  const open = data.tasks.filter((t) => !isClosed(t.status))
  const homes = new Set(data.chats.filter((c) => c.home).map((c) => c.id))
  const count = (s: string) => open.filter((t) => t.status === s).length
  const needs: Need[] = open
    .filter((t) => t.status === 'needs_you')
    .sort((a, b) => a.lastActivityAt - b.lastActivityAt)
    .map((t) => {
      const q = t.question
      return {
        number: t.number,
        uid: t.uid,
        title: clip(t.title, 120),
        version: t.version,
        lastEventId: t.lastEventId,
        since: t.lastActivityAt,
        ...(t.chat
          ? { chat: { title: clip(plainTitle(t.chat.title), 60), kind: homes.has(t.chat.id) ? 'home' : t.chat.kind } }
          : {}),
        question: q ? needQuestion(q) : null,
      }
    })

  const mine = data.agents.filter((a) => a.bot === ref.name)
  const bySession = new Map(mine.filter((a) => a.sessionId).map((a) => [a.sessionId!, a]))
  const used = new Set<LiveAgent>()
  const rows: OverviewAgent[] = []
  const tasksOfChat = (id: string) => open.filter((t) => t.chat?.id === id)

  for (const chat of data.chats) {
    const agent = bySession.get(chat.id) ?? null
    const items = tasksOfChat(chat.id)
    if (!chat.home && !agent && !items.length) continue
    if (agent) used.add(agent)
    rows.push(chatRow(chat, agent, items, now))
  }
  if (!rows.some((r) => r.kind === 'home')) {
    // The Home row is always there, whether or not `bot chats` lists it.
    const agent = mine.find((a) => a.home && !used.has(a)) ?? null
    if (agent) used.add(agent)
    rows.unshift(
      chatRow(
        { id: 'home', title: 'Home', home: true, lastActivityAt: null, lastAsked: null, lastSaid: null },
        agent,
        [],
        now,
        `home:${ref.id}`,
      ),
    )
  }
  const rowOf = new Set(rows.map((r) => r.key))
  const pinned = new Set<string>()
  const settled: string[] = []
  const workers = open.flatMap((t) => t.workers)
  const workspaceOf = (w: Task['workers'][number]) => data.work.get(w.ref)?.workspace
  const liveByRef = new Map<string, LiveAgent>()
  for (const workspace of new Set(workers.map(workspaceOf))) {
    if (!workspace) continue
    const links = workers.filter((w) => workspaceOf(w) === workspace)
    const candidates = mine.filter((a) => a.workspaceName === workspace && !used.has(a))
    for (const [ref, agent] of matchWorkers(links, candidates)) liveByRef.set(ref, agent)
  }
  for (const task of open)
    for (const w of task.workers) {
      const work = data.work.get(w.ref)
      const workspace = work?.workspace
      const live = liveByRef.get(w.ref) ?? null
      if (live) used.add(live)
      else if (workspace && !isLiveWorker(w.state)) settled.push(workspace)
      const parent = task.chat && rowOf.has(`chat:${task.chat.id}`) ? `chat:${task.chat.id}` : undefined
      const link = { ...w, agent: w.agent ?? work?.agent ?? null, progress: work?.progress ?? w.progress }
      const row = workerRow(link, task, live, parent, now)
      if (w.state === 'working') pinned.add(row.key)
      rows.push(row)
    }
  // A finished agent in the workspace of a settled worker is that worker, not another row.
  for (const a of mine) if (!used.has(a) && a.state === 'done' && settled.includes(a.workspaceName)) used.add(a)
  for (const a of mine)
    if (!used.has(a) && !a.home && a.updatedAt !== null && now - a.updatedAt <= DAY)
      rows.push({
        key: `agent:${a.sessionId ?? a.workspaceId}`,
        kind: 'worker',
        title: clip(a.title ?? a.workspaceName, 120),
        state: stateOf(a, false, false, now),
        since: a.startedAt,
        updatedAt: a.updatedAt,
        ...liveFields(a),
      })

  const { agents, more, earlier, earlierFailed } = arrange(rows, pinned, now)
  const cut = data.truncated || data.more || data.skipped
  const stale = input.data ? null : { error: input.error ?? 'unreadable', lastOkAt: input.lastOkAt }
  return {
    ...head,
    ok: !stale,
    ...(stale ? { error: stale.error, ...(stale.lastOkAt ? { lastOkAt: stale.lastOkAt } : {}) } : {}),
    counts: {
      needs_you: data.counts?.needs_you ?? count('needs_you'),
      in_progress: data.counts?.in_progress ?? count('in_progress'),
      waiting: data.counts?.waiting ?? count('waiting'),
      planned: data.counts?.planned ?? count('planned'),
    },
    needs,
    agents,
    more,
    earlier,
    earlierFailed,
    ...(data.live ? { live: data.live } : {}),
    ...(cut ? { cut: true as const } : {}),
  }
}

/** A chat's row: its live agent (if any) and the state its open items give it. */
function chatRow(
  chat: ChatInfo,
  live: LiveAgent | null,
  items: Task[],
  now: number,
  key = `chat:${chat.id}`,
): OverviewAgent {
  const item = items.find((t) => t.status === 'needs_you') ?? items[0]
  const asking = items.some((t) => t.status === 'needs_you')
  const state = stateOf(live, asking, !!item?.wait?.text && item.status === 'waiting', now)
  return {
    key,
    kind: chat.home ? 'home' : 'chat',
    title: clip(plainTitle(chat.title), 120),
    since: live?.startedAt ?? item?.lastActivityAt ?? chat.lastActivityAt,
    updatedAt: live?.updatedAt ?? chat.lastActivityAt,
    ...(item ? { item: { number: item.number, title: clip(item.title, 120) } } : {}),
    ...liveFields(live),
    state,
    ...(!live?.said && chat.lastSaid ? { said: clip(chat.lastSaid, 200) } : {}),
    ...askedFields(chat.lastAsked),
    ...(state === 'waiting' && item?.wait ? { waitsOn: clip(item.wait.text, 200) } : {}),
    ...(state === 'needs_you' && live && (live.state === 'blocked' || live.state === 'waiting')
      ? { prompt: true as const }
      : {}),
  }
}

export function buildOverview(bots: BotInput[], others: number, now: number): OverviewContent {
  return { bots: bots.map((b) => buildBot(b, now)), others }
}
