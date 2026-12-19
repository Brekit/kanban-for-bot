// Finds a bot by id on this computer or on a paired Orca server, the way
// guilatrova/bot-kanban-board (MIT) discovered computers, cut down to what one bot's board needs.
//
// Two routes to a paired server's bots, because either can be missing on a given client:
// - `orca environment list`, then `orca bot list --environment <id>` on each;
// - this computer's own `orca bot list`, which mirrors each paired server's bots with
//   `server.on`, the selector `--environment` takes for that server.
// Nothing here fails silently: every refused read is logged and kept for the error text.
import { hostname } from 'node:os'
import { environments, roster, type RosterBot } from '../core/normalize'
import type { Runner } from './cli'

export interface Host {
  key: string
  label: string
  /** Extra CLI args that route a command to this host. */
  args: string[]
}
export interface FoundBot {
  host: Host
  bot: RosterBot
  /** Set on a bot taken from the last roster of a computer that does not answer now. */
  offline?: { lastOkAt?: number }
}

/** Qualify duplicate names with display labels only. A CLI key or path is never a display label. */
export function computerLabels(bots: FoundBot[]) {
  const hosts = new Map<string, Set<string>>()
  for (const { bot, host } of bots) {
    const keys = hosts.get(bot.name) ?? new Set<string>()
    hosts.set(bot.name, keys.add(host.key))
  }
  return ({ bot, host }: FoundBot) => {
    const label = host.label.trim()
    return (hosts.get(bot.name)?.size ?? 0) > 1 && label && label !== host.key && !/[\\/]/.test(label) ? label : ''
  }
}

const HOSTS_TTL = 5 * 60_000
const ROSTER_TTL = 2 * 60_000
/** How long a computer's roster may take before the others are used without it, and how long a
 *  failed one is left alone. */
const ROSTER_DEADLINE = 6_000
const ROSTER_RETRY = 5_000

/** The value, or a rejection after `ms`; the read itself goes on. */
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

export function localLabel() {
  return hostname().replace(/\.local$/, '') || 'This computer'
}

/** The cause as part of a sentence: without its own final period. */
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, '')

export function discovery(run: Runner, log: (line: string) => void = () => undefined, deadlineMs = ROSTER_DEADLINE) {
  let hostsAt = 0
  let lastHosts: Host[] = []
  /** The last roster each computer answered, kept for when it stops answering. */
  const lastRoster = new Map<string, { at: number; bots: RosterBot[] }>()
  const rosterFailed = new Map<string, number>()
  let hostList: Promise<Host[]> | null = null
  const rosters = new Map<string, { at: number; value: Promise<RosterBot[]> }>()
  /** What the last look around could not read, by host; quoted when a bot is not found. */
  const problems = new Map<string, string>()

  function hosts(): Promise<Host[]> {
    if (!hostList || Date.now() - hostsAt > HOSTS_TTL) {
      hostsAt = Date.now()
      hostList = run(['environment', 'list'])
        .then((v) => {
          problems.delete('environments')
          for (const host of lastHosts)
            if (!environments(v).some((e) => e.id === host.key)) problems.delete(host.key)
          return (lastHosts = environments(v).map((e) => ({
            key: e.id,
            label: e.name,
            args: [`--environment=${e.id}`],
          })))
        })
        .catch((error: unknown) => {
          hostsAt = Date.now() - HOSTS_TTL + ROSTER_RETRY
          problems.set('environments', `orca environment list: ${message(error)}`)
          log(`discovery: orca environment list failed: ${message(error)}`)
          return lastHosts
        })
        .then((remote) => {
          const list = [{ key: 'local', label: localLabel(), args: [] }, ...remote]
          log(`discovery: hosts ${list.map((h) => `${h.label} [${h.args.join(' ') || 'local'}]`).join(', ')}`)
          return list
        })
    }
    return hostList
  }
  function bots(host: Host): Promise<RosterBot[]> {
    const hit = rosters.get(host.key)
    if (hit && Date.now() - hit.at < ROSTER_TTL) return hit.value
    const value = run(['bot', 'list', ...host.args]).then(roster)
    value.then(
      (list) => {
        problems.delete(host.key)
        rosterFailed.delete(host.key)
        lastRoster.set(host.key, { at: Date.now(), bots: list })
        log(
          `discovery: ${host.label}: ${list.map((b) => (b.server ? `${b.name} (mirror of ${b.server.name})` : b.name)).join(', ') || 'no bots'}`,
        )
      },
      (error: unknown) => {
        rosters.delete(host.key)
        rosterFailed.set(host.key, Date.now() + ROSTER_RETRY)
        problems.set(host.key, `orca bot list on ${host.label}: ${message(error)}`)
        log(`discovery: orca bot list on ${host.label} failed: ${message(error)}`)
      },
    )
    rosters.set(host.key, { at: Date.now(), value })
    return value
  }
  /** Bots that live on each reachable host. A mirror of a paired server's bot counts only when
   *  that server's own roster did not list it, and is then routed by the mirror's `server.on`.
   *  With `keep`, a computer that does not answer (in time) contributes the bots of its last good
   *  roster, marked `offline`; a computer's slow roster never holds the others back. */
  async function all(keep = false): Promise<FoundBot[]> {
    const list = await hosts()
    const rostersByHost = await Promise.all(
      list.map(async (host) => {
        const known = lastRoster.get(host.key)
        const offline = () => ({ host, bots: known?.bots ?? [], offline: known ? { lastOkAt: known.at } : undefined })
        if (keep && (rosterFailed.get(host.key) ?? 0) > Date.now()) return offline()
        try {
          return { host, bots: await (keep ? within(bots(host), deadlineMs) : bots(host)), offline: undefined }
        } catch (error) {
          if (keep) {
            rosterFailed.set(host.key, Date.now() + ROSTER_RETRY)
            problems.set(host.key, `orca bot list on ${host.label}: ${message(error)}`)
            return offline()
          }
          return { host, bots: [] as RosterBot[], offline: undefined }
        }
      }),
    )
    const found: FoundBot[] = []
    const seen = new Set<string>()
    // The same bot through two routes (a server pairing with itself): keep the first, local first.
    const stale = (o: { lastOkAt?: number } | undefined) => (o ? { offline: o } : {})
    for (const { host, bots, offline } of rostersByHost)
      for (const bot of bots)
        if (!bot.server && !seen.has(bot.id) && seen.add(bot.id)) found.push({ host, bot, ...stale(offline) })
    for (const { bots, offline } of rostersByHost)
      for (const bot of bots)
        if (bot.server?.on && !seen.has(bot.id) && seen.add(bot.id)) {
          const host = { key: bot.server.on, label: bot.server.name, args: [`--environment=${bot.server.on}`] }
          log(`discovery: ${bot.name} lives on ${host.label}; reached through its server`)
          found.push({ host, bot, ...stale(offline) })
        }
    return found
  }
  async function find(botId: string, name?: string): Promise<FoundBot> {
    const list = await all()
    const hit = botId ? list.find((f) => f.bot.id === botId) : list.find((f) => f.bot.name === name)
    if (hit) {
      log(`discovery: ${hit.bot.name} is on ${hit.host.label} [${hit.host.args.join(' ') || 'local'}]`)
      return hit
    }
    const listed = list.map((f) => `${f.bot.name} on ${f.host.label}`).join(', ') || 'none'
    const why = [...problems.values()].join('; ')
    throw Error(
      `Bot ${name ?? botId} was not found on this computer or a paired Orca server. Bots found: ${listed}.` +
        (why ? ` Could not read: ${why}.` : '') +
        ' Check that the server that hosts the bot is paired and connected in Orca.',
    )
  }
  /** Makes the next look read everything again: a bot made a moment ago, a server paired anew. */
  function forget() {
    hostList = null
    rosters.clear()
    rosterFailed.clear()
    problems.clear()
  }
  return { hosts, all, find, forget, problems: () => [...problems.values()] }
}
export type Discovery = ReturnType<typeof discovery>
