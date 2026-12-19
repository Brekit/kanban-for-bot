// Answering a bot's question: the one module both the loopback door and the plugin's tab call.
// It is checks 9 to 22 of the list in the README: the setting, the rates, the body, the repeated
// request, the mode, the words, the bot, one answer at a time, a fresh read of the question, the
// message (written here from that read), the journal, the hand-over, the outcome, the notice.
//
// A refusal stops everything after it, says one fixed code and text, and never repeats what was sent
// or what Orca printed.
import { createHash } from 'node:crypto'
import {
  cleanText,
  messageOf,
  parseAnswer,
  pick,
  SUBJECT,
  type AnswerReply,
  type AnswerRequest,
  type RefusalCode,
} from '../core/answer'
import { needQuestion, type NeedQuestion } from '../core/overview'
import type { Task } from '../core/model'
import { type AnswerLog, type Entry, type Pending } from './answer-log'
import type { Deliver } from './answer-send'
import type { FoundBot } from './discovery'

export interface Entrance {
  allowed?: () => boolean
  entry: 'local' | 'tab'
  /** First 8 hex characters of the session's hash (`tab` for the plugin's tab). */
  session: string
  remote: string
  agent: string
}
export interface AnswerDeps {
  settings(): { answers: boolean; answersText: boolean }
  /** The bot by id on the named computer, never by name. */
  find(hostKey: string, botId: string): Promise<FoundBot | undefined>
  /** The bot's items that wait for the owner, read now (not from any cache). */
  waiting(found: FoundBot): Promise<Task[]>
  deliver: Deliver
  log: AnswerLog
  /** Lets go of what was cached about this bot. */
  changed(found: FoundBot): void
  notify(text: string): void
  say(line: string): void
  now?: () => number
}

const TEXT: Record<RefusalCode, string> = {
  bad_request: 'The answer is not valid. Nothing was sent.',
  no_session: 'Answers are blocked. Open a new answering session from Orca.',
  origin: 'Cross-origin request.',
  host: 'Unknown host name.',
  answers_off: 'Answering from the board is switched off in the plugin settings. Nothing was sent.',
  read_only_session: 'This page is read-only. Open a new answering session from Orca.',
  text_off: 'Answering in your own words is switched off in the plugin settings. Nothing was sent.',
  demo: 'Demo: nothing is sent.',
  no_such_bot: 'The plugin cannot find that bot. Nothing was sent.',
  no_such_item: 'The plugin cannot find that task. Nothing was sent.',
  not_waiting: 'The task no longer waits for you. Nothing was sent.',
  question_changed: 'The bot changed its question. Nothing was sent.',
  reply_changed: 'The bot changed its choices. Nothing was sent.',
  duplicate: 'An answer for this question was sent or is awaiting confirmation. Nothing more was sent.',
  busy: 'Another answer for this task is on its way. Nothing was sent.',
  rate_limited: 'Too many answers in a row. Wait a moment.',
  not_sent: 'Not sent. Orca did not take the message, so nothing reached the bot.',
  no_workspace: 'Open a workspace in Orca first: the plugin needs one to send from. Nothing was sent.',
}
export const STATUS: Record<RefusalCode, number> = {
  bad_request: 400,
  no_session: 401,
  origin: 403,
  host: 403,
  answers_off: 403,
  read_only_session: 403,
  text_off: 403,
  demo: 403,
  no_such_bot: 404,
  no_such_item: 404,
  not_waiting: 409,
  question_changed: 409,
  reply_changed: 409,
  duplicate: 409,
  busy: 409,
  rate_limited: 429,
  not_sent: 502,
  no_workspace: 502,
}
export const refuse = (code: RefusalCode, extra: Partial<Extract<AnswerReply['body'], { outcome: 'refused' }>> = {}): AnswerReply => ({
  status: STATUS[code],
  body: { outcome: 'refused', code, message: TEXT[code], ...extra },
})
const UNKNOWN_TEXT = 'Not confirmed. The answer may or may not have reached the bot. Look at the task in Orca before answering again.'

export const RATES = { sessionMinute: 6, sessionHour: 60, allMinute: 20 }
const REMEMBER = 200

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const questionDigest = (q: NeedQuestion) => digest([
  q.eventId, q.gist, q.text, q.images,
  q.decisions.map((d) => [d.question, d.multi, d.replies.map((r) => [r.label, r.detail, r.recommended])]),
])
interface Stored {
  signature: string
  reply: Promise<AnswerReply>
  /** What a repeat of an unconfirmed send needs: the same message, and Orca's id of the request. */
  /** Set once the attempt has its own line in the journal. */
  logged?: boolean
  retry?: { base: Pending; body: string; server: string | null; orcaRequestId: string | null }
}

export function answerer(d: AnswerDeps) {
  const now = d.now ?? Date.now
  const seen = new Map<string, Stored>()
  const locks = new Set<string>()
  const stamps = { all: [] as number[], sessions: new Map<string, number[]>() }

  /** Check 10: how many answers, counted when they arrive. Null when allowed, else the wait in seconds. */
  function limited(session: string): number | null {
    const at = now()
    const mine = (stamps.sessions.get(session) ?? []).filter((t) => t > at - 3_600_000)
    stamps.all = stamps.all.filter((t) => t > at - 60_000)
    const minute = mine.filter((t) => t > at - 60_000)
    const wait =
      minute.length >= RATES.sessionMinute
        ? 60_000 - (at - minute[0]!)
        : mine.length >= RATES.sessionHour
          ? 3_600_000 - (at - mine[0]!)
          : stamps.all.length >= RATES.allMinute
            ? 60_000 - (at - stamps.all[0]!)
            : 0
    if (wait > 0) return Math.max(1, Math.ceil(wait / 1000))
    mine.push(at)
    stamps.all.push(at)
    stamps.sessions.set(session, mine)
    return null
  }

  const allowed = (who: Entrance, req: AnswerRequest) => () => {
    const s = d.settings()
    return s.answers && (req.text === undefined || s.answersText) && (who.allowed?.() ?? true)
  }
  async function confirmed(base: Pending, orcaRequestId: string | null) {
    const at = now()
    await d.log.confirm(base, at).catch(() => d.say('answer: receipt could not be updated'))
    await d.log.append({ ...base, at, outcome: 'sent', ms: at - base.at, orcaRequestId })
      .catch(() => d.say('answer: the journal could not be written'))
  }
  async function perform(req: AnswerRequest, text: string | null, who: Entrance, store: Stored): Promise<AnswerReply> {
    const started = now()
    if (req.botId.startsWith('demo-') || req.item.uid.startsWith('demo-')) return refuse('demo')
    const found = await d.find(req.hostKey, req.botId).catch(() => undefined)
    if (!found) return refuse('no_such_bot')
    const key = JSON.stringify([found.host.key, found.bot.id, req.item.uid, req.question.eventId])
    if (locks.has(key)) return refuse('busy')
    locks.add(key)
    try {
      let tasks: Task[]
      try {
        tasks = await d.waiting(found)
      } catch {
        d.say('answer: reading the question failed')
        return refuse('not_sent')
      }
      const task = tasks.find((t) => t.number === req.item.number)
      if (!task) return refuse('not_waiting')
      if (task.uid !== req.item.uid) return refuse('no_such_item')
      const current = { status: task.status, question: task.question ? needQuestion(task.question) : null }
      if (task.status !== 'needs_you') return refuse('not_waiting', { current })
      const question: NeedQuestion | null = current.question
      if (!question) return refuse('question_changed', { current })
      const picked = pick(question, req)
      if (!picked.ok) return refuse(picked.code, { current })
      if (req.question.digest !== questionDigest(question)) return refuse('question_changed', { current })
      if (text === null && question.decisions.length === 0) return refuse('bad_request', { current })
      const body = text === null ? messageOf(task.number, { picked: picked.picked }) : messageOf(task.number, { text })
      const sha = createHash('sha256').update(body).digest('hex')
      const eventId = question.eventId ?? ''

      const base = {
        at: started,
        requestId: req.requestId,
        session: who.session,
        entry: who.entry,
        remote: who.remote,
        agent: who.agent.slice(0, 120),
        hostKey: found.host.key,
        botId: found.bot.id,
        number: task.number,
        uid: task.uid,
        eventId,
        version: task.version,
        mode: text === null ? ('choices' as const) : ('text' as const),
        picked: (req.choices ?? []).map((c) => `${c.decision}:${c.reply}`).join(','),
        textLength: text === null ? 0 : text.length,
        contentSha256: sha,
      }
      if (!await d.log.claim(base, started)) return refuse('duplicate', { current })
      try {
        store.logged = true
        await d.log.append({ ...base, outcome: 'pending', ms: 0, orcaRequestId: null } satisfies Entry)
      } catch {
        await d.log.release(base)
        // Nothing may be sent that cannot be written down first.
        d.say('answer: the journal could not be written')
        return refuse('not_sent')
      }
      const server = found.host.args.map((a) => /^--environment=(.+)$/.exec(a)?.[1]).find(Boolean) ?? null
      const delivery = { botId: found.bot.id, item: task.number, subject: SUBJECT(task.number), body, server }
      const ok = allowed(who, req)
      const result = ok()
        ? await d.deliver(delivery, ok).catch(() => ({ kind: 'unknown' as const, orcaRequestId: null }))
        : { kind: 'refused' as const, code: 'read_only_session' }
      const finish = (outcome: string, orcaRequestId: string | null) =>
        d.log
          .append({ ...base, outcome, ms: now() - started, orcaRequestId })
          .catch(() => d.say('answer: the journal could not be written'))
      d.changed(found)
      if (result.kind === 'refused') {
        await finish(`refused:${result.code}`, null)
        await d.log.release(base)
        if (result.code === 'read_only_session') return refuse(result.code)
        return refuse(result.code === 'no_workspace' ? 'no_workspace' : 'not_sent')
      }
      if (result.kind === 'unknown') {
        await finish('unknown', result.orcaRequestId)
        store.retry = { base, body, server, orcaRequestId: result.orcaRequestId }
        d.notify(`${found.bot.name}, item #${task.number}: the answer is not confirmed. Check the task in Orca.`)
        return { status: 202, body: { outcome: 'unknown', requestId: req.requestId, message: UNKNOWN_TEXT } }
      }
      await confirmed(base, result.orcaRequestId)
      d.notify(`Answer sent to ${found.bot.name} for item #${task.number}.`)
      return { status: 200, body: { outcome: 'sent', requestId: req.requestId, sentAt: now() } }
    } finally {
      locks.delete(key)
    }
  }

  /** "Check delivery": the same send again, with Orca's id of the first, which cannot send twice. */
  async function checkAgain(req: AnswerRequest, store: Stored, who: Entrance): Promise<AnswerReply> {
    const r = store.retry
    if (!r?.orcaRequestId) return { status: 202, body: { outcome: 'unknown', requestId: req.requestId, message: UNKNOWN_TEXT } }
    const result = await d.deliver({
      botId: r.base.botId,
      item: r.base.number,
      subject: SUBJECT(r.base.number),
      body: r.body,
      server: r.server,
      retry: r.orcaRequestId,
    }, allowed(who, req)).catch(() => null)
    if (result?.kind === 'sent') {
      await confirmed(r.base, result.orcaRequestId)
      store.retry = undefined
      return { status: 200, body: { outcome: 'sent', requestId: req.requestId, sentAt: now(), replayed: true } }
    }
    return { status: 202, body: { outcome: 'unknown', requestId: req.requestId, message: UNKNOWN_TEXT } }
  }

  /** An attempt that was refused before it had a line of its own still gets one. */
  async function noted(who: Entrance, req: AnswerRequest | null, code: string, started: number) {
    const mode = req?.text !== undefined ? ('text' as const) : ('choices' as const)
    await d.log
      .append({
        at: started,
        requestId: req?.requestId ?? '',
        session: who.session,
        entry: who.entry,
        remote: who.remote,
        agent: who.agent.slice(0, 120),
        hostKey: req?.hostKey ?? '',
        botId: req?.botId ?? '',
        number: req?.item.number ?? 0,
        uid: req?.item.uid ?? '',
        eventId: req?.question.eventId ?? '',
        version: null,
        mode,
        picked: (req?.choices ?? []).map((c) => `${c.decision}:${c.reply}`).join(','),
        textLength: req?.text?.length ?? 0,
        contentSha256: '',
        outcome: `refused:${code}`,
        ms: now() - started,
        orcaRequestId: null,
      })
      .catch(() => d.say('answer: the journal could not be written'))
  }

  /** Checks 9 to 22. `raw` is the parsed JSON body. */
  return async function answer(raw: unknown, who: Entrance): Promise<AnswerReply> {
    const started = now()
    let parsed: AnswerRequest | null = null
    let store: Stored | null = null
    const reply = await (async (): Promise<AnswerReply> => {
      const setting = d.settings()
      if (!setting.answers) return refuse('answers_off')
      const wait = limited(who.session)
      if (wait !== null) return refuse('rate_limited', { retryAfter: wait })
      const req = (parsed = parseAnswer(raw))
      if (!req) return refuse('bad_request')
      if (!allowed(who, req)()) return refuse(req.text !== undefined && !setting.answersText ? 'text_off' : 'read_only_session')
      const signature = digest({ ...req, check: undefined })
      const earlier = seen.get(req.requestId)
      if (earlier) {
        // A repeat is given what the first one got; an unconfirmed one may be checked again.
        if (signature !== earlier.signature) return refuse('bad_request')
        const pending = earlier.reply
        const first = await pending
        if (pending !== earlier.reply) return earlier.reply
        if (req.check && first.body.outcome === 'unknown' && earlier.retry) {
          const again = checkAgain(req, earlier, who)
          earlier.reply = again
          return again
        }
        return first.body.outcome === 'sent' ? { ...first, body: { ...first.body, replayed: true } } : first
      }
      if (req.check) return { status: 202, body: { outcome: 'unknown', requestId: req.requestId, message: UNKNOWN_TEXT } }
      let text: string | null = null
      if (req.text !== undefined) {
        const clean = cleanText(req.text)
        if (!clean.ok) return refuse('bad_request')
        text = clean.text
      }
      const mine: Stored = { signature, reply: Promise.resolve(refuse('bad_request')) }
      store = mine
      mine.reply = perform(req, text, who, mine).catch((error: unknown) => {
        d.say(`answer: failed (${error instanceof Error ? error.name : 'error'})`)
        return refuse('not_sent')
      })
      seen.set(req.requestId, mine)
      if (seen.size > REMEMBER) seen.delete(seen.keys().next().value!)
      const out = await mine.reply
      // Only what went (or may have gone) is remembered: a refusal sent nothing, so a repeat may try again.
      if (out.body.outcome === 'refused' && seen.get(req.requestId) === mine) seen.delete(req.requestId)
      return out
    })()
    const mine = store as Stored | null
    if (reply.body.outcome === 'refused' && !mine?.logged) await noted(who, parsed, reply.body.code, started)
    return reply
  }
}
export type Answerer = ReturnType<typeof answerer>
