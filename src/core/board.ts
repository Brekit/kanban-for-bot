// Pure board logic shared by the editor and the worker: columns, chat chips, sub-issue progress and
// what blocks a task. No DOM, no Node.
import {
  isClosed,
  isLiveWorker,
  openStatuses,
  type AgentRow,
  type ClosedRange,
  type OpenStatus,
  type Snapshot,
  type Task,
  type Worker,
  type WorkspaceNode,
} from './model'

export const DAY = 24 * 60 * 60 * 1000

export function startOfDay(now: number) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
/** Earliest close time a range keeps, or null for every closed task. */
export function rangeStart(range: ClosedRange, now: number): number | null {
  if (range === 'today') return startOfDay(now)
  if (range === 'week') return startOfDay(now) - 6 * DAY
  return null
}

/** `all`, `automations` (every automation chat) or one chat id. */
export type ChatFilter = string
export const matchesChat = (task: Task, filter: ChatFilter) =>
  filter === 'all' ||
  (filter === 'automations' ? task.chat?.kind === 'automation' : task.chat?.id === filter)

export interface Chip {
  id: ChatFilter
  title: string
  kind: 'all' | 'home' | 'chat' | 'automations'
  open: number
  needsYou: number
}
/** All, Home, each chat, then one chip for every automation chat, as Orca lists a bot's chats. */
export function chips(snapshot: Snapshot): Chip[] {
  const open = snapshot.tasks.filter((t) => !isClosed(t.status))
  const count = (f: ChatFilter) => {
    const list = open.filter((t) => matchesChat(t, f))
    return { open: list.length, needsYou: list.filter((t) => t.status === 'needs_you').length }
  }
  const known = new Map(snapshot.chats.map((c) => [c.id, c]))
  for (const t of snapshot.tasks) if (t.chat && !known.has(t.chat.id)) known.set(t.chat.id, t.chat)
  const list = [...known.values()]
  const order = { home: 0, chat: 1, automation: 2 }
  list.sort((a, b) => order[a.kind] - order[b.kind])
  const out: Chip[] = [{ id: 'all', title: 'All', kind: 'all', ...count('all') }]
  for (const c of list)
    if (c.kind !== 'automation') out.push({ id: c.id, title: c.title, kind: c.kind, ...count(c.id) })
  if (list.some((c) => c.kind === 'automation'))
    out.push({ id: 'automations', title: 'Automations', kind: 'automations', ...count('automations') })
  return out
}

export interface Column {
  status: OpenStatus | 'closed'
  tasks: Task[]
  /** Closed tasks outside the chosen range. */
  hidden: number
}
export function columns(snapshot: Snapshot, filter: ChatFilter, range: ClosedRange, now: number): Column[] {
  const tasks = snapshot.tasks.filter((t) => matchesChat(t, filter))
  const out: Column[] = openStatuses.map((status) => {
    const list = tasks.filter((t) => t.status === status)
    // Questions oldest first, so the longest wait is on top; everything else newest first.
    list.sort((a, b) =>
      snoozed(a, now) !== snoozed(b, now)
        ? Number(snoozed(a, now)) - Number(snoozed(b, now))
        : status === 'needs_you'
          ? a.lastActivityAt - b.lastActivityAt
          : b.lastActivityAt - a.lastActivityAt,
    )
    return { status, tasks: list, hidden: 0 }
  })
  const start = rangeStart(range, now)
  const closed = tasks.filter((t) => isClosed(t.status))
  const shown = closed.filter((t) => start === null || (t.closedAt ?? t.lastActivityAt) >= start)
  shown.sort((a, b) => (b.closedAt ?? b.lastActivityAt) - (a.closedAt ?? a.lastActivityAt))
  out.push({ status: 'closed', tasks: shown, hidden: closed.length - shown.length })
  return out
}

export const snoozed = (task: Task, now: number) =>
  !isClosed(task.status) && task.snoozedUntil !== null && task.snoozedUntil > now

/** Sub-issue progress on a card, as Linear counts sub-issues: finished of all. */
export function progress(task: Task) {
  const total = task.workers.length
  const done = task.workers.filter((w) => w.state === 'completed').length
  const failed = task.workers.filter((w) => w.state === 'failed' || w.state === 'stopped' || w.neverStarted).length
  const live = task.workers.filter((w) => isLiveWorker(w.state)).length
  return { total, done, failed, live }
}

export type BlockerKind =
  | 'question'
  | 'wait'
  | 'snooze'
  | 'worker'
  | 'agent'
  | 'chat'
  | 'dependency'
  | 'gate'
  | 'human'
export interface Blocker {
  kind: BlockerKind
  /** Who or what the task waits on, short enough for a card. */
  text: string
  /** The worker it comes from, for a link in the details. */
  worker?: string
}

const waitsForPerson = (a: AgentRow) => a.state === 'blocked' || a.state === 'waiting'
function blockedAgents(node: WorkspaceNode | null, path: string[] = []): { where: string; agent: AgentRow }[] {
  if (!node) return []
  const here = [...path, node.name]
  return [
    ...node.agents.filter(waitsForPerson).map((agent) => ({ where: here.join(' › '), agent })),
    ...node.children.flatMap((c) => blockedAgents(c, here)),
  ]
}

/** A failed or stopped worker blocks until the bot reacts: no worker of the same title is newer,
 *  and no other worker started after it ended. */
function unanswered(w: Worker, all: Worker[]) {
  const ended = w.settledAt ?? w.startedAt ?? 0
  return !all.some(
    (o) => o !== w && ((o.title === w.title && (o.startedAt ?? 0) >= (w.startedAt ?? 0)) || (o.startedAt ?? 0) > ended),
  )
}

/** Everything that holds an open task back, most direct first. Closed tasks have none. */
export function blockers(task: Task, chatAgents: AgentRow[], now: number): Blocker[] {
  if (isClosed(task.status)) return []
  const out: Blocker[] = []
  if (task.status === 'needs_you')
    out.push({ kind: 'question', text: task.question?.gist ?? task.question?.text ?? 'Waiting for your answer' })
  if (task.wait) out.push({ kind: 'wait', text: task.wait.text })
  else if (task.status === 'waiting') out.push({ kind: 'wait', text: 'Waiting on something outside the bot' })
  if (snoozed(task, now)) out.push({ kind: 'snooze', text: new Date(task.snoozedUntil!).toISOString() })
  const chatAgent = task.chat && chatAgents.find((a) => a.chatId === task.chat!.id && waitsForPerson(a))
  if (chatAgent) out.push({ kind: 'chat', text: task.chat!.title })
  for (const w of task.workers) {
    if ((w.state === 'failed' || w.state === 'stopped' || w.neverStarted) && unanswered(w, task.workers))
      out.push({
        kind: 'worker',
        text: `${w.title}${w.reason ? ' — ' + w.reason : w.neverStarted ? ' — never started' : ''}`,
        worker: w.ref,
      })
    if (!isLiveWorker(w.state)) continue
    for (const { where } of blockedAgents(w.workspace)) out.push({ kind: 'agent', text: where, worker: w.ref })
    const o = w.orchestration
    if (!o) continue
    if (o.waitingOnHuman) out.push({ kind: 'human', text: w.title, worker: w.ref })
    for (const g of o.gates) out.push({ kind: 'gate', text: g.question, worker: w.ref })
    for (const d of o.deps)
      if (d.status !== 'completed' && d.status !== 'done') out.push({ kind: 'dependency', text: d.title, worker: w.ref })
  }
  return out
}

export function needsYou(snapshot: Snapshot) {
  return snapshot.tasks.filter((t) => t.status === 'needs_you')
}

/** `orca://bot/<botId>?botItem=<n>`: Orca opens the bot's page on that item, with its question and
 *  quick replies, on whichever connected computer owns the bot. */
export function itemLink(botId: string, number: number) {
  return `orca://bot/${encodeURIComponent(botId)}?botItem=${number}`
}
