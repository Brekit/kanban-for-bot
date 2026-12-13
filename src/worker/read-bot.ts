// Reads one bot's board through the `orca` CLI: open and closed items, chats, workers' workspaces
// and, for live workers, their orchestration task, dependencies and decision gates. Read-only.
import { isClosed, isLiveWorker, type ClosedRange, type Snapshot, type Task } from '../core/model'
import { rangeStart } from '../core/board'
import {
  chats as parseChats,
  gates as parseGates,
  itemsPage,
  orchestrationOf,
  runTasks,
  trees as parseTrees,
  workerShow,
  workList,
  type WorkerShow,
} from '../core/normalize'
import type { Runner } from './cli'
import type { FoundBot } from './discovery'

const MAX_OPEN_PAGES = 10
const MAX_CLOSED_PAGES = 20
const MAX_LIVE_WORKERS = 16

/** Remembers a CLI answer for `ttl` ms; concurrent callers share one run. */
export function memo(run: Runner) {
  const hits = new Map<string, { at: number; ttl: number; value: Promise<unknown> }>()
  return (args: string[], ttl: number) => {
    const key = JSON.stringify(args)
    const hit = hits.get(key)
    if (hit && Date.now() - hit.at < hit.ttl) return hit.value
    const value = run(args)
    value.catch(() => hits.delete(key))
    hits.set(key, { at: Date.now(), ttl, value })
    if (hits.size > 400) for (const [k, v] of hits) if (Date.now() - v.at > v.ttl) hits.delete(k)
    return value
  }
}
export type Cached = ReturnType<typeof memo>

async function pages(
  read: Cached,
  base: string[],
  max: number,
  stop: (tasks: Task[]) => boolean,
): Promise<{ tasks: Task[]; more: boolean }> {
  const out: Task[] = []
  let cursor: string | null = null
  const seen = new Set<string>()
  for (let page = 0; page < max; page++) {
    const result = itemsPage(await read([...base, ...(cursor ? ['--cursor', cursor] : [])], 0))
    out.push(...result.tasks)
    cursor = result.next
    if (!cursor || seen.has(cursor) || stop(result.tasks)) return { tasks: out, more: !!cursor && stop(result.tasks) }
    seen.add(cursor)
  }
  return { tasks: out, more: !!cursor }
}

export async function readBot(
  read: Cached,
  found: FoundBot,
  range: ClosedRange,
  warn: (message: string) => void,
): Promise<Snapshot> {
  const { host, bot } = found
  const at = host.args
  const name = ['--bot', bot.name, ...at]
  const warnings: string[] = []
  const soft = <T>(p: Promise<T>, fallback: T, what: string) =>
    p.catch((error: unknown) => {
      const message = `${what}: ${error instanceof Error ? error.message : String(error)}`
      warnings.push(message)
      warn(message)
      return fallback
    })
  const start = rangeStart(range, Date.now())
  const [open, closed, chatList, work, treeData] = await Promise.all([
    pages(read, ['bot', 'item', 'list', ...name, '--limit', '100'], MAX_OPEN_PAGES, () => false),
    pages(
      read,
      ['bot', 'item', 'list', ...name, '--status', 'done,canceled', '--limit', '100'],
      MAX_CLOSED_PAGES,
      (t) =>
        // Newest change first: once a page reaches before the range, later pages hold nothing newer.
        start !== null && t.some((x) => x.lastActivityAt < start),
    ),
    soft(read(['bot', 'chats', ...name], 60_000).then(parseChats), [], 'orca bot chats'),
    soft(read(['bot', 'work', 'list', ...name], 0).then(workList), new Map(), 'orca bot work list'),
    soft(
      read(['worktree', 'ps', ...at], 15_000).then((v) => parseTrees(v, bot.name)),
      null,
      'orca worktree ps',
    ),
  ])
  const byNumber = new Map<number, Task>()
  for (const t of [...open.tasks, ...closed.tasks]) if (!byNumber.has(t.number)) byNumber.set(t.number, t)
  const tasks = [...byNumber.values()]

  // Workers: the workspace each runs in (and what it started), and live progress.
  for (const t of tasks)
    for (const w of t.workers) {
      const row = work.get(w.ref)
      if (row?.agent && !w.agent) w.agent = row.agent
      w.progress = row?.progress ?? null
      if (row?.workspace && treeData) w.workspace = treeData.byName.get(row.workspace) ?? null
    }

  // Orchestration facts only for live workers of open tasks: one worker-show each, one task and
  // gate list per run they belong to.
  const live = tasks
    .filter((t) => !isClosed(t.status))
    .flatMap((t) => t.workers.filter((w) => isLiveWorker(w.state)))
    .slice(0, MAX_LIVE_WORKERS)
  const shows = await Promise.all(
    live.map((w) =>
      read(['orchestration', 'worker-show', '--dispatch', w.ref, ...at], 30_000)
        .then(workerShow)
        .catch((): WorkerShow | null => null),
    ),
  )
  const runs = [...new Set(shows.flatMap((s) => (s?.runId ? [s.runId] : [])))].slice(0, 6)
  const runData = new Map(
    await Promise.all(
      runs.map(
        async (run) =>
          [
            run,
            {
              tasks: await read(['orchestration', 'task-list', '--run', run, '--full', ...at], 60_000)
                .then(runTasks)
                .catch(() => undefined),
              gates: await read(['orchestration', 'gate-list', '--run', run, ...at], 30_000)
                .then(parseGates)
                .catch(() => []),
            },
          ] as const,
      ),
    ),
  )
  live.forEach((w, index) => {
    const show = shows[index]
    if (!show) return
    const data = show.runId ? runData.get(show.runId) : undefined
    w.orchestration = orchestrationOf(show, data?.tasks, data?.gates ?? [])
    if (show.progress) w.progress = show.progress
    if (!w.workspace && show.workspace && treeData) w.workspace = treeData.byId.get(show.workspace) ?? null
  })

  return {
    bot: {
      id: bot.id,
      name: bot.name,
      hostKey: host.key,
      hostLabel: host.label,
      homePath: treeData?.homePath ?? null,
    },
    chats: chatList,
    tasks,
    chatAgents: treeData?.homeAgents ?? [],
    range,
    closedTruncated: closed.more && range === 'all',
    fetchedAt: Date.now(),
    warnings,
  }
}
