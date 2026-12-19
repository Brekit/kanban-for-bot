// Answering a bot's question from the board: what the page may send, how the plugin checks it, and
// the message the plugin writes. Pure: the page, the worker and the tests share it.
//
// The page sends only indexes (and labels, to be compared) or the owner's own words. The words that
// go to the bot are written by the worker from its own fresh read of the question.
import type { NeedQuestion } from './overview'

export const LIMITS = { text: 2000, lines: 40, label: 200, id: 128, choices: 20, index: 99 } as const
/** The page waits this long after a card shows its confirm strip before "Send" works. */
export const GUARD_MS = 800
/** After a send the card says the bot is quiet if the item still waits this long. */
export const QUIET_AFTER_MS = 5 * 60_000

export interface AnswerChoice {
  decision: number
  reply: number
  label: string
}
export interface AnswerRequest {
  /** 32 hex characters, new for each press of "Send answer". */
  requestId: string
  hostKey: string
  botId: string
  item: { number: number; uid: string }
  question: { eventId: string; digest?: string }
  check?: true
  /** Exactly one of `choices` and `text`. */
  choices?: AnswerChoice[]
  text?: string
}

export type RefusalCode =
  | 'bad_request'
  | 'no_session'
  | 'origin'
  | 'host'
  | 'answers_off'
  | 'read_only_session'
  | 'text_off'
  | 'demo'
  | 'no_such_bot'
  | 'no_such_item'
  | 'not_waiting'
  | 'question_changed'
  | 'reply_changed'
  | 'duplicate'
  | 'busy'
  | 'rate_limited'
  | 'not_sent'
  | 'no_workspace'

export interface AnswerCurrent {
  status: string
  question: NeedQuestion | null
}
export type AnswerOutcome =
  | { outcome: 'sent'; requestId: string; sentAt: number; replayed?: true }
  | { outcome: 'unknown'; requestId: string; message: string }
  | { outcome: 'refused'; code: RefusalCode; message: string; current?: AnswerCurrent; retryAfter?: number }
export interface AnswerReply {
  status: number
  body: AnswerOutcome
}

const KEYS = ['check', 'requestId', 'hostKey', 'botId', 'item', 'question', 'choices', 'text']
const own = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= LIMITS.id
const index = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LIMITS.index

/** Check 11: the body is held strictly. Null when it is not exactly an answer. */
export function parseAnswer(value: unknown): AnswerRequest | null {
  if (!own(value) || Object.keys(value).some((k) => !KEYS.includes(k))) return null
  const { requestId, hostKey, botId, item, question, choices, text } = value
  if (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId) || !id(hostKey) || !id(botId)) return null
  if (!own(item) || Object.keys(item).some((k) => k !== 'number' && k !== 'uid')) return null
  if (typeof item.number !== 'number' || !Number.isInteger(item.number) || item.number < 1 || !id(item.uid)) return null
  if (!own(question) || Object.keys(question).some((k) => k !== 'eventId' && k !== 'digest') || !id(question.eventId)) return null
  if (value.check !== undefined && value.check !== true) return null
  const digest = question.digest
  if (digest !== undefined && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))) return null
  if ((choices === undefined) === (text === undefined)) return null
  const out: AnswerRequest = {
    requestId,
    hostKey,
    botId,
    item: { number: item.number, uid: item.uid },
    question: { eventId: question.eventId, ...(digest ? { digest } : {}) },
    ...(value.check ? { check: true } : {}),
  }
  if (text !== undefined) {
    if (typeof text !== 'string' || text.length > LIMITS.text * 2) return null
    return { ...out, text }
  }
  if (!Array.isArray(choices) || choices.length < 1 || choices.length > LIMITS.choices) return null
  const picked: AnswerChoice[] = []
  for (const c of choices) {
    if (!own(c) || Object.keys(c).some((k) => !['decision', 'reply', 'label'].includes(k))) return null
    if (!index(c.decision) || !index(c.reply) || typeof c.label !== 'string' || c.label.length > LIMITS.label) return null
    picked.push({ decision: c.decision, reply: c.reply, label: c.label })
  }
  return { ...out, choices: picked }
}

/** Check 14: line ends to `\n`, NFC, trimmed; no NUL, no other control, no bidirectional override. */
export function cleanText(raw: string): { ok: true; text: string } | { ok: false } {
  const text = raw.replace(/\r\n?/g, '\n').normalize('NFC').trim()
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/.test(text)) return { ok: false }
  if (text.length < 1 || text.length > LIMITS.text || text.split('\n').length > LIMITS.lines) return { ok: false }
  return { ok: true, text }
}

export interface Picked {
  question: string
  labels: string[]
}
/** Check 17, the part about the question: it is the one the owner saw, and every pick is in it. */
export function pick(
  question: NeedQuestion,
  req: AnswerRequest,
): { ok: true; picked: Picked[] } | { ok: false; code: 'bad_request' | 'question_changed' | 'reply_changed' } {
  if (question.eventId !== req.question.eventId) return { ok: false, code: 'question_changed' }
  if (!req.choices) return { ok: true, picked: [] }
  const per = new Map<number, number[]>()
  for (const c of req.choices) {
    const reply = question.decisions[c.decision]?.replies[c.reply]
    if (!reply || reply.label !== c.label) return { ok: false, code: 'reply_changed' }
    const seen = per.get(c.decision) ?? []
    if (seen.includes(c.reply)) return { ok: false, code: 'bad_request' }
    per.set(c.decision, [...seen, c.reply])
  }
  // Every decision answered; more than one reply in a decision only where the bot allowed it.
  if (per.size !== question.decisions.length) return { ok: false, code: 'bad_request' }
  const picked: Picked[] = []
  for (const [decision, replies] of [...per].sort((a, b) => a[0] - b[0])) {
    const d = question.decisions[decision]!
    if (replies.length > 1 && !d.multi) return { ok: false, code: 'bad_request' }
    picked.push({ question: d.question, labels: replies.sort((a, b) => a - b).map((r) => d.replies[r]!.label) })
  }
  return { ok: true, picked }
}

export const SUBJECT = (number: number) => `Answer from your owner on item #${number}`
const HOW =
  "This answer came through the board, not through Orca's own answer button, so Orca still shows the item as Needs you. " +
  'Record the answer on the item yourself and carry on.'

/** The whole message to the bot. The server writes it; the page never sends any of it but words. */
export function messageOf(number: number, what: { picked: Picked[] } | { text: string }): string {
  const head = `Your owner answered your question on item #${number} from the Kanban for Bot board`
  if ('text' in what) return `${head}, in their own words:\n${what.text}\n\n${HOW}`
  const lines = what.picked.map((p) => (p.question ? `${p.question} -> ${p.labels.join(', ')}` : p.labels.join(', ')))
  return `${head}.\n${lines.join('\n')}\n\n${HOW}`
}
