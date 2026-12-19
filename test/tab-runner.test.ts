// The tab runner against fake `orca` programs: what it reads, what it names, what it hides.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { envelope, TabCommandError, tabRunner, TIMEOUT_MS, type TabRunner } from '../src/worker/tab'
import { openInOrcaTab, selectorOf } from '../src/worker/browser-tab'
import { BOARD, fakeOrca, HOME, LINK } from './tab-fixtures'

vi.setConfig({ testTimeout: 10_000 })

describe('a failed tab command never shows the board link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kwb-tab-'))
  // The tests may run inside a bot's session, which the runner refuses; these exercise the commands.
  const keys = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN']
  const saved = keys.map((k) => [k, process.env[k]] as const)
  beforeAll(() => keys.forEach((k) => delete process.env[k]))
  afterAll(() => {
    for (const [k, v] of saved) if (v !== undefined) process.env[k] = v
    rmSync(dir, { recursive: true, force: true })
  })
  /** An `orca` that fails the way Node reports it: the whole command line on stderr and exit 1; or
   *  that prints Orca's own error envelope. */
  function fakeOrcaCli(name: string, body: string) {
    const path = join(dir, name)
    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
    return path
  }
  /** Shell lines that print `value` as `orca --json` does: indented over several lines, `ARGS`
   *  standing for the command line it was given, then optionally a human line. */
  function printed(value: unknown, human = '') {
    const text = JSON.stringify(value, null, 2).replace(/ARGS/g, '$*') + (human ? `\n${human}` : '')
    return `cat <<END_OF_JSON\n${text}\nEND_OF_JSON`
  }
  const commands: [string, Parameters<TabRunner>][] = [
    ['tab list', [['tab', 'list'], { worktree: HOME }]],
    ['tab create', [['tab', 'create'], { url: LINK, focus: true, worktree: HOME }]],
    ['goto', [['goto'], { url: LINK, page: 'page-1', worktree: HOME }]],
    ['reload', [['reload'], { page: 'page-1', worktree: HOME }]],
    ['tab switch', [['tab', 'switch'], { page: 'page-1', focus: true, worktree: HOME }]],
  ]
  const failures: [string, string][] = [
    ['dies with the command line on stderr', 'echo "Command failed: orca $* #k=SECRET" >&2; exit 1'],
    [
      'answers with an error envelope that repeats the link',
      `${printed({ ok: false, error: { code: 'weird', message: 'bad ARGS' } })}\nexit 1`,
    ],
    [
      'answers with a known code',
      `${printed({ ok: false, error: { code: 'selector_not_found', message: 'no ARGS' } })}\nexit 1`,
    ],
    ['prints garbage and succeeds', 'echo "oops $*"'],
  ]
  for (const [what, body] of failures) {
    it(`keeps the key out of every log line and error when orca ${what}`, async () => {
      const path = fakeOrcaCli(`orca-${what.length}-${body.length}`, body)
      const logs: string[] = []
      const tab = tabRunner(
        () => path,
        (l) => logs.push(l),
      )
      const seen: string[] = []
      for (const [name, [verb, flags]] of commands) {
        try {
          seen.push(JSON.stringify(await tab(verb, flags)))
        } catch (error) {
          expect(error).toBeInstanceOf(TabCommandError)
          seen.push(`${name}: ${(error as Error).message}`)
        }
      }
      const everything = [...logs, ...seen].join('\n')
      expect(logs.length).toBeGreaterThan(0)
      expect(everything).not.toContain('SECRET')
      expect(everything).not.toContain('#')
      expect(everything).not.toContain(LINK)
    })
  }

  /** An `orca` that answers each tab command from a script: `<command> <exit> <envelope json>`. */
  function scripted(name: string, answers: Record<string, [number, unknown]>) {
    const body = Object.entries(answers)
      .map(([cmd, [code, value]]) => {
        const file = join(dir, `${name}-${cmd.replace(/ /g, '-')}.json`)
        writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
        return `if [ "$1 $2" = "${cmd}" ] || [ "$1" = "${cmd}" ]; then echo "$*" >> "$0.calls"; cat '${file}'; exit ${code}; fi`
      })
      .join('\n')
    return fakeOrcaCli(name, `echo "$1 $2" >> "$0.seen"\n${body}\necho '{"ok":false,"error":{"code":"x"}}'; exit 1`)
  }

  it('gives Orca a minute for a tab command, as its own CLI does', () => {
    expect(TIMEOUT_MS).toBe(60_000)
  })

  it('names the Orca setting when Agent Browser Use is off, and an Orca without tab commands', async () => {
    const off = scripted('orca-off', {
      'tab list': [
        1,
        {
          ok: false,
          error: { code: 'browser_use_disabled', message: 'Agent Browser Use is turned off in Settings > Browser.' },
        },
      ],
    })
    await expect(tabRunner(() => off)(['tab', 'list'], { worktree: HOME })).rejects.toMatchObject({
      code: 'browser_use_disabled',
      message: expect.stringContaining('Settings > Browser > Agent Browser Use'),
    })
    const old = scripted('orca-old', {
      'tab list': [1, { ok: false, error: { code: 'invalid_argument', message: 'Unknown command: tab list' } }],
    })
    await expect(tabRunner(() => old)(['tab', 'list'], { worktree: HOME })).rejects.toMatchObject({
      code: 'no_tab_command',
      message: expect.stringContaining('no browser tab command'),
    })
  })

  it('opens a new tab when Orca says browser_tab_not_found for the one it is asked to show', async () => {
    const path = scripted('orca-gone', {
      'tab list': [0, { ok: true, result: { tabs: [{ browserPageId: 'page-1', url: `${BOARD}/`, loaded: true }] } }],
      'tab switch': [
        1,
        { ok: false, error: { code: 'browser_tab_not_found', message: 'Browser page page-1 out of range' } },
      ],
      'tab close': [
        1,
        { ok: false, error: { code: 'browser_tab_not_found', message: 'Browser page page-1 out of range' } },
      ],
      'tab create': [0, { ok: true, result: { browserPageId: 'page-2' } }],
    })
    const memory = new Map([[`|${selectorOf(HOME.slice(3))}`, { pageId: 'page-1', link: LINK }]])
    const o = { orca: fakeOrca().api, tab: tabRunner(() => path), log: () => undefined, memory }
    expect(await openInOrcaTab(o, LINK)).toBe('opened')
    expect(readFileSync(`${path}.seen`, 'utf8').trim().split('\n')).toEqual([
      'tab list',
      'tab switch',
      'tab close',
      'tab create',
    ])
    expect(memory.get(`|${selectorOf(HOME.slice(3))}`)?.pageId).toBe('page-2')
  })

  it('passes the values as one --name=value element each', async () => {
    const path = fakeOrcaCli(
      'orca-echo',
      `for a in "$@"; do echo "$a" >> "$0.args"; done\n${printed({ ok: true, result: { tabs: [] } })}`,
    )
    const tab = tabRunner(() => path)
    await tab(['tab', 'create'], { url: `${BOARD}/#k=--x&bot=b`, focus: true, worktree: HOME })
    expect(readFileSync(`${path}.args`, 'utf8').trim().split('\n')).toEqual([
      'tab',
      'create',
      `--url=${BOARD}/#k=--x&bot=b`,
      '--focus',
      `--worktree=${HOME}`,
      '--json',
    ])
  })
})

describe('reading what Orca prints', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kfb-envelope-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const cases: [string, unknown, string][] = [
    ['indented', { ok: true, result: { tabs: [{ browserPageId: 'p1' }] } }, ''],
    ['indented with a human line after it', { ok: true, result: { tabs: [{ browserPageId: 'p1' }] } }, 'Listed 1 tab.'],
    ['one line', { ok: true, result: { tabs: [{ browserPageId: 'p1' }] } }, ''],
  ]
  for (const [what, value, human] of cases) {
    it(`reads a successful answer that is ${what}`, async () => {
      const path = join(dir, `orca-${what.length}-${human.length}`)
      const text = (what === 'one line' ? JSON.stringify(value) : JSON.stringify(value, null, 2)) + '\n' + human
      writeFileSync(`${path}.out`, text + '\n')
      writeFileSync(path, `#!/bin/sh\ncat '${path}.out'\n`, { mode: 0o755 })
      const saved = ['ORCA_AGENT_SESSION_ID', 'ORCA_AGENT_SESSION_SPAWN_TOKEN', 'ORCA_BOT_TOOLS_TOKEN'].map(
        (k) => [k, process.env[k]] as const,
      )
      saved.forEach(([k]) => delete process.env[k])
      try {
        expect(await tabRunner(() => path)(['tab', 'list'], { worktree: HOME })).toEqual(
          (value as { result: unknown }).result,
        )
      } finally {
        for (const [k, v] of saved) if (v !== undefined) process.env[k] = v
      }
    })
  }
  it('finds the envelope in the three shapes and nothing in garbage', () => {
    const e = { ok: false, error: { code: 'x' } }
    expect(envelope(JSON.stringify(e, null, 2))).toEqual(e)
    expect(envelope(JSON.stringify(e, null, 2) + '\nsomething went wrong')).toEqual(e)
    expect(envelope('warming up\n' + JSON.stringify(e, null, 2) + '\nbye')).toEqual(e)
    expect(envelope(JSON.stringify(e) + '\nbye')).toEqual(e)
    expect(envelope('oops')).toBeNull()
    expect(envelope('{ not json }')).toBeNull()
  })
})
