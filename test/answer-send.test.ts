// Handing an answer to Orca: one `--name=value` element per value, the message on standard input, no
// shell, a plain environment, no run inside a bot session, and a failure told by a fixed code only.
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deliver, execOrca, plainEnv, sender, SENDER_TITLE, SenderError, type Delivery, type Exec } from '../src/worker/answer-send'
import { BOT_ID } from './fixtures'
import { world, type World } from './answer-fixtures'

let w: World
afterEach(() => w?.cleanup())

const host = { focused: async () => 'ws-1', local: async () => ['ws-1'] }
const send = (d: Partial<Delivery> = {}, exec?: Exec) => {
  const run = exec ?? execOrca(() => w.orca, (l) => w.logs.push(l))
  return deliver(run, sender(run, host, (l) => w.logs.push(l)))({
    botId: BOT_ID,
    item: 41,
    subject: 'Answer from your owner on item #41',
    body: 'hello',
    server: null,
    ...d,
  })
}
const HOSTILE = [
  '--pairing-code=orca://pair?x',
  '--environment=x',
  '--now',
  '-rf',
  'line one\nline two\r\n"quoted" \'single\' $(touch /tmp/pwned) `id`; rm -rf / && echo 😀',
  'x'.repeat(2000),
]

describe('execOrca arguments', () => {
  it('gives every value as one --name=value element and the body on standard input, whatever the body says', async () => {
    w = world()
    for (const body of HOSTILE) {
      const before = w.sends().length
      expect(await send({ body })).toEqual({ kind: 'sent', orcaRequestId: 'orca-req-1' })
      const call = w.sends()[before]!
      expect(call.args).toEqual([
        'orchestration',
        'send',
        '--from=term-1',
        `--to=bot:${BOT_ID}`,
        '--item=41',
        '--type=handoff',
        '--subject=Answer from your owner on item #41',
        '--body-file=-',
        '--full',
        '--json',
      ])
      expect(call.stdin).toBe(body)
      expect(call.args.join('\n')).not.toContain(body.slice(0, 20))
    }
  })

  it('has no argument that is a flag without its value attached, no --now, no --pairing-code, no --environment', async () => {
    w = world()
    await send({ body: HOSTILE[0]!, server: 'srv-1', retry: 'orca-req-9' })
    const flags = w.sends()[0]!.args.slice(2)
    for (const a of flags) expect(a, a).toMatch(/^--[a-z-]+(=.*)?$/)
    expect(flags.filter((a) => !a.includes('='))).toEqual(['--full', '--json'])
    const names = flags.map((a) => a.split('=')[0])
    for (const banned of ['--now', '--pairing-code', '--environment']) expect(names).not.toContain(banned)
  })

  it('writes the item number as an integer the caller gave, and puts a hostile bot id inside its own element', async () => {
    w = world()
    await send({ item: 7, botId: '--environment=evil' })
    const args = w.sends()[0]!.args
    expect(args).toContain('--item=7')
    expect(args).toContain('--to=bot:--environment=evil')
    expect(args.filter((a) => a.startsWith('--environment'))).toEqual([])
  })

  it('runs the program itself, with no shell: a shell metacharacter in a value does nothing', async () => {
    w = world()
    await send({ subject: 'a; touch ' + join(w.dir, 'pwned') + ' #' })
    const { existsSync } = await import('node:fs')
    expect(existsSync(join(w.dir, 'pwned'))).toBe(false)
    expect(w.sends()[0]!.args).toContain('--subject=a; touch ' + join(w.dir, 'pwned') + ' #')
  })

  it('names the computer with --on only when discovery gave one, and repeats an earlier send with --retry-request', async () => {
    w = world()
    await send({ server: 'srv-1' })
    await send({ server: 'srv-1', retry: 'orca-req-9' })
    const [first, again] = w.sends().map((c) => c.args)
    expect(first).toContain('--on=srv-1')
    expect(first!.some((a) => a.startsWith('--retry-request'))).toBe(false)
    expect(again!.filter((a) => a !== '--retry-request=orca-req-9')).toEqual(first)
    expect(again).toContain('--retry-request=orca-req-9')
  })
})

describe('execOrca environment and session', () => {
  it('removes every ORCA_AGENT_*, ORCA_BOT_* and terminal variable, keeps the rest', async () => {
    w = world()
    const set = { ORCA_AGENT_FOO: '1', ORCA_BOT_FOO: '1', ORCA_TERMINAL_HANDLE: 't', ORCA_PANE_ID: 'p', ORCA_ENVIRONMENT: 'e', ORCA_PAIRING_CODE: 'c', ORCA_KEEP: 'k' }
    Object.assign(process.env, set)
    try {
      await send()
    } finally {
      for (const k of Object.keys(set)) delete process.env[k]
    }
    const env = w.sends()[0]!.env
    expect(Object.keys(env).filter((k) => /^ORCA_(AGENT|BOT|TERMINAL|PANE|ENVIRONMENT|PAIRING)/.test(k))).toEqual([])
    expect(env.ORCA_KEEP).toBe('k')
    expect(env.HOME).toBe(process.env.HOME)
    expect(Object.keys(plainEnv({ ORCA_AGENT_SESSION_ID: 'x', ORCA_BOT_TOOLS_TOKEN: 'y', PATH: '/bin' }))).toEqual(['PATH'])
  })

  it('refuses inside a bot session and starts nothing', async () => {
    w = world()
    for (const key of ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']) {
      process.env[key] = 'x'
      try {
        const reply = await execOrca(() => w.orca, (l) => w.logs.push(l))(['orchestration', 'send', '--item=1'], 'body')
        expect(reply, key).toEqual({ kind: 'refused', code: 'in_bot_session' })
      } finally {
        delete process.env[key]
      }
    }
    expect(w.calls()).toEqual([])
  })

  it('says orca_missing when there is no program to run', async () => {
    w = world()
    const reply = await execOrca(() => join(w.dir, 'nowhere', 'orca'), (l) => w.logs.push(l))(['terminal', 'list'])
    expect(reply).toEqual({ kind: 'refused', code: 'orca_missing' })
  })
})

describe('execOrca outcomes', () => {
  it('reads Orca\'s indented JSON; a refusal keeps only its code', async () => {
    w = world()
    w.plan.send = { mode: 'refuse', code: 'permission_denied' }
    w.save()
    expect(await send()).toEqual({ kind: 'refused', code: 'permission_denied' })
  })

  it.each(['runtime_timeout', 'runtime_unavailable', 'operation_unknown'])('takes %s as "not known", with Orca\'s own request id', async (code) => {
    w = world()
    w.plan.send = { mode: 'unknown', code }
    w.save()
    expect(await send()).toEqual({ kind: 'unknown', orcaRequestId: 'orca-req-9' })
  })

  it('takes an exit with no JSON and unreadable output as "not known"', async () => {
    w = world()
    for (const mode of ['nojson', 'garbage'] as const) {
      w.plan.send = { mode }
      w.save()
      expect(await send(), mode).toEqual({ kind: 'unknown', orcaRequestId: null })
    }
  })

  it('never puts the words, the arguments, the bot or what Orca printed in a log line', async () => {
    w = world()
    const body = 'TOP-SECRET-WORDS --pairing-code=zzz'
    for (const mode of ['ok', 'refuse', 'unknown', 'nojson', 'garbage'] as const) {
      w.plan.send = { mode }
      w.save()
      await send({ body })
    }
    const text = w.logs.join('\n')
    expect(w.logs.length).toBeGreaterThan(0)
    for (const secret of ['TOP-SECRET-WORDS', 'pairing-code', BOT_ID, 'ORCA-SAID-SECRET', 'term-1', 'Command failed', '--'])
      expect(text, secret).not.toContain(secret)
  })
})

describe('the sender terminal', () => {
  it('is not asked for until the first send, then found by its title and kept', async () => {
    w = world()
    w.plan.terminals = []
    w.save()
    const run = execOrca(() => w.orca, (l) => w.logs.push(l))
    const from = sender(run, host, (l) => w.logs.push(l))
    expect(w.calls()).toEqual([])
    const first = await from.ensure()
    expect(first).toBe('term-1')
    const made = w.calls().filter((c) => c.args[1] === 'create')
    expect(made.map((c) => c.args)).toEqual([['terminal', 'create', '--worktree=id:ws-1', `--title=${SENDER_TITLE}`, '--json']])
    expect(await from.ensure()).toBe(first)
    expect(w.calls().filter((c) => c.args[1] === 'create')).toHaveLength(1)
  })

  it('finds the terminal again by its title in a new plugin run, and makes a new one when the owner closed it', async () => {
    w = world()
    const run = execOrca(() => w.orca, () => undefined)
    expect(await sender(run, host, () => undefined).ensure()).toBe('term-1')
    expect(w.calls().filter((c) => c.args[1] === 'create')).toHaveLength(0)
    const from = sender(run, host, () => undefined)
    expect(await from.ensure()).toBe('term-1')
    w.plan.terminals = []
    w.save()
    expect(await from.ensure()).toBe('term-1')
    expect(w.calls().filter((c) => c.args[1] === 'create')).toHaveLength(1)
  })

  it('asks for one terminal when two sends need it at once', async () => {
    w = world()
    w.plan.terminals = []
    w.save()
    const from = sender(execOrca(() => w.orca, () => undefined), host, () => undefined)
    const [a, b] = await Promise.all([from.ensure(), from.ensure()])
    expect(a).toBe(b)
    expect(w.calls().filter((c) => c.args[1] === 'create')).toHaveLength(1)
  })

  it('has no workspace to send from: no_workspace; workspaces that cannot make a terminal: not_sent', async () => {
    w = world()
    const run = execOrca(() => w.orca, () => undefined)
    const none = await deliver(run, sender(run, { focused: async () => null, local: async () => [] }, () => undefined))({
      botId: 'b',
      item: 1,
      subject: 's',
      body: 'x',
      server: null,
    })
    expect(none).toEqual({ kind: 'refused', code: 'no_workspace' })
    writeFileSync(join(w.bin, 'orca'), '#!/bin/sh\nexit 1\n')
    chmodSync(join(w.bin, 'orca'), 0o755)
    const failing = await deliver(run, sender(run, host, () => undefined))({ botId: 'b', item: 1, subject: 's', body: 'x', server: null })
    expect(failing).toEqual({ kind: 'refused', code: 'not_sent' })
    expect(new SenderError('no_workspace').code).toBe('no_workspace')
  })
})
