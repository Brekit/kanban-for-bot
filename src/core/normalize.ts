// Parses `orca … --json` results into the board model. Every reader tolerates missing optional
// fields (older hosts send fewer) and throws only when a required field is absent.
import type {
  AgentRow,
  Chat,
  ChatKind,
  Decision,
  Link,
  Orchestration,
  Question,
  Status,
  Task,
  Worker,
  WorkerState,
  WorkspaceNode,
} from './model'

export type Row = Record<string, unknown>
export function obj(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an object')
  return value as Row
}
export const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((v): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)) : []
const opt = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const time = (v: unknown) => num(v) ?? (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null)
const nested = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
function str(row: Row, key: string) {
  const v = row[key]
  if (typeof v !== 'string') throw Error('Missing string: ' + key)
  return v
}

const statusAliases: Record<string, Status> = {
  needs_you: 'needs_you',
  in_progress: 'in_progress',
  working: 'in_progress',
  waiting: 'waiting',
  planned: 'planned',
  done: 'done',
  canceled: 'canceled',
  cancelled: 'canceled',
}
export function status(value: unknown): Status {
  const s = typeof value === 'string' ? statusAliases[value] : undefined
  if (!s) throw Error('Unknown item status: ' + String(value))
  return s
}

const chatKind = (v: unknown): ChatKind => (v === 'home' || v === 'automation' ? v : 'chat')
export function chat(value: unknown): Chat | null {
  const c = nested(value)
  const id = opt(c.id)
  if (!id) return null
  const kind = chatKind(c.kind)
  return { id, kind, title: opt(c.title) ?? (kind === 'home' ? 'Home' : 'Chat') }
}

export function question(value: unknown): Question | null {
  const q = nested(value)
  const text = opt(q.text)
  if (!text) return null
  const decisions: Decision[] = rows(q.decisions).map((d) => ({
    question: opt(d.question) ?? '',
    replies: rows(d.replies).map((r) => ({
      label: opt(r.label) ?? opt(r.text) ?? '',
      ...(opt(r.detail) ? { detail: opt(r.detail)! } : {}),
      ...(r.recommended === true ? { recommended: true } : {}),
    })),
    ...(d.multi === true ? { multi: true } : {}),
  }))
  // Older hosts: a flat `options` list of strings or { label }.
  if (!decisions.length && Array.isArray(q.options) && q.options.length)
    decisions.push({
      question: '',
      replies: q.options.map((o) => ({ label: typeof o === 'string' ? o : (opt(nested(o).label) ?? '') })),
    })
  return { text, ...(opt(q.gist) ? { gist: opt(q.gist)! } : {}), decisions }
}

const workerStates: readonly WorkerState[] = ['working', 'completed', 'failed', 'stopped', 'unknown', 'missing']
function prOf(value: unknown): Worker['pr'] {
  const p = nested(value)
  if (p.shown !== true || !opt(p.url)) return null
  return { url: opt(p.url)!, number: num(p.number) ?? 0, state: opt(p.state) ?? 'open' }
}

/** One worker per follow-up chain (`latest ?? ref`), keeping the first link of each, as Orca does. */
export function workersOf(links: Row[]): Worker[] {
  const seen = new Set<string>()
  const out: Worker[] = []
  for (const l of links) {
    if (l.kind !== 'dispatch') continue
    const ref = opt(l.latest) ?? opt(l.ref)
    if (!ref || seen.has(ref)) continue
    seen.add(ref)
    const report = nested(l.report)
    const state = workerStates.find((s) => s === l.state) ?? 'unknown'
    out.push({
      ref,
      title: opt(l.title) ?? ref,
      state,
      agent: opt(l.agent),
      neverStarted: l.neverStarted === true,
      startedAt: time(l.startedAt),
      settledAt: time(l.settledAt),
      report: opt(report.subject) ? { subject: opt(report.subject)!, body: opt(report.body) } : null,
      reason: opt(l.reason),
      pr: prOf(l.pr),
      progress: null,
      workspace: null,
      orchestration: null,
    })
  }
  return out
}

function linksOf(links: Row[]): Link[] {
  const out: Link[] = []
  const seen = new Set<string>()
  for (const l of links) {
    const kind = l.kind
    if (kind !== 'url' && kind !== 'file' && kind !== 'automation' && kind !== 'pr') continue
    const ref = opt(l.ref)
    if (!ref || seen.has(kind + ref)) continue
    seen.add(kind + ref)
    out.push({
      kind,
      ref,
      label: opt(l.name) ?? opt(nested(l.issue).title) ?? opt(nested(l.pr).title),
      ...(kind === 'automation' ? { active: l.active === true } : {}),
    })
  }
  return out
}

export function task(value: unknown): Task {
  const i = obj(value)
  const number = num(i.number)
  if (number === null) throw Error('Missing number: number')
  const links = rows(i.links)
  const madeBy = nested(i.madeBy)
  const wait = nested(i.wait)
  return {
    number,
    uid: opt(i.uid) ?? String(number),
    title: str(i, 'title'),
    description: opt(i.description),
    doneMeans: opt(i.doneMeans),
    status: status(i.status),
    chat: chat(i.chat),
    madeBy: opt(madeBy.botId)
      ? { botId: opt(madeBy.botId)!, name: opt(madeBy.name), chatId: opt(madeBy.chatId) ?? '' }
      : null,
    question: question(i.question),
    wait: opt(wait.text) ? { text: opt(wait.text)!, at: time(wait.at) } : null,
    closeNote: opt(i.closeNote),
    snoozedUntil: time(i.snoozedUntil),
    lastActivityAt: time(i.lastActivityAt) ?? time(i.updatedAt) ?? 0,
    createdAt: time(i.createdAt) ?? 0,
    closedAt: time(i.closedAt),
    workers: workersOf(links),
    links: linksOf(links),
  }
}

export function itemsPage(value: unknown): { tasks: Task[]; next: string | null } {
  const v = obj(value)
  return { tasks: rows(v.items).map(task), next: opt(v.nextCursor) }
}

export interface RosterBot {
  id: string
  name: string
  /** Set when this roster only mirrors a bot that lives on a paired server: `on` is the
   *  selector `--environment` takes for that server (its name, or its id when names clash). */
  server: { on: string; name: string } | null
}
function mirrorOf(server: Record<string, unknown>): { on: string; name: string } {
  const on = opt(server.on) ?? opt(server.name) ?? ''
  return { on, name: opt(server.name) ?? on }
}
export function roster(value: unknown): RosterBot[] {
  return rows(obj(value).bots).map((b) => ({
    id: str(b, 'id'),
    name: str(b, 'name'),
    server: b.server ? mirrorOf(nested(b.server)) : null,
  }))
}

export function environments(value: unknown): { id: string; name: string }[] {
  return rows(obj(value).environments).map((e) => ({ id: str(e, 'id'), name: opt(e.name) ?? str(e, 'id') }))
}

export function chats(value: unknown): Chat[] {
  return rows(obj(value).chats).flatMap((c) => {
    const id = opt(c.id)
    if (!id || c.closed === true) return []
    const kind: ChatKind = c.home === true ? 'home' : opt(c.kind) === 'automation' ? 'automation' : 'chat'
    return [{ id, kind, title: opt(c.title) ?? (kind === 'home' ? 'Home' : 'Chat') }]
  })
}

/** `orca bot work list`: each dispatch's workspace name and live progress note. */
export interface WorkRow {
  workspace: string | null
  progress: string | null
  agent: string | null
}
export function workList(value: unknown): Map<string, WorkRow> {
  const out = new Map<string, WorkRow>()
  for (const w of rows(obj(value).items)) {
    const id = opt(w.dispatchId)
    if (id) out.set(id, { workspace: opt(w.workspace), progress: opt(w.progressNote), agent: opt(w.agent) })
  }
  return out
}

function agentRows(value: unknown): AgentRow[] {
  return rows(value).map((a) => ({
    state: opt(a.state) ?? 'done',
    title: opt(a.conversationName) ?? opt(a.taskTitle) ?? opt(a.displayName),
    chatId: opt(a.orcaSessionId),
    since: time(a.stateStartedAt),
  }))
}

/** `orca worktree ps`: the bot's home (path and chat agents) and its workspaces as a tree. */
export interface Trees {
  homePath: string | null
  homeAgents: AgentRow[]
  byName: Map<string, WorkspaceNode>
  byId: Map<string, WorkspaceNode>
}
export function trees(value: unknown, botName: string): Trees {
  const all = rows(obj(value).worktrees)
  const byId = new Map<string, WorkspaceNode>()
  const childIds = new Map<string, string[]>()
  let homePath: string | null = null
  let homeAgents: AgentRow[] = []
  for (const w of all) {
    const id = opt(w.worktreeId)
    if (!id) continue
    if (w.botHome === true && w.bot === botName) {
      homePath = opt(w.path)
      homeAgents = agentRows(w.agents)
      continue
    }
    byId.set(id, {
      id,
      name: opt(w.displayName) ?? id,
      branch: opt(w.branch)?.replace(/^refs\/heads\//, '') ?? null,
      agents: agentRows(w.agents),
      children: [],
    })
    childIds.set(
      id,
      Array.isArray(w.childWorktreeIds) ? w.childWorktreeIds.filter((c): c is string => typeof c === 'string') : [],
    )
  }
  for (const [id, kids] of childIds) {
    const node = byId.get(id)!
    node.children = kids.flatMap((k) => (byId.has(k) && k !== id ? [byId.get(k)!] : []))
  }
  const byName = new Map<string, WorkspaceNode>()
  for (const w of all) {
    const id = opt(w.worktreeId)
    const node = id ? byId.get(id) : undefined
    if (node && (w.bot === botName || !byName.has(node.name))) byName.set(node.name, node)
  }
  return { homePath, homeAgents, byName, byId }
}

/** Which bot a workspace path belongs to: its home, or a workspace "under bot …". */
/** The bot a workspace belongs to, by the id the window and `workspace.readContext` use: the
 *  `worktree ps` row's id, or `identity:<key>` for a Git worktree that has one. */
export function botOfWorkspace(value: unknown, workspaceId: string): { bot: string; home: boolean } | null {
  for (const w of rows(obj(value).worktrees)) {
    const key = opt(nested(w.identity).key)
    if ((opt(w.worktreeId) === workspaceId || (key && 'identity:' + key === workspaceId)) && opt(w.bot))
      return { bot: opt(w.bot)!, home: w.botHome === true }
  }
  return null
}
/** A bot's home workspace on the host that answered: its folder and its workspace id. */
export function homeRowOf(value: unknown, botName: string): { path: string; workspaceId: string } | null {
  for (const w of rows(obj(value).worktrees))
    if (w.botHome === true && w.bot === botName && opt(w.path) && opt(w.worktreeId)) {
      const key = opt(nested(w.identity).key)
      const id = opt(w.worktreeId)!
      return { path: opt(w.path)!, workspaceId: key && !id.startsWith('folder:') ? 'identity:' + key : id }
    }
  return null
}

export interface WorkerShow {
  taskId: string | null
  runId: string | null
  liveness: string | null
  activity: string | null
  progress: string | null
  workspace: string | null
  waitingOnHuman: boolean
}
export function workerShow(value: unknown): WorkerShow {
  const v = obj(value)
  const human = v.waitingOnHuman
  return {
    taskId: opt(v.taskId),
    runId: opt(v.runId),
    liveness: opt(v.liveness),
    activity: opt(v.activity),
    progress: opt(v.progress),
    workspace: opt(v.workspace),
    waitingOnHuman: human === true || human === 'yes' || human === 'true',
  }
}

export interface RunTask {
  id: string
  title: string
  status: string
  parent: string | null
  deps: string[]
}
export function runTasks(value: unknown): Map<string, RunTask> {
  const out = new Map<string, RunTask>()
  for (const t of rows(obj(value).tasks)) {
    const id = opt(t.id)
    if (!id) continue
    let deps: unknown = t.deps
    if (typeof deps === 'string') {
      try {
        deps = JSON.parse(deps)
      } catch {
        deps = []
      }
    }
    out.set(id, {
      id,
      title: opt(t.task_title) ?? opt(t.display_name) ?? opt(t.title) ?? id,
      status: opt(t.status) ?? 'pending',
      parent: opt(t.parent_id) ?? opt(t.parentId),
      deps: Array.isArray(deps) ? deps.filter((d): d is string => typeof d === 'string') : [],
    })
  }
  return out
}

export function gates(value: unknown): { id: string; taskId: string | null; question: string; status: string }[] {
  return rows(obj(value).gates).map((g) => ({
    id: opt(g.id) ?? '',
    taskId: opt(g.task_id) ?? opt(g.taskId),
    question: opt(g.question) ?? opt(g.title) ?? '',
    status: opt(g.status) ?? 'pending',
  }))
}

/** What the board needs from orchestration about one live worker. */
export function orchestrationOf(
  show: WorkerShow,
  tasks: Map<string, RunTask> | undefined,
  pending: ReturnType<typeof gates>,
): Orchestration {
  const task = show.taskId ? tasks?.get(show.taskId) : undefined
  const parent = task?.parent ? tasks?.get(task.parent) : undefined
  return {
    taskId: show.taskId,
    runId: show.runId,
    liveness: show.liveness,
    activity: show.activity,
    waitingOnHuman: show.waitingOnHuman,
    parent: task?.parent ? { id: task.parent, title: parent?.title ?? task.parent } : null,
    deps: (task?.deps ?? []).map((id) => {
      const dep = tasks?.get(id)
      return { id, title: dep?.title ?? id, status: dep?.status ?? 'unknown' }
    }),
    gates: pending
      .filter((g) => g.taskId === show.taskId && g.status === 'pending')
      .map((g) => ({ id: g.id, question: g.question })),
  }
}
