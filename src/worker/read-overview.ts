// Reads what the Agents page shows, for every bot at once, cheaply: three cache tiers (agents 4 s,
// items 10 s, bots, chats and workers' workspaces 30 s), one read shared by every viewer, and the
// four-at-once limit of `memo`. A bot that cannot be read does not fail the others.
import { createHash } from 'node:crypto'
import { chatInfos, liveAgents, type LiveAgent } from '../core/agents'
import { workList } from '../core/normalize'
import {
  buildOverview,
  type Answers,
  type BotData,
  type BotInput,
  type Overview,
  type OverviewContent,
} from '../core/overview'
import type { FoundBot } from './discovery'
import { MAX_OPEN_PAGES, pages, type Cached } from './read-bot'

export const AGENTS_TTL = 4_000
export const ITEMS_TTL = 10_000
export const SLOW_TTL = 30_000
/** Concurrent callers within this time get the same computed answer. */
const SHARE_MS = 1_000
/** What one bot's or one computer's reads may take before the page is answered without them. */
export const DEADLINE_MS = 6_000
/** A read that failed or ran out of time is not tried again for this long (about one polling step). */
export const RETRY_MS = 5_000

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The promise's value, or a rejection after `ms`; the read itself goes on and stays shared. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Timed out')), ms)
    timer.unref?.()
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e: unknown) => (clearTimeout(timer), reject(e instanceof Error ? e : Error(String(e)))),
    )
  })
}

type Ps = { agents: LiveAgent[]; truncated: boolean }
const COUNTS = ['needs_you', 'in_progress', 'waiting', 'planned'] as const

export function overviewReader(
  read: Cached,
  log: (line: string) => void,
  options: { deadlineMs?: number; retryMs?: number } = {},
) {
  const deadline = options.deadlineMs ?? DEADLINE_MS
  const retry = options.retryMs ?? RETRY_MS
  const lastOk = new Map<string, number>()
  /** What each bot's last good read said: kept on screen while a newer read fails or runs out of time. */
  const lastData = new Map<string, BotData>()
  /** The last good `worktree ps` of each computer, kept for when a later one fails. */
  const lastPs = new Map<string, { at: number; value: Ps }>()
  const failedUntil = new Map<string, number>()
  let shared: { at: number; key: string; value: Promise<OverviewContent> } | null = null

  const failed = (key: string) => (failedUntil.get(key) ?? 0) > Date.now()
  const fail = (key: string) => failedUntil.set(key, Date.now() + retry)

  async function compute(found: FoundBot[]): Promise<OverviewContent> {
    // One `worktree ps` per computer, however many bots live there. Null: it did not answer.
    const hosts = new Map(found.filter((f) => !f.offline).map((f) => [f.host.key, f.host.args]))
    const ps = new Map<string, Promise<Ps | null>>()
    for (const [key, args] of hosts)
      ps.set(
        key,
        failed('ps ' + key)
          ? Promise.resolve(null)
          : within(read(['worktree', 'ps', '--since=24h', ...args], AGENTS_TTL).then(liveAgents), deadline).then(
              (value) => {
                lastPs.set(key, { at: Date.now(), value })
                return value
              },
              (error: unknown) => {
                fail('ps ' + key)
                log(`overview: worktree ps failed: ${reason(error)}`)
                return null
              },
            ),
      )
    const inputs: BotInput[] = await Promise.all(
      found.map(async ({ host, bot, offline }): Promise<BotInput> => {
        const ref = {
          id: bot.id,
          hostKey: host.key,
          hostLabel: host.label,
          name: bot.name,
          agent: bot.agent,
          paused: bot.paused,
          specialty: bot.specialty,
        }
        const key = JSON.stringify([host.key, bot.id])
        const unreadable = (): BotInput => ({
          ref,
          data: null,
          ...(lastData.has(key) ? { last: lastData.get(key)! } : {}),
          error: 'unreadable',
          ...(lastOk.has(key) || offline?.lastOkAt ? { lastOkAt: lastOk.get(key) ?? offline?.lastOkAt } : {}),
        })
        if (offline || failed('bot ' + key)) return unreadable()
        const at = host.args
        const name = `--bot=${bot.name}`
        let skipped = false
        const soft = <T>(p: Promise<T>, fallback: T, what: string) =>
          within(p, deadline).catch((error: unknown) => {
            log(`overview: ${what} of ${bot.name} failed: ${reason(error)}`)
            return fallback
          })
        try {
          const [items, chats, work, agents] = await Promise.all([
            // The items are the part that must be read: without them there is no board to show.
            within(
              pages(
                read,
                ['bot', 'item', 'list', name, '--limit=100', ...at],
                MAX_OPEN_PAGES,
                () => false,
                ITEMS_TTL,
                (e) => {
                  skipped = true
                  log(`overview: an item of ${bot.name} was left out: ${reason(e)}`)
                },
              ),
              deadline,
            ),
            soft(read(['bot', 'chats', name, ...at], SLOW_TTL).then(chatInfos), [], 'chats'),
            soft(read(['bot', 'work', 'list', name, ...at], SLOW_TTL).then(workList), new Map(), 'work list'),
            ps.get(host.key)!,
          ])
          lastOk.set(key, Date.now())
          const before = lastPs.get(host.key)
          const live = agents ?? before?.value ?? { agents: [], truncated: false }
          const counts = Object.fromEntries(
            COUNTS.flatMap((k) => (items.counts?.[k] !== undefined ? [[k, items.counts[k]!]] : [])),
          )
          const data: BotData = {
            tasks: items.tasks,
            chats,
            work,
            agents: live.agents,
            truncated: live.truncated,
            more: items.more,
            skipped,
            counts,
            ...(agents ? {} : { live: { ok: false as const, ...(before ? { lastOkAt: before.at } : {}) } }),
          }
          lastData.set(key, data)
          return { ref, data }
        } catch (error) {
          fail('bot ' + key)
          log(`overview: reading ${bot.name} failed: ${reason(error)}`)
          return unreadable()
        }
      }),
    )
    // Agents in workspaces that belong to no bot are only counted.
    let others = 0
    for (const [key, p] of ps) others += ((await p) ?? lastPs.get(key)?.value)?.agents.filter((a) => !a.bot).length ?? 0
    return buildOverview(inputs, others, Date.now())
  }

  return (found: FoundBot[]): Promise<OverviewContent> => {
    const key = JSON.stringify(found.map((f) => [f.host.key, f.bot.id, !!f.offline]))
    if (shared && shared.key === key && Date.now() - shared.at < SHARE_MS) return shared.value
    const value = compute(found)
    shared = { at: Date.now(), key, value }
    value.catch(() => (shared = null))
    return value
  }
}

/** The content with its hash (without the clock), the server's clock, and what answering allows. */
export function finishOverview(
  content: OverviewContent,
  o: { version: string; answers: Answers; since?: string | null; now?: number; poll?: number; dataAt?: number },
): Overview {
  const rev = createHash('sha1').update(JSON.stringify(content)).digest('hex')
  const base = {
    version: o.version,
    rev,
    at: o.now ?? Date.now(),
    answers: o.answers,
    ...(o.poll ? { poll: o.poll } : {}),
    ...(o.dataAt ? { dataAt: o.dataAt } : {}),
  }
  return o.since && o.since === rev ? { ...base, bots: [], others: 0, unchanged: true } : { ...base, ...content }
}
