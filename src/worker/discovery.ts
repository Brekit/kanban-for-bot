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
}

const HOSTS_TTL = 5 * 60_000
const ROSTER_TTL = 2 * 60_000

export function localLabel() {
  return hostname().replace(/\.local$/, '') || 'This computer'
}

/** The cause as part of a sentence: without its own final period. */
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, '')

export function discovery(run: Runner, log: (line: string) => void = () => undefined) {
  let hostsAt = 0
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
          return environments(v).map((e) => ({ key: e.id, label: e.name, args: ['--environment', e.id] }))
        })
        .catch((error: unknown) => {
          problems.set('environments', `orca environment list: ${message(error)}`)
          log(`discovery: orca environment list failed: ${message(error)}`)
          return []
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
        log(
          `discovery: ${host.label}: ${list.map((b) => (b.server ? `${b.name} (mirror of ${b.server.name})` : b.name)).join(', ') || 'no bots'}`,
        )
      },
      (error: unknown) => {
        rosters.delete(host.key)
        problems.set(host.key, `orca bot list on ${host.label}: ${message(error)}`)
        log(`discovery: orca bot list on ${host.label} failed: ${message(error)}`)
      },
    )
    rosters.set(host.key, { at: Date.now(), value })
    return value
  }
  /** Bots that live on each reachable host. A mirror of a paired server's bot counts only when
   *  that server's own roster did not list it, and is then routed by the mirror's `server.on`. */
  async function all(): Promise<FoundBot[]> {
    const list = await hosts()
    const rostersByHost = await Promise.all(
      list.map(async (host) => ({ host, bots: await bots(host).catch(() => []) })),
    )
    const found: FoundBot[] = []
    const seen = new Set<string>()
    // The same bot through two routes (a server pairing with itself): keep the first, local first.
    for (const { host, bots } of rostersByHost)
      for (const bot of bots) if (!bot.server && !seen.has(bot.id) && seen.add(bot.id)) found.push({ host, bot })
    for (const { bots } of rostersByHost)
      for (const bot of bots)
        if (bot.server?.on && !seen.has(bot.id) && seen.add(bot.id)) {
          const host = { key: bot.server.on, label: bot.server.name, args: ['--environment', bot.server.on] }
          log(`discovery: ${bot.name} lives on ${host.label}; reached with --environment ${host.key}`)
          found.push({ host, bot })
        }
    return found
  }
  async function find(botId: string, name?: string): Promise<FoundBot> {
    const list = await all()
    const hit = list.find((f) => f.bot.id === botId) ?? (name ? list.find((f) => f.bot.name === name) : undefined)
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
    problems.clear()
  }
  return { hosts, all, find, forget, problems: () => [...problems.values()] }
}
export type Discovery = ReturnType<typeof discovery>
