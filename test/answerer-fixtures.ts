// The answer module with fake deps (a fresh read of the waiting items, a delivery that is told what
// to say, the real journal in a temporary folder) and a clock the test moves.
import { mkdtempSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, vi } from 'vitest'
import { task } from '../src/core/normalize'
import { answerer, type AnswerDeps } from '../src/worker/answer'
import { answerLog } from '../src/worker/answer-log'
import type { Delivered, Delivery } from '../src/worker/answer-send'
import { FOUND, waitingItem } from './answer-fixtures'

export const T0 = 1_800_000_000_000
const dirs: string[] = []
export const cleanAfter = () => afterEach(() => void dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))


const tasks = (...items: object[]) => items.map((i) => task(i))
export function make(over: Partial<AnswerDeps> = {}, state: { items: object[]; now: number; delivered?: () => Promise<Delivered> } = { items: [waitingItem()], now: T0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'kwb-answerer-'))
  dirs.push(dir)
  const log = answerLog(() => dir)
  const sent: Delivery[] = []
  const notes: string[] = []
  const said: string[] = []
  const dropped: string[] = []
  const deps: AnswerDeps = {
    settings: () => ({ answers: true, answersText: true }),
    find: vi.fn(async () => FOUND),
    waiting: vi.fn(async () => tasks(...state.items)),
    deliver: async (d) => {
      sent.push(d)
      return state.delivered ? state.delivered() : { kind: 'sent', orcaRequestId: 'orca-1' }
    },
    log,
    changed: (f) => void dropped.push(f.bot.id),
    notify: (t) => void notes.push(t),
    say: (l) => void said.push(l),
    now: () => state.now,
    ...over,
  }
  const answer = answerer(deps)
  const lines = async () => {
    return (await readFile(log.file(), 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>)
  }
  return { answer, deps, state, sent, notes, said, dropped, lines, dir, log }
}
export const code = (r: { body: { outcome: string; code?: string } }) => (r.body.outcome === 'refused' ? r.body.code : r.body.outcome)
