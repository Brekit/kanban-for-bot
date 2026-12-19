// Shared by the answering tests: a fake `orca` program that records its arguments, standard input and
// environment, and a world around it (a temporary home, a journal, settings, a bot with one waiting
// question). Nothing here touches the owner's Orca, ~/.orca or any port.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { questionDigest } from '../src/worker/answer'
import { SENDER_TITLE } from '../src/worker/answer-send'
import { answerLog } from '../src/worker/answer-log'
import { wireAnswers } from '../src/worker/answers'
import { runner } from '../src/worker/cli'
import type { FoundBot } from '../src/worker/discovery'
import { BOT_ID, item } from './fixtures'

export interface Call {
  args: string[]
  stdin: string
  env: Record<string, string>
}
export type SendPlan = {
  mode: 'ok' | 'refuse' | 'unknown' | 'nojson' | 'garbage' | 'hang'
  code?: string
  delayMs?: number
}
export interface Plan {
  list: Record<string, unknown>
  send: SendPlan
  /** What `--retry-request` gets; the plain send plan when absent. */
  retry?: SendPlan
  terminals: { handle: string; title: string; verdict: string }[]
}

const SCRIPT = `#!${process.execPath}
const fs = require('fs')
const dir = __dirname
const args = process.argv.slice(2)
let stdin = ''
const wantsBody = args.includes('--body-file=-')
const run = () => {
  const plan = JSON.parse(fs.readFileSync(dir + '/plan.json', 'utf8'))
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (/^ORCA_|^HOME$/.test(k)) env[k] = v
  fs.appendFileSync(dir + '/calls.jsonl', JSON.stringify({ args, stdin, env }) + '\\n')
  // The real CLI prints indented JSON.
  const out = (x) => process.stdout.write(JSON.stringify(x, null, 2) + '\\n')
  const verb = args.filter((a) => !a.startsWith('-')).slice(0, 3).join(' ')
  if (verb === 'bot item list') return out({ ok: true, result: plan.list })
  if (verb === 'terminal list') return out({ ok: true, result: { terminals: plan.terminals } })
  if (verb === 'terminal create') {
    const t = { handle: 'term-' + (plan.terminals.length + 1), title: 'made', verdict: 'live' }
    const title = args.find((a) => a.startsWith('--title='))
    if (title) t.title = title.slice(8)
    plan.terminals.push(t)
    fs.writeFileSync(dir + '/plan.json', JSON.stringify(plan))
    return out({ ok: true, result: { terminal: t } })
  }
  if (verb === 'orchestration send') {
    const p = args.some((a) => a.startsWith('--retry-request=')) && plan.retry ? plan.retry : plan.send
    const go = () => {
      if (p.mode === 'ok') return out({ ok: true, result: { mutation: { requestId: 'orca-req-1' } } })
      if (p.mode === 'refuse') {
        out({ ok: false, error: { code: p.code || 'permission_denied', message: 'ORCA-SAID-SECRET' } })
        return process.exit(1)
      }
      if (p.mode === 'unknown') {
        out({ ok: false, error: { code: p.code || 'runtime_timeout', message: 'ORCA-SAID-SECRET', data: { orchestrationRequestId: 'orca-req-9' } } })
        return process.exit(1)
      }
      if (p.mode === 'garbage') return process.stdout.write('this is not json at all\\n')
      if (p.mode === 'hang') return setTimeout(() => undefined, 600000)
      process.exit(1)
    }
    return p.delayMs ? setTimeout(go, p.delayMs) : go()
  }
  out({ ok: false, error: { code: 'unexpected', message: verb } })
  process.exit(1)
}
// Only a command that was told to read its body waits for standard input, as the real one does.
if (wantsBody) process.stdin.on('data', (c) => (stdin += c)).on('end', run)
else run()
`

const SESSION = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']
export const QUESTION = {
  eventId: 'ev-1',
  text: 'Ship now, or re-run the test first?',
  gist: 'Ship now?',
  decisions: [
    {
      question: 'Ship now, or re-run?',
      replies: [{ label: 'Ship now' }, { label: 'Re-run first', recommended: true }],
    },
  ],
}
export const waitingItem = (extra: Record<string, unknown> = {}) =>
  item(41, 'needs_you', { question: QUESTION, version: 3, ...extra })

export const FOUND: FoundBot = {
  host: { key: 'local', label: 'This computer', args: [] },
  bot: { id: BOT_ID, name: 'Nova', agent: null, paused: false, specialty: null, server: null },
}

export function world(o: { found?: FoundBot; settings?: Record<string, unknown> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kwb-answer-'))
  const bin = join(dir, 'bin')
  const data = join(dir, 'kanban-for-bot')
  mkdirSync(bin)
  const orca = join(bin, 'orca')
  writeFileSync(orca, SCRIPT)
  chmodSync(orca, 0o755)
  const home = process.env.HOME
  // The tests may run inside a bot's own session; the code under test refuses that, so it is set aside.
  const session = Object.fromEntries(SESSION.map((k) => [k, process.env[k]]))
  for (const k of SESSION) delete process.env[k]
  process.env.HOME = join(dir, 'home')
  const plan: Plan = {
    list: { botId: BOT_ID, botName: 'Nova', items: [waitingItem()], counts: { needs_you: 1 } },
    send: { mode: 'ok' },
    terminals: [{ handle: 'term-1', title: SENDER_TITLE, verdict: 'live' }],
  }
  const save = () => writeFileSync(join(bin, 'plan.json'), JSON.stringify(plan))
  save()

  const logs: string[] = []
  const notices: string[] = []
  const settings: Record<string, unknown> = { answers: true, answersText: true, ...o.settings }
  const found = o.found ?? FOUND
  const dropped: string[] = []
  const api = {
    log: () => undefined,
    host: {
      call: async (name: string, params: { body?: string }) => {
        if (name === 'notifications.show') notices.push(String(params.body))
        if (name === 'workspace.readContext') return { workspaceId: 'ws-1' }
        if (name === 'workspace.list') return { workspaces: [{ id: 'ws-1' }] }
        return null
      },
    },
  } as unknown as OrcaWorkerApi
  const journal = answerLog(() => data)
  const read = Object.assign(async () => Promise.reject(Error('the cache must not be used for answers')), {
    drop: (id: string) => void dropped.push(id),
  })
  const wired = wireAnswers({
    orca: api,
    settings: () => settings,
    run: runner(() => orca, (l) => logs.push(l)),
    read,
    discovery: { all: async () => [found] } as never,
    orcaPath: () => orca,
    log: (l) => logs.push(l),
    journal,
  })
  const calls = (): Call[] => {
    try {
      return readFileSync(join(bin, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Call)
    } catch {
      return []
    }
  }
  return {
    dir,
    bin,
    data,
    orca,
    plan,
    save,
    settings,
    logs,
    notices,
    dropped,
    journal,
    wired,
    found,
    calls,
    sends: () => calls().filter((c) => c.args[0] === 'orchestration'),
    lines: (): Record<string, unknown>[] => {
      try {
        return readFileSync(journal.file(), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
      } catch {
        return []
      }
    },
    /** Every file under the plugin's data folder, with its text. */
    files: (): Record<string, string> =>
      Object.fromEntries(
        (() => {
          try {
            return readdirSync(data, { recursive: true, encoding: 'utf8' }).filter((n) => statSync(join(data, n)).isFile()).map((n) => [n, readFileSync(join(data, n), 'utf8')] as const)
          } catch {
            return []
          }
        })(),
      ),
    cleanup: () => {
      for (const [k, v] of Object.entries(session)) if (v !== undefined) process.env[k] = v
      if (home === undefined) delete process.env.HOME
      else process.env.HOME = home
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
export type World = ReturnType<typeof world>

export const REQ = (over: Record<string, unknown> = {}) => ({
  requestId: 'a1'.repeat(16),
  hostKey: 'local',
  botId: BOT_ID,
  item: { number: 41, uid: 'uid-41' },
  question: { eventId: 'ev-1', digest: questionDigest(QUESTION) },
  choices: [{ decision: 0, reply: 0, label: 'Ship now' }],
  ...over,
})
export const WHO = { entry: 'local' as const, session: 'abcd1234', remote: '127.0.0.1', agent: 'test-agent' }
