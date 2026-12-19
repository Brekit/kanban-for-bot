// The pure part of answering: what the page may send (parseAnswer), how words are cleaned, how a pick
// is held to the question the owner saw, and the message that goes to the bot, byte for byte.
import { describe, expect, it } from 'vitest'
import { cleanText, GUARD_MS, LIMITS, messageOf, parseAnswer, pick, SUBJECT, type AnswerRequest } from '../src/core/answer'
import type { NeedQuestion } from '../src/core/overview'

const ID = 'ab12'.repeat(8)
const base = () => ({
  requestId: ID,
  hostKey: 'local',
  botId: 'bot-1',
  item: { number: 41, uid: 'uid-41' },
  question: { eventId: 'ev-1' },
})
const withChoices = (choices: unknown = [{ decision: 0, reply: 1, label: 'B' }]) => ({ ...base(), choices })
const withText = (text: unknown = 'hello') => ({ ...base(), text })

const QUESTION: NeedQuestion = {
  eventId: 'ev-1',
  text: 'q',
  decisions: [
    { question: 'Which?', replies: [{ label: 'A' }, { label: 'B' }] },
    { question: 'Which more?', multi: true, replies: [{ label: 'X' }, { label: 'Y' }, { label: 'Z' }] },
  ],
}

describe('parseAnswer holds the body strictly', () => {
  it('accepts exactly choices or exactly text', () => {
    expect(parseAnswer(withChoices())).toEqual({ ...base(), choices: [{ decision: 0, reply: 1, label: 'B' }] })
    expect(parseAnswer(withText('hi'))).toEqual({ ...base(), text: 'hi' })
  })

  it('refuses both, neither, and anything that is not a plain object', () => {
    expect(parseAnswer({ ...withChoices(), text: 'x' })).toBeNull()
    expect(parseAnswer(base())).toBeNull()
    for (const v of [null, undefined, 'x', 5, [], [base()]]) expect(parseAnswer(v)).toBeNull()
  })

  it('refuses an unknown field at every level', () => {
    expect(parseAnswer({ ...withText(), extra: 1 })).toBeNull()
    expect(parseAnswer({ ...withText(), item: { number: 1, uid: 'u', x: 1 } })).toBeNull()
    expect(parseAnswer({ ...withText(), question: { eventId: 'e', x: 1 } })).toBeNull()
    expect(parseAnswer(withChoices([{ decision: 0, reply: 0, label: 'A', x: 1 }]))).toBeNull()
  })

  it('refuses a request id that is not 32 lowercase hex characters', () => {
    for (const requestId of ['', 'AB12'.repeat(8), 'ab12'.repeat(8) + 'a', 'ab12'.repeat(7), 'g'.repeat(32), 5, null])
      expect(parseAnswer({ ...withText(), requestId }), String(requestId)).toBeNull()
  })

  it('refuses ids that are empty, longer than 128, or not strings', () => {
    expect(LIMITS.id).toBe(128)
    for (const key of ['hostKey', 'botId'] as const) {
      expect(parseAnswer({ ...withText(), [key]: 'a'.repeat(128) })).not.toBeNull()
      for (const bad of ['', 'a'.repeat(129), 7, null]) expect(parseAnswer({ ...withText(), [key]: bad })).toBeNull()
    }
    expect(parseAnswer({ ...withText(), item: { number: 1, uid: 'a'.repeat(129) } })).toBeNull()
    expect(parseAnswer({ ...withText(), item: { number: 1, uid: '' } })).toBeNull()
    expect(parseAnswer({ ...withText(), question: { eventId: 'a'.repeat(129) } })).toBeNull()
    expect(parseAnswer({ ...withText(), question: { eventId: '' } })).toBeNull()
  })

  it('wants a positive whole item number', () => {
    for (const number of [0, -1, 1.5, '4', null, NaN, Infinity])
      expect(parseAnswer({ ...withText(), item: { number, uid: 'u' } }), String(number)).toBeNull()
    expect(parseAnswer({ ...withText(), item: { uid: 'u' } })).toBeNull()
  })

  it('holds choices to 1..20 entries, indexes 0..99, whole numbers, labels to 200', () => {
    const one = (o: object) => withChoices([{ decision: 0, reply: 0, label: 'A', ...o }])
    expect(parseAnswer(withChoices([]))).toBeNull()
    expect(parseAnswer(withChoices(Array.from({ length: 20 }, (_, i) => ({ decision: i, reply: 0, label: 'a' }))))).not.toBeNull()
    expect(parseAnswer(withChoices(Array.from({ length: 21 }, (_, i) => ({ decision: i, reply: 0, label: 'a' }))))).toBeNull()
    expect(parseAnswer(one({ decision: 99, reply: 99 }))).not.toBeNull()
    for (const bad of [100, -1, 1.5, '1', null]) {
      expect(parseAnswer(one({ decision: bad })), `decision ${String(bad)}`).toBeNull()
      expect(parseAnswer(one({ reply: bad })), `reply ${String(bad)}`).toBeNull()
    }
    expect(parseAnswer(one({ label: 'a'.repeat(200) }))).not.toBeNull()
    expect(parseAnswer(one({ label: 'a'.repeat(201) }))).toBeNull()
    expect(parseAnswer(one({ label: 5 }))).toBeNull()
    expect(parseAnswer(withChoices('A'))).toBeNull()
    expect(parseAnswer(withChoices([null]))).toBeNull()
  })

  it('wants text to be a string of at most twice the limit (cleaning holds the limit itself)', () => {
    expect(parseAnswer(withText('a'.repeat(LIMITS.text * 2)))).not.toBeNull()
    expect(parseAnswer(withText('a'.repeat(LIMITS.text * 2 + 1)))).toBeNull()
    for (const bad of [5, null, ['x'], {}]) expect(parseAnswer(withText(bad))).toBeNull()
  })

  it('does not copy fields it was not told to keep', () => {
    const out = parseAnswer(withText('x')) as AnswerRequest
    expect(Object.keys(out).sort()).toEqual(['botId', 'hostKey', 'item', 'question', 'requestId', 'text'])
  })
})

describe('cleanText', () => {
  it('turns line ends into \\n, normalises to NFC and trims', () => {
    expect(cleanText('  a\r\nb\rc\n  ')).toEqual({ ok: true, text: 'a\nb\nc' })
    expect(cleanText('é')).toEqual({ ok: true, text: 'é' })
    expect(cleanText('\ttab\tinside\t')).toEqual({ ok: true, text: 'tab\tinside' })
  })

  it('refuses NUL, other control characters, DEL, C1 and bidirectional overrides', () => {
    for (const bad of ['a\u0000b', 'a\u0001b', 'a\u001bb', 'a\u007fb', 'a\u0085b', 'a\u009fb', 'a‪b', 'a‮b', 'a⁦b', 'a⁩b'])
      expect(cleanText(bad), JSON.stringify(bad)).toEqual({ ok: false })
  })

  it('keeps newlines, tabs, emoji and the neighbours of the refused ranges', () => {
    expect(cleanText('a b⁥   😀 `$(x)`; "q"')).toMatchObject({ ok: true })
    expect(cleanText('a⁥b')).toMatchObject({ ok: true })
    expect(cleanText('a b')).toMatchObject({ ok: true })
  })

  it('wants 1 to 2000 characters and at most 40 lines', () => {
    expect(cleanText('   \n ')).toEqual({ ok: false })
    expect(cleanText('')).toEqual({ ok: false })
    expect(cleanText('a'.repeat(2000))).toMatchObject({ ok: true })
    expect(cleanText('a'.repeat(2001))).toEqual({ ok: false })
    expect(cleanText(Array(40).fill('a').join('\n'))).toMatchObject({ ok: true })
    expect(cleanText(Array(41).fill('a').join('\n'))).toEqual({ ok: false })
  })

  it('counts the length after the cleaning, not before', () => {
    expect(cleanText(' '.repeat(5) + 'a'.repeat(2000) + ' '.repeat(5))).toMatchObject({ ok: true })
    expect(cleanText('a\r\n'.repeat(39) + 'a')).toMatchObject({ ok: true })
  })
})

describe('pick holds every pick to the question the owner saw', () => {
  const req = (choices: { decision: number; reply: number; label: string }[], eventId = 'ev-1') =>
    ({ ...base(), question: { eventId }, choices }) as AnswerRequest
  const ok = [
    { decision: 0, reply: 1, label: 'B' },
    { decision: 1, reply: 0, label: 'X' },
  ]

  it('returns the labels in decision order, with the decision text', () => {
    const out = pick(QUESTION, req([ok[1]!, ok[0]!, { decision: 1, reply: 2, label: 'Z' }]))
    expect(out).toEqual({
      ok: true,
      picked: [
        { question: 'Which?', labels: ['B'] },
        { question: 'Which more?', labels: ['X', 'Z'] },
      ],
    })
  })

  it('says question_changed when the event id differs, before anything else', () => {
    expect(pick(QUESTION, req(ok, 'ev-2'))).toEqual({ ok: false, code: 'question_changed' })
    expect(pick({ ...QUESTION, eventId: null }, req(ok))).toEqual({ ok: false, code: 'question_changed' })
  })

  it('says reply_changed for a missing decision, a missing reply or another label', () => {
    expect(pick(QUESTION, req([{ decision: 5, reply: 0, label: 'A' }, ok[1]!]))).toEqual({ ok: false, code: 'reply_changed' })
    expect(pick(QUESTION, req([{ decision: 0, reply: 7, label: 'A' }, ok[1]!]))).toEqual({ ok: false, code: 'reply_changed' })
    expect(pick(QUESTION, req([{ decision: 0, reply: 1, label: 'A' }, ok[1]!]))).toEqual({ ok: false, code: 'reply_changed' })
  })

  it('wants every decision answered, no reply twice, and many replies only for a multi decision', () => {
    expect(pick(QUESTION, req([ok[0]!]))).toEqual({ ok: false, code: 'bad_request' })
    expect(pick(QUESTION, req([ok[0]!, ok[1]!, ok[1]!]))).toEqual({ ok: false, code: 'bad_request' })
    expect(pick(QUESTION, req([ok[0]!, { decision: 0, reply: 0, label: 'A' }, ok[1]!]))).toEqual({ ok: false, code: 'bad_request' })
    expect(pick(QUESTION, req(ok))).toMatchObject({ ok: true })
  })

  it('has nothing to check for words, past the event id', () => {
    const words = { ...base(), text: 'x' } as AnswerRequest
    expect(pick(QUESTION, words)).toEqual({ ok: true, picked: [] })
    expect(pick(QUESTION, { ...words, question: { eventId: 'zz' } })).toEqual({ ok: false, code: 'question_changed' })
  })
})

describe('messageOf, byte for byte', () => {
  const HOW =
    "This answer came through the board, not through Orca's own answer button, so Orca still shows the item as Needs you. " +
    'Record the answer on the item yourself and carry on.'

  it('one decision', () => {
    expect(messageOf(41, { picked: [{ question: 'Ship now, or re-run?', labels: ['Ship now'] }] })).toBe(
      'Your owner answered your question on item #41 from the Kanban for Bot board.\n' +
        'Ship now, or re-run? -> Ship now\n\n' +
        HOW,
    )
  })

  it('a decision without a question text is its labels alone', () => {
    expect(messageOf(7, { picked: [{ question: '', labels: ['A', 'B'] }] })).toBe(
      'Your owner answered your question on item #7 from the Kanban for Bot board.\nA, B\n\n' + HOW,
    )
  })

  it('two decisions, one of them multi', () => {
    expect(
      messageOf(12, {
        picked: [
          { question: 'Merge?', labels: ['Merge now'] },
          { question: 'Notify who?', labels: ['Ann', 'Bo'] },
        ],
      }),
    ).toBe(
      'Your owner answered your question on item #12 from the Kanban for Bot board.\n' +
        'Merge? -> Merge now\nNotify who? -> Ann, Bo\n\n' +
        HOW,
    )
  })

  it('own words, kept as they are, after the line that says they are the owner\'s own', () => {
    expect(messageOf(3, { text: 'Do it\nbut `$(rm -rf)`; "carefully"' })).toBe(
      'Your owner answered your question on item #3 from the Kanban for Bot board, in their own words:\n' +
        'Do it\nbut `$(rm -rf)`; "carefully"\n\n' +
        HOW,
    )
  })

  it('own words that start with --pairing-code= sit inside the body, never first', () => {
    const body = messageOf(3, { text: '--pairing-code=orca://pair?x' })
    expect(body.startsWith('Your owner answered')).toBe(true)
    expect(body).toBe(
      'Your owner answered your question on item #3 from the Kanban for Bot board, in their own words:\n' +
        '--pairing-code=orca://pair?x\n\n' +
        HOW,
    )
  })

  it('has a fixed subject that carries only the item number', () => {
    expect(SUBJECT(41)).toBe('Answer from your owner on item #41')
    expect(GUARD_MS).toBe(800)
  })
})
