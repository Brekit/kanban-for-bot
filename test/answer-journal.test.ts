// The journal of answers: `answers.log` is 0600 in a 0700 folder, only appended to, rotated at 1 MiB
// with three files kept, not cleared at a start, read for "already sent" and for "answered".
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { answerLog, KEEP, ROTATE_BYTES, type Entry } from '../src/worker/answer-log'
import { wireAnswers } from '../src/worker/answers'
import type { OverviewContent } from '../src/core/overview'
import { demoOverview } from '../src/core/demo-overview'

const dirs: string[] = []
const fresh = () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'kwb-journal-')), 'kanban-for-bot')
  dirs.push(dir)
  return { dir, log: answerLog(() => dir) }
}
afterEach(() => void dirs.splice(0).forEach((d) => rmSync(join(d, '..'), { recursive: true, force: true })))
const mode = (path: string) => statSync(path).mode & 0o777

const entry = (over: Partial<Entry> = {}): Entry => ({
  at: 1_000_000,
  requestId: 'a1'.repeat(16),
  session: 'abcd1234',
  entry: 'local',
  remote: '127.0.0.1',
  agent: 'x',
  hostKey: 'local',
  botId: 'bot',
  number: 41,
  uid: 'uid-41',
  eventId: 'ev-1',
  version: 1,
  mode: 'choices',
  picked: '0:0',
  textLength: 0,
  contentSha256: 'f'.repeat(64),
  outcome: 'sent',
  ms: 3,
  orcaRequestId: null,
  ...over,
})

describe('the journal file', () => {
  it('is 0600 in a 0700 folder, one JSON line a time, and only ever added to', async () => {
    const { dir, log } = fresh()
    await log.append(entry({ outcome: 'pending' }))
    await log.append(entry())
    expect(mode(log.file())).toBe(0o600)
    expect(mode(dir)).toBe(0o700)
    const lines = readFileSync(log.file(), 'utf8').split('\n')
    expect(lines.pop()).toBe('')
    expect(lines.map((l) => (JSON.parse(l) as Entry).outcome)).toEqual(['pending', 'sent'])
  })

  it('becomes 0600 even when the file was there with wider rights, and is not cleared by a new start', async () => {
    const { dir, log } = fresh()
    await log.append(entry({ outcome: 'pending' }))
    chmodSync(log.file(), 0o644)
    expect(mode(log.file())).toBe(0o644)
    const again = answerLog(() => dir)
    await again.append(entry())
    expect(mode(log.file())).toBe(0o600)
    expect(readFileSync(log.file(), 'utf8').trim().split('\n')).toHaveLength(2)
  })

  it('rotates at 1 MiB and keeps three files in all, the newest line always in answers.log', async () => {
    const { dir, log } = fresh()
    expect([ROTATE_BYTES, KEEP]).toEqual([1024 * 1024, 3])
    const fat = 'z'.repeat(200_000)
    for (let n = 1; n <= 20; n++) await log.append(entry({ at: n, agent: fat }))
    expect(readdirSync(dir).sort()).toEqual(['answers.log', 'answers.log.1', 'answers.log.2'])
    const at = (name: string) => readFileSync(join(dir, name), 'utf8').trim().split('\n').map((l) => (JSON.parse(l) as Entry).at)
    expect(at('answers.log').at(-1)).toBe(20)
    // Newer files hold newer lines, and no line is cut.
    expect(Math.min(...at('answers.log'))).toBeGreaterThan(Math.max(...at('answers.log.1')))
    expect(Math.min(...at('answers.log.1'))).toBeGreaterThan(Math.max(...at('answers.log.2')))
    for (const name of readdirSync(dir)) {
      expect(statSync(join(dir, name)).size, name).toBeLessThan(ROTATE_BYTES + 250_000)
      expect(mode(join(dir, name)), name).toBe(0o600)
    }
  })

  it('does not rotate a file under 1 MiB', async () => {
    const { dir, log } = fresh()
    for (let n = 0; n < 5; n++) await log.append(entry({ agent: 'y'.repeat(100_000) }))
    expect(readdirSync(dir)).toEqual(['answers.log'])
  })
})

describe('what the journal remembers', () => {
  it('claims once across independent instances, distinguishes targets and survives rotation', async () => {
    const { dir, log } = fresh()
    const other = answerLog(() => dir)
    const claims = await Promise.all([log.claim(entry(), 1), other.claim(entry(), 1)])
    expect(claims.sort()).toEqual([false, true])
    expect(await other.receipt(entry())).toEqual({ outcome: 'unknown', at: 1 })
    await log.confirm(entry(), 2)
    for (const diff of [{ hostKey: 'away' }, { botId: 'another' }, { uid: 'uid-2' }, { eventId: 'ev-2' }])
      expect(await other.receipt(entry(diff))).toBeUndefined()
    writeFileSync(log.file(), 'x'.repeat(ROTATE_BYTES))
    await log.append(entry({ outcome: 'refused:busy' }))
    const restarted = answerLog(() => dir)
    expect(await restarted.receipt(entry())).toEqual({ outcome: 'sent', at: 2 })
    expect(await restarted.claim(entry(), Date.now())).toBe(false)
    expect(mode(join(dir, 'receipts'))).toBe(0o700)
    expect(mode(join(dir, 'receipts', readdirSync(join(dir, 'receipts'))[0]!))).toBe(0o600)
  })

  it('keeps earlier journal confirmations, ignores torn lines and refusals', async () => {
    const { dir, log } = fresh()
    await log.append(entry({ outcome: 'refused:busy' }))
    writeFileSync(join(dir, 'answers.log.2'), '{"outcome":"sent","eventI\n' + JSON.stringify(entry()) + '\n')
    expect(await log.claim(entry(), 1)).toBe(false)
    expect(await log.claim(entry({ eventId: 'ev-2' }), 1)).toBe(true)
  })
})

describe('"answered" on the cards, from the journal', () => {
  const content = (): OverviewContent => {
    const o = demoOverview(1_800_000_000_000)
    const bot = o.bots[0]!
    return { ...o, bots: [{ ...bot, id: 'bot', needs: [{ ...bot.needs[0]!, uid: 'uid-41', question: { ...bot.needs[0]!.question!, eventId: 'ev-1' } }] }] }
  }
  const wire = (log: ReturnType<typeof answerLog>, settings: Record<string, unknown> = {}) =>
    wireAnswers({ orca: {} as never, settings: () => settings, run: async () => null, read: Object.assign(async () => null, {}), discovery: {} as never, orcaPath: () => '', log: () => undefined, journal: log })

  it('marks the card whose question was answered, the sent line before an unknown one, and only that question', async () => {
    const { log } = fresh()
    const at = Date.now()
    await log.append(entry({ outcome: 'unknown', at: at - 1000 }))
    await log.append(entry({ outcome: 'sent', at: at - 2000 }))
    await log.append(entry({ outcome: 'sent', at, eventId: 'ev-other' }))
    const out = await wire(log).mark(content())
    expect(out.bots[0]!.needs[0]!.answered).toEqual({ eventId: 'ev-1', at: at - 2000, outcome: 'sent' })
  })

  it('still marks confirmed answers more than a day later', async () => {
    const { log } = fresh()
    await log.append(entry({ outcome: 'sent', at: Date.now() - 25 * 3_600_000 }))
    expect((await wire(log).mark(content())).bots[0]!.needs[0]!.answered?.outcome).toBe('sent')
  })

  it('says what the page may do: demo, off by setting, choices, or words as well', () => {
    const { log } = fresh()
    expect(wire(log, {}).mode(true)).toEqual({ mode: 'off', why: 'demo' })
    expect(wire(log, {}).mode(false)).toEqual({ mode: 'off', why: 'setting' })
    expect(wire(log, { answers: true }).mode(false)).toEqual({ mode: 'choices' })
    expect(wire(log, { answers: true, answersText: true }).mode(false)).toEqual({ mode: 'text' })
    expect(wire(log, { answersText: true }).mode(false)).toEqual({ mode: 'off', why: 'setting' })
    expect(wire(log, { answers: 'true' }).settings()).toEqual({ answers: false, answersText: false })
  })
})
