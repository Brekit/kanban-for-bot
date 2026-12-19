// The board's own shapes: what the worker reads from the `orca` CLI, cut down to what one bot's
// board shows. Field meanings follow Orca's `BotItem` (src/shared/bots/bot-items.ts upstream).

export const openStatuses = ['needs_you', 'in_progress', 'waiting', 'planned'] as const
export type OpenStatus = (typeof openStatuses)[number]
export type Status = OpenStatus | 'done' | 'canceled'
export const isClosed = (status: Status) => status === 'done' || status === 'canceled'

export type ChatKind = 'home' | 'chat' | 'automation'
export interface Chat {
  id: string
  kind: ChatKind
  title: string
}

/** One reply the bot offered with its question (`--option`). */
export interface Reply {
  label: string
  detail?: string
  recommended?: boolean
}
export interface Decision {
  question: string
  replies: Reply[]
  multi?: boolean
}
export interface Question {
  /** The id of the event that asked it: what an answer must name. Null when Orca does not say. */
  eventId: string | null
  /** Images attached to the question; the board never loads them. */
  images?: number
  text: string
  gist?: string
  decisions: Decision[]
}

export type WorkerState = 'working' | 'completed' | 'failed' | 'stopped' | 'unknown' | 'missing'
export const isLiveWorker = (state: WorkerState) => state === 'working' || state === 'unknown'

/** An agent seen in a workspace (`orca worktree ps`): blocked and waiting both need a person. */
export interface AgentRow {
  state: 'working' | 'blocked' | 'waiting' | 'done' | string
  title: string | null
  chatId: string | null
  since: number | null
}

/** A workspace a worker runs in, and the workspaces it started under it. */
export interface WorkspaceNode {
  id: string
  name: string
  branch: string | null
  agents: AgentRow[]
  children: WorkspaceNode[]
}

/** Orchestration facts about a live worker (`orca orchestration worker-show/task-list/gate-list`). */
export interface Orchestration {
  taskId: string | null
  runId: string | null
  liveness: string | null
  activity: string | null
  waitingOnHuman: boolean
  parent: { id: string; title: string } | null
  deps: { id: string; title: string; status: string }[]
  gates: { id: string; question: string }[]
}

/** A worker the bot dispatched for an item: one per follow-up chain, as Orca's own item view shows. */
export interface Worker {
  ref: string
  title: string
  state: WorkerState
  agent: string | null
  neverStarted: boolean
  startedAt: number | null
  settledAt: number | null
  report: { subject: string; body: string | null } | null
  reason: string | null
  pr: { url: string; number: number; state: string } | null
  progress: string | null
  workspace: WorkspaceNode | null
  orchestration: Orchestration | null
}

export type LinkKind = 'url' | 'file' | 'automation' | 'pr'
export interface Link {
  kind: LinkKind
  ref: string
  label: string | null
  active?: boolean
}

export interface Task {
  number: number
  uid: string
  /** Orca's revision of the item and the id of its latest event: what an answer must name. */
  version: number
  lastEventId: string | null
  title: string
  description: string | null
  doneMeans: string | null
  status: Status
  chat: Chat | null
  madeBy: { botId: string; name: string | null; chatId: string } | null
  question: Question | null
  wait: { text: string; at: number | null } | null
  closeNote: string | null
  snoozedUntil: number | null
  lastActivityAt: number
  createdAt: number
  closedAt: number | null
  workers: Worker[]
  links: Link[]
}

export interface BotRef {
  id: string
  name: string
  /** `local`, or the saved environment id the worker reaches the bot through. */
  hostKey: string
  hostLabel: string
  homePath: string | null
}

export type ClosedRange = 'today' | 'week' | 'all'

export interface Snapshot {
  bot: BotRef
  chats: Chat[]
  tasks: Task[]
  /** The bot's own chat sessions in its home, by chat id: a blocked one waits for a person. */
  chatAgents: AgentRow[]
  range: ClosedRange
  /** Closed items the CLI holds beyond the pages read for this range. */
  closedTruncated: boolean
  fetchedAt: number
  warnings: string[]
  demo?: boolean
}
