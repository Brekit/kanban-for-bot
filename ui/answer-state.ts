// What the page remembers about an answer in progress, for each waiting question: the picks, the
// words, whether the confirm strip is open, and how the last send ended. It lives in the page's
// memory only; nothing the owner types is stored anywhere, and a reload drops it.
import { cleanText, GUARD_MS, LIMITS, type AnswerReply, type AnswerRequest } from '../src/core/answer'
import type { Need, NeedQuestion, OverviewBot } from '../src/core/overview'

export type Stage = 'edit' | 'confirm' | 'sending' | 'sent' | 'unknown'
export type Note =
  | 'changed'
  | 'notWaiting'
  | 'blocked'
  | 'rate'
  | 'notSent'
  | 'noWorkspace'
  | 'busy'
  | 'duplicate'
  | 'off'
  | 'textOff'
  | 'bad'
  | 'offline'
  | 'demo'
export interface Draft {
  signature: string
  eventId: string | null
  /** The owner's own words instead of the bot's choices. */
  own: boolean
  /** Decision index → the reply indexes picked, in the order picked. */
  picks: Record<number, number[]>
  text: string
  stage: Stage
  requestId: string | null
  /** When the confirm strip last changed: "Send answer" waits `GUARD_MS` after it. */
  since: number
  sentAt: number | null
  note: Note | null
  wait: number
}

const blank = (eventId: string | null, signature: string): Draft => ({
  signature,
  eventId,
  own: false,
  picks: {},
  text: '',
  stage: 'edit',
  requestId: null,
  since: 0,
  sentAt: null,
  note: null,
  wait: 0,
})

/** The code of a refusal → what the card says. */
const NOTES: Record<string, Note> = {
  no_session: 'blocked',
  answers_off: 'off',
  read_only_session: 'blocked',
  text_off: 'textOff',
  demo: 'demo',
  not_waiting: 'notWaiting',
  no_such_item: 'notWaiting',
  no_such_bot: 'notWaiting',
  question_changed: 'changed',
  reply_changed: 'changed',
  duplicate: 'duplicate',
  busy: 'busy',
  rate_limited: 'rate',
  not_sent: 'notSent',
  no_workspace: 'noWorkspace',
  bad_request: 'bad',
}

export interface AnswerOptions {
  request(input: AnswerRequest): Promise<AnswerReply>
  now(): number
  /** The page's state changed: draw again. */
  changed(): void
  /** 32 hex characters, new each time. */
  id?(): string
  online(): boolean
}

const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createAnswers(o: AnswerOptions) {
  const drafts = new Map<string, Draft>()
  const id = o.id ?? newId

  /** The draft of a question; a question that changed under it drops the picks and says so. */
  function draftOf(key: string, question: NeedQuestion | null): Draft {
    let d = drafts.get(key)
    const eventId = question?.eventId ?? null
    const signature = JSON.stringify(question)
    if (!d) drafts.set(key, (d = blank(eventId, signature)))
    else if (d.signature !== signature) {
      const had = d.stage !== 'edit' || Object.keys(d.picks).length > 0
      // The words stay; the picks, the strip and the old outcome go.
      d = { ...blank(eventId, signature), text: d.text, own: d.own && d.text !== '', note: had ? 'changed' : null }
      drafts.set(key, d)
    }
    return d
  }
  const words = (d: Draft, q: NeedQuestion) => d.own || q.decisions.length === 0
  const complete = (d: Draft, q: NeedQuestion) =>
    words(d, q)
      ? cleanText(d.text).ok
      : q.decisions.length > 0 && q.decisions.every((_, i) => (d.picks[i]?.length ?? 0) > 0)
  /** After any change: the strip opens when the answer is whole, closes when it is not. */
  function settle(d: Draft, q: NeedQuestion) {
    if (d.stage === 'sending' || d.stage === 'sent') return
    d.stage = complete(d, q) ? 'confirm' : 'edit'
    d.since = o.now()
    d.note = words(d, q) && d.text.length && d.stage === 'edit' ? 'bad' : null
    o.changed()
    // The Send button wakes up when the guard has run out.
    if (d.stage === 'confirm') setTimeout(o.changed, GUARD_MS + 30)
  }
  const busy = (d: Draft) => d.stage === 'sending' || d.stage === 'sent' || d.stage === 'unknown'

  function payload(bot: OverviewBot, need: Need, d: Draft, requestId: string): AnswerRequest | null {
    const q = need.question
    if (!q?.eventId) return null
    const base = {
      requestId,
      hostKey: bot.hostKey,
      botId: bot.id,
      item: { number: need.number, uid: need.uid },
      question: { eventId: q.eventId, ...(q.digest ? { digest: q.digest } : {}) },
    }
    if (words(d, q)) return { ...base, text: d.text }
    return {
      ...base,
      choices: Object.entries(d.picks).flatMap(([decision, replies]) =>
        replies.map((reply) => ({
          decision: Number(decision),
          reply,
          label: q.decisions[Number(decision)]?.replies[reply]?.label ?? '',
        })),
      ),
    }
  }

  async function post(key: string, bot: OverviewBot, need: Need, d: Draft, requestId: string) {
    const body = payload(bot, need, d, requestId)
    if (!body) return
    if (d.stage === 'unknown') body.check = true
    const stale = () => drafts.get(key) !== d || d.requestId !== requestId
    d.stage = 'sending'
    d.note = null
    d.requestId = requestId
    o.changed()
    let reply: AnswerReply
    try {
      reply = await o.request(body)
    } catch {
      if (stale()) return
      // The request may or may not have arrived: it is not confirmed, and "Check delivery" is safe.
      d.stage = 'unknown'
      o.changed()
      return
    }
    if (stale()) return
    const out = reply.body
    if (out.outcome === 'sent') {
      d.stage = 'sent'
      d.sentAt = out.sentAt
    } else if (out.outcome === 'unknown' || body.check) d.stage = 'unknown'
    else {
      d.note = NOTES[out.code] ?? 'bad'
      d.wait = out.retryAfter ?? 0
      if (out.code === 'question_changed' || out.code === 'reply_changed') {
        // The bot changed what it asked: the picks go, the words stay.
        d.picks = {}
        d.stage = 'edit'
        d.requestId = null
      } else d.stage = d.note === 'blocked' || d.note === 'notWaiting' || d.note === 'duplicate' ? 'edit' : complete(d, need.question!) ? 'confirm' : 'edit'
      d.since = o.now()
      // "Send answer" waits the guard again: the page is drawn again when it is over.
      if (d.stage === 'confirm') setTimeout(o.changed, GUARD_MS + 30)
    }
    o.changed()
  }

  return {
    draftOf,
    clear: () => drafts.clear(),
    complete,
    words,
    busy,
    peek: (key: string) => drafts.get(key),
    pick(key: string, q: NeedQuestion, decision: number, reply: number) {
      const d = draftOf(key, q)
      if (busy(d) || d.own) return
      const multi = q.decisions[decision]?.multi === true
      const now = d.picks[decision] ?? []
      d.picks[decision] = now.includes(reply)
        ? now.filter((r) => r !== reply)
        : multi
          ? [...now, reply]
          : [reply]
      if (d.picks[decision]!.length === 0) delete d.picks[decision]
      settle(d, q)
    },
    own(key: string, q: NeedQuestion, on: boolean) {
      const d = draftOf(key, q)
      if (busy(d)) return
      d.own = on
      d.picks = {}
      settle(d, q)
    },
    type(key: string, q: NeedQuestion, text: string) {
      const d = draftOf(key, q)
      if (busy(d)) return
      d.text = text.slice(0, LIMITS.text * 2)
      settle(d, q)
    },
    reset(key: string, q: NeedQuestion) {
      const d = draftOf(key, q)
      if (busy(d)) return
      Object.assign(d, blank(d.eventId, d.signature))
      o.changed()
    },
    /** "Send answer": ignored while the guard runs, and never from a key press (it is a click handler only). */
    send(key: string, bot: OverviewBot, need: Need) {
      const d = draftOf(key, need.question)
      if (need.answered || d.stage !== 'confirm' || o.now() - d.since < GUARD_MS || !o.online()) return
      void post(key, bot, need, d, id())
    },
    /** "Check delivery" and "Try again" after an unconfirmed send repeat the same request id. */
    check(key: string, bot: OverviewBot, need: Need) {
      const d = draftOf(key, need.question)
      if (need.answered?.outcome === 'sent' || d.stage !== 'unknown' || !d.requestId) return
      void post(key, bot, need, d, d.requestId)
    },
    forget(key: string) {
      drafts.delete(key)
    },
  }
}
export type AnswerState = ReturnType<typeof createAnswers>
