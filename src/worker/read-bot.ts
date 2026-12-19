// Reads one bot's board through the `orca` CLI: open and closed items, chats, workers' workspaces
// and, for live workers, their orchestration task, dependencies and decision gates. Read-only.
import { isClosed, isLiveWorker, type ClosedRange, type Snapshot, type Task } from '../core/model'
import { rangeStart } from '../core/board'
import { trees as parseTrees } from '../core/agents'
import {
  chats as parseChats,
  gates as parseGates,
  itemsPage,
  orchestrationOf,
  runTasks,
  workerShow,
  workList,
  type WorkerShow,
} from '../core/normalize'
import type { Runner } from './cli'
import type { FoundBot } from './discovery'

export const MAX_OPEN_PAGES = 10
const MAX_CLOSED_PAGES = 20
const MAX_LIVE_WORKERS = 16
export const MAX_CONCURRENT = 4

/** At most `max` runs of `orca` at once; the rest wait their turn, in order. */
export function limited(run: Runner, max = MAX_CONCURRENT): Runner {
  let active = 0
  const queue: (() => void)[] = []
  const release = () => {
    active--
    queue.shift()?.()
  }
  return async (args) => {
    if (active >= max) await new Promise<void>((resolve) => queue.push(resolve))
    active++
    try {
      return await run(args)
    } finally {
      release()
    }
  }
}

/** Remembers a CLI answer; a run still going is shared by whoever asks, and a finished one is
 *  reused by a caller whose `ttl` is longer than its age, counted from when it settled. A caller
 *  with ttl 0 always reads again, so a reader that wants fresh data is never served an entry that
 *  another reader stored with a longer time. No more than `MAX_CONCURRENT` runs go at once. */
export function memo(unlimited: Runner, run: Runner = limited(unlimited)) {
  // `run` is the limited runner: pass one built once per process to share its limit with other readers.
  const hits = new Map<string, { settledAt: number | null; value: Promise<unknown> }>()
  const read = (args: string[], ttl: number) => {
    const key = JSON.stringify(args)
    const hit = hits.get(key)
    if (hit && (hit.settledAt === null || Date.now() - hit.settledAt < ttl)) return hit.value
    const value = run(args)
    const entry = { settledAt: null as number | null, value }
    hits.set(key, entry)
    value.then(
      () => (entry.settledAt = Date.now()),
      () => {
        if (hits.get(key) === entry) hits.delete(key)
      },
    )
    if (hits.size > 400)
      for (const [k, v] of hits) if (v.settledAt !== null && Date.now() - v.settledAt > 60_000) hits.delete(k)
    return value
  }
  /** Forgets what was read for one bot (after an answer to it), so the next read is a fresh one. */
  const drop = (botId: string) => {
    for (const key of hits.keys()) if (key.includes(botId)) hits.delete(key)
  }
  return Object.assign(read, { drop })
}
export type Cached = ((args: string[], ttl: number) => Promise<unknown>) & { drop?: (botId: string) => void }

export interface ItemPages {
  tasks: Task[]
  /** The list goes on beyond the pages read. */
  more: boolean
  /** The CLI's own counts of the open items, from the first page, where it gave them. */
  counts: Record<string, number> | null
}
/** `skip` makes the read tolerant: an item that does not parse is left out and reported. */
export async function pages(
  read: Cached,
  base: string[],
  max: number,
  stop: (tasks: Task[]) => boolean,
  ttl = 0,
  skip?: (error: unknown) => void,
): Promise<ItemPages> {
  const out: Task[] = []
  let cursor: string | null = null
  let counts: Record<string, number> | null = null
  const seen = new Set<string>()
  for (let page = 0; page < max; page++) {
    const result = itemsPage(await read([...base, ...(cursor ? [`--cursor=${cursor}`] : [])], ttl), skip)
    if (page === 0) counts = result.counts
    out.push(...result.tasks)
    cursor = result.next
    if (!cursor || seen.has(cursor) || stop(result.tasks))
      return { tasks: out, more: !!cursor && stop(result.tasks), counts }
    seen.add(cursor)
  }
  return { tasks: out, more: !!cursor, counts }
}

export async function readBot(
  read: Cached,
  found: FoundBot,
  range: ClosedRange,
  warn: (message: string) => void,
): Promise<Snapshot> {
  const { host, bot } = found
  const at = host.args
  const name = [`--bot=${bot.name}`, ...at]
  const warnings: string[] = []
  const soft = <T>(p: Promise<T>, fallback: T, what: string) =>
    p.catch((error: unknown) => {
      // Orca's own message goes to the log; the page gets fixed words.
      warnings.push(`${what} could not be read`)
      warn(`${what}: ${error instanceof Error ? error.message : String(error)}`)
      return fallback
    })
  const start = rangeStart(range, Date.now())
  const [open, closed, chatList, work, treeData] = await Promise.all([
    pages(read, ['bot', 'item', 'list', ...name, '--limit=100'], MAX_OPEN_PAGES, () => false),
    pages(
      read,
      ['bot', 'item', 'list', ...name, '--status=done,canceled', '--limit=100'],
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
      read(['orchestration', 'worker-show', `--dispatch=${w.ref}`, ...at], 30_000)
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
              tasks: await read(['orchestration', 'task-list', `--run=${run}`, '--full', ...at], 60_000)
                .then(runTasks)
                .catch(() => undefined),
              gates: await read(['orchestration', 'gate-list', `--run=${run}`, ...at], 30_000)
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
