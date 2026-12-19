// Puts the answer module together with what the worker has: the settings, the bot lookup, the fresh
// read of a bot's waiting items, the sender terminal and the notices. The door and the plugin's tab
// both answer through what this returns.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Answers, Overview, OverviewContent } from '../core/overview'
import { answerer, questionDigest, type Entrance } from './answer'
import { answerLog, type AnswerLog } from './answer-log'
import { deliver, execOrca, sender, type SenderHost } from './answer-send'
import type { Runner } from './cli'
import type { Discovery } from './discovery'
import { MAX_OPEN_PAGES, pages, type Cached } from './read-bot'

export const HOURS = { min: 1, max: 72, standard: 12 }
export const answerHours = (value: unknown) => {
  const hours = Math.trunc(Number(value))
  return Number.isFinite(hours) ? Math.min(HOURS.max, Math.max(HOURS.min, hours)) : HOURS.standard
}

export interface AnswersOptions {
  orca: OrcaWorkerApi
  settings: () => Record<string, unknown>
  /** The plugin's `orca` runner and the cache the page reads through. */
  run: Runner
  read: Cached
  discovery: Discovery
  orcaPath: () => string
  log: (line: string) => void
  /** Where the journal is; the standard place unless a test says otherwise. */
  journal?: AnswerLog
}

/** The look at the question before sending is short: Orca that does not answer means "not sent", at once. */
export const READ_MS = 15_000
/** Orca's own side (which workspace is in front) answers at once, or not at all. */
const HOST_MS = 5_000
export function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(Error('Orca did not answer in time')), ms)))
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

const bare = (id: string) => id.replace(/^(folder|id|identity|path|name|branch|issue):/, '')
/** Whether a workspace id from `readContext` is one of `locals` (the ids `workspace.list` gives). */
export const isLocalId = (id: string, locals: string[]) => locals.some((l) => bare(l) === bare(id))

export function wireAnswers(o: AnswersOptions) {
  const journal = o.journal ?? answerLog()
  /** This computer's own workspaces: no host id, or the host named `local`. */
  const locals = async () => {
    const list = await within(HOST_MS, o.orca.host.call('workspace.list', {}))
    return (list?.workspaces ?? []).filter((w) => !w.hostId || w.hostId === 'local').map((w) => w.id)
  }
  const host: SenderHost = {
    // The workspace in front only when it is this computer's own: a terminal cannot be made in a paired
    // server's workspace from here, and trying it first costs two refusals.
    focused: async () => {
      const id = (await within(HOST_MS, o.orca.host.call('workspace.readContext', {})))?.workspaceId ?? null
      return id && isLocalId(id, await locals().catch(() => [])) ? id : null
    },
    local: locals,
  }
  const out = deliver(execOrca(o.orcaPath, o.log), sender(execOrca(o.orcaPath, o.log), host, o.log))
  const settings = () => ({ answers: o.settings().answers === true, answersText: o.settings().answersText === true })
  const send = answerer({
    settings,
    find: async (hostKey, botId) =>
      (await o.discovery.all()).find((f) => f.host.key === hostKey && f.bot.id === botId),
    // Straight from the CLI, never from a cache: what the owner answers is what Orca says now.
    waiting: async (found) =>
      (
        await within(
          READ_MS,
          pages(
            (args) => o.run(args),
            ['bot', 'item', 'list', `--bot=${found.bot.id}`, ...found.host.args, '--status=needs_you', '--limit=100'],
            MAX_OPEN_PAGES,
            () => false,
          ),
        )
      ).tasks,
    deliver: out,
    log: journal,
    changed: (found) => o.read.drop?.(found.bot.id),
    notify: (text) => void o.orca.host.call('notifications.show', { title: 'Kanban for Bot', body: text }).catch(() => undefined),
    say: o.log,
  })
  /** Read the receipt for the exact computer, bot, item and question, independently of journal rotation. */
  const mark = async (content: OverviewContent): Promise<OverviewContent> => ({
    ...content,
    bots: await Promise.all(content.bots.map(async (bot) => ({
      ...bot,
      needs: await Promise.all(bot.needs.map(async (need) => {
        if (!need.question?.eventId) return need
        const eventId = need.question.eventId
        const question = { ...need.question, digest: questionDigest(need.question) }
        const receipt = await journal.receipt({ hostKey: bot.hostKey, botId: bot.id, uid: need.uid, eventId })
        return { ...need, question, ...(receipt ? { answered: { eventId, ...receipt } } : {}) }
      })),
    }))),
  })
  /** What the page may do with questions, for the overview it is given. */
  const mode = (demo: boolean): Answers =>
    demo
      ? { mode: 'off', why: 'demo' }
      : !settings().answers
        ? { mode: 'off', why: 'setting' }
        : { mode: settings().answersText ? 'text' : 'choices' }
  return { settings, send, mark, journal, mode }
}
export type { Entrance, Overview }
