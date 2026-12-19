// Parses `orca worktree ps`: the agents seen in each workspace, grouped as the board needs them.
import type { AgentRow, WorkspaceNode } from './model'
import { nested, obj, opt, rows, time } from './parse'

function agentRows(value: unknown): AgentRow[] {
  return rows(value).map((a) => ({
    state: opt(a.state) ?? 'done',
    title: opt(a.taskTitle) ?? opt(a.conversationName) ?? opt(a.displayName),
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

/** The bot a workspace belongs to, by the id the window and `workspace.readContext` use: the
 *  `worktree ps` row's id, or `identity:<key>` for a Git worktree that has one. */
export function workspaceOwner(value: unknown, workspaceId: string): { bot: string | null } | null {
  for (const w of rows(obj(value).worktrees)) {
    const key = opt(nested(w.identity).key)
    if (opt(w.worktreeId) === workspaceId || (key && 'identity:' + key === workspaceId))
      return { bot: opt(w.bot) } // A known workspace without a bot may use the default.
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

/** An agent seen by `orca worktree ps`, with what the Agents page shows of it. */
export interface LiveAgent {
  sessionId: string | null
  workspaceId: string
  workspaceName: string
  /** The bot the workspace is under, if any. */
  bot: string | null
  home: boolean
  title: string | null
  agent: string | null
  /** Orca's own word: working, blocked, waiting, done … */
  state: string
  /** `monitoring` when the agent is only watching something. */
  mode: string | null
  startedAt: number | null
  updatedAt: number | null
  tool: { name: string; input: string } | null
  said: string | null
  interrupted: boolean
  /** The main agent's outcome: success, cancellation, an error word. */
  outcome: string | null
  children: number
}

export interface LiveAgents {
  agents: LiveAgent[]
  truncated: boolean
}

/** Every agent of every workspace the answer lists. A subagent is counted in its parent's
 *  `children` and has no session or title of its own; a dispatched worker carries a
 *  `parentPaneKey` as well, but sits in its own workspace with its own session and task title. */
export function liveAgents(value: unknown): LiveAgents {
  const v = obj(value)
  const agents: LiveAgent[] = []
  for (const w of rows(v.worktrees)) {
    const workspaceId = opt(w.worktreeId)
    if (!workspaceId) continue
    for (const a of rows(w.agents)) {
      if (opt(a.parentPaneKey) && !opt(a.orcaSessionId) && !opt(a.taskTitle)) continue
      const main = nested(a.mainAgent)
      const activity = nested(a.activity)
      const mode = opt(a.workingMode) ?? (opt(activity.status) === 'monitoring' ? 'monitoring' : null)
      agents.push({
        sessionId: opt(a.orcaSessionId),
        workspaceId,
        workspaceName: opt(w.displayName) ?? workspaceId,
        bot: opt(w.bot),
        home: w.botHome === true,
        title: opt(a.conversationName) ?? opt(a.taskTitle) ?? opt(a.displayName),
        agent: opt(a.agentType),
        state: opt(a.state) ?? 'done',
        mode,
        startedAt: time(a.stateStartedAt),
        updatedAt: time(a.updatedAt),
        tool: opt(a.toolName) ? { name: opt(a.toolName)!, input: opt(a.toolInput) ?? '' } : null,
        said: opt(a.lastAssistantMessage),
        interrupted: a.interrupted === true || opt(activity.status) === 'interrupted',
        outcome: opt(main.outcome),
        children: Array.isArray(a.children) ? a.children.length : 0,
      })
    }
  }
  return { agents, truncated: v.truncated === true }
}

/** One row of `orca bot chats`. */
export interface ChatInfo {
  id: string
  title: string
  home: boolean
  lastActivityAt: number | null
  lastAsked: string | null
  lastSaid: string | null
}
export function chatInfos(value: unknown): ChatInfo[] {
  return rows(obj(value).chats).flatMap((c) => {
    const id = opt(c.id)
    if (!id || c.closed === true) return []
    return [
      {
        id,
        title: opt(c.title) ?? (c.home === true ? 'Home' : 'Chat'),
        home: c.home === true,
        lastActivityAt: time(c.lastActivityAt),
        lastAsked: opt(c.lastAsked),
        lastSaid: opt(c.lastSaid),
      },
    ]
  })
}
