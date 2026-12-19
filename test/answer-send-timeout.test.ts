// The 45-second limit of the hand-over to Orca, tested without waiting: the program that runs `orca`
// is replaced by one that says it was killed for taking too long.
import { afterEach, describe, expect, it, vi } from 'vitest'

const seen: { file: string; args: string[]; options: Record<string, unknown> }[] = []
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  return {
    ...real,
    execFile: (file: string, args: string[], options: Record<string, unknown>, done: (e: Error | null, out: string) => void) => {
      seen.push({ file, args, options })
      queueMicrotask(() => done(Object.assign(Error('Command failed: orca … SECRET-WORDS'), { killed: true, signal: 'SIGTERM' }), ''))
      return { stdin: { on: () => undefined, end: () => undefined } }
    },
  }
})

import { execOrca } from '../src/worker/answer-send'
import { world, type World } from './answer-fixtures'

let w: World
afterEach(() => w?.cleanup())

describe('the limit of the hand-over', () => {
  it('waits 45 seconds at most, with a plain environment, and a killed run is "not known" without a word of the arguments in the log', async () => {
    w = world()
    process.env.ORCA_AGENT_FOO = '1'
    const logs: string[] = []
    let reply
    try {
      reply = await execOrca(() => w.orca, (l) => logs.push(l))(['orchestration', 'send', '--subject=SECRET-WORDS', '--body-file=-'], 'SECRET-WORDS')
    } finally {
      delete process.env.ORCA_AGENT_FOO
    }
    expect(reply).toEqual({ kind: 'unknown', orcaRequestId: null })
    expect(seen).toHaveLength(1)
    expect(seen[0]!.options.timeout).toBe(45_000)
    expect(Object.keys(seen[0]!.options.env as object).filter((k) => /^ORCA_(AGENT|BOT)/.test(k))).toEqual([])
    expect(seen[0]!.args.at(-1)).toBe('--json')
    expect(logs).toEqual(['answer: orca orchestration send gave no clear answer (timeout)'])
  })
})
