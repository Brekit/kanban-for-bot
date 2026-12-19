// The web board: the whole path the button takes to a server that has
// nothing installed yet. That path is run for real: the commands the plugin would type into a
// terminal on the server are run by this machine's shells, and the board server they install is
// started, asked and stopped. Only the `orca` CLI is made up.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { FoundBot } from '../src/worker/discovery'
import { webBoard } from '../src/worker/web'
import * as f from './fixtures'
import { freePort, isFree } from './free-port'

describe.skipIf(process.platform === 'win32')('the button, to a server with nothing installed', () => {
  let root = ''
  let serverHome = ''
  let botHome = ''
  let dataDir = ''
  const terminals = new Map<string, { child: ChildProcess; output: string }>()
  const created: string[] = []
  const logs: string[] = []
  /** What the server is like: its `PATH` without Node.js, or the system Orca reports. */
  const server = { noNode: false, platform: 'linux', cli: undefined as string | undefined }

  /** A free port with the next one free too: the test of a taken port expects the server on the next. */
  let base = 0
  beforeAll(async () => {
    for (;;) {
      base = await freePort()
      if (base < 65_000 && (await isFree(base + 1))) break
    }
    root = await mkdtemp(join(tmpdir(), 'kfb web ' /* a space, on purpose */))
    serverHome = join(root, 'server')
    botHome = join(serverHome, '.orca', 'bots', 'nova')
    dataDir = join(serverHome, '.orca', 'kanban-for-bot')
    await mkdir(botHome, { recursive: true })
    await mkdir(join(root, 'bin'))
    // Everything the setup command uses, and no `node`.
    await mkdir(join(root, 'tools'))
    for (const tool of [
      'bash',
      'sh',
      'base64',
      'cat',
      'grep',
      'gzip',
      'head',
      'mkdir',
      'mv',
      'ps',
      'rm',
      'sleep',
      'tr',
    ]) {
      const at = (process.env.PATH ?? '').split(':').find((dir) => existsSync(join(dir, tool)))
      if (at) await symlink(join(at, tool), join(root, 'tools', tool))
    }
    const cli = `#!${process.execPath}
const a = process.argv.slice(2)
const out = (result) => process.stdout.write(JSON.stringify({ ok: true, result }))
if (a[0] === 'bot' && a[1] === 'list') out({ bots: [{ id: '${f.BOT_ID}', name: 'Nova' }] })
else if (a[1] === 'item') out({ items: [], nextCursor: null })
else if (a[0] === 'worktree') out({ worktrees: [] })
else out({ chats: [], items: [] })
`
    await writeFile(join(root, 'bin', 'orca'), cli)
    await chmod(join(root, 'bin', 'orca'), 0o755)
  })
  afterEach(() => {
    for (const t of terminals.values()) kill(t.child)
  })
  afterAll(async () => {
    await board(found('bash')).stop(found('bash'))
    await rm(root, { recursive: true, force: true })
  })

  function kill(child: ChildProcess) {
    try {
      process.kill(-child.pid!)
    } catch {
      // Already gone.
    }
  }

  const found = (shell: string): FoundBot => ({
    host: { key: 'env-' + shell, label: 'Studio', args: [`--environment=${shell}`] },
    bot: { id: f.BOT_ID, name: 'Nova', agent: 'claude', paused: false, specialty: null, server: null },
  })

  /** A paired server: `terminal create` types the command into a real shell. */
  async function run(args: string[]): Promise<unknown> {
    const flag = (name: string) => args.find((a) => a.startsWith(name + '='))!.slice(name.length + 1)
    if (args[0] === 'environment')
      return {
        environments: ['bash', 'sh', 'zsh', 'fish'].map((name) => ({
          id: 'env-' + name,
          name,
          endpoints: [{ id: 'e', endpoint: 'ws://127.0.0.1:1' }],
        })),
      }
    if (args[0] === 'terminal' && args[1] === 'create') {
      const shell = flag('--environment')
      const handle = 'term-' + created.length
      created.push(flag('--command'))
      const child = spawn(shell, ['-c', flag('--command')], {
        detached: true,
        env: {
          HOME: serverHome,
          PATH: server.noNode ? join(root, 'tools') : `${join(root, 'bin')}:${process.env.PATH}`,
          // Unset on a desktop host, or a bare name: `orca` is then only on the PATH.
          ...(server.cli ? { ORCA_CLI_COMMAND: server.cli } : {}),
          ORCA_USER_DATA_PATH: join(serverHome, 'no-orca-here'),
          ORCA_TERMINAL_HANDLE: handle,
        },
      })
      const terminal = { child, output: '' }
      child.stdout!.on('data', (d) => (terminal.output += String(d)))
      child.stderr!.on('data', (d) => (terminal.output += String(d)))
      terminals.set(handle, terminal)
      return { terminal: { handle, hostPlatform: server.platform } }
    }
    const terminal = terminals.get(flag('--terminal'))!
    if (args[1] === 'read') return { terminal: { status: 'running', tail: terminal.output.split('\n') } }
    kill(terminal.child)
    return {}
  }

  const ps = () => ({
    worktrees: [{ worktreeId: 'folder:home', bot: 'Nova', botHome: true, path: botHome, agents: [] }],
  })
  function board(
    who: FoundBot,
    extra: { activityText?: boolean; port?: number; bundle?: () => Promise<Buffer>; appNodes?: string[] } = {},
  ) {
    return webBoard({
      run,
      read: async (args) => (args[0] === 'worktree' ? ps() : run(args)),
      log: (line) => logs.push(line),
      orcaConfigured: () => '',
      port: () => extra.port ?? base,
      allowPublic: () => false,
      ...(extra.activityText === undefined ? {} : { activityText: () => extra.activityText! }),
      ...(extra.bundle ? { bundle: extra.bundle } : {}),
      platform: who.host.key === 'env-sh' ? 'win32' : 'darwin',
      // The test decides what stands in for Node.js, not the Orca installed on this computer.
      appNodes: server.noNode ? (extra.appNodes ?? []) : [],
    })
  }
  const serverPid = async () => JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8')).pid as number
  const bots = async (origin: string, key: string) =>
    (await fetch(origin + '/api/bots', { headers: { authorization: 'Bearer ' + key } })).json()

  const shells = ['bash', 'sh', 'zsh', 'fish'].filter((s) =>
    (process.env.PATH ?? '').split(':').some((dir) => existsSync(join(dir, s))),
  )

  it('installs the server, starts it once and hands back a link that works', async () => {
    const blocker = createServer()
    // On all interfaces, like the server (a socket on 127.0.0.1 alone does not stand in its way): a free port, never a real one.
    await new Promise<void>((done) => blocker.listen(base, '0.0.0.0', done))
    const first = await board(found('bash')).open(found('bash'))
    await new Promise((done) => blocker.close(done))

    // The preferred port was taken, so the next one is used.
    expect(first.origin).toBe(`http://127.0.0.1:${base + 1}`)
    expect(first.started).toBe(true)
    expect(await bots(first.origin, first.key)).toMatchObject({ bots: [{ id: f.BOT_ID, name: 'Nova' }] })
    expect((await stat(join(dataDir, 'key'))).mode & 0o777).toBe(0o600)
    expect((await stat(dataDir)).mode & 0o777).toBe(0o700)
    expect((await readFile(join(dataDir, 'key'), 'utf8')).trim()).toBe(first.key)

    // The key is printed by no command and written to no log.
    for (const text of [...created, ...[...terminals.values()].map((t) => t.output), ...logs])
      expect(text).not.toContain(first.key)
    expect(await readFile(join(dataDir, 'server.log'), 'utf8')).not.toContain(first.key)

    // Pressing again, from any shell, finds the same server; nothing is uploaded or started.
    const pid = await serverPid()
    for (const shell of shells) {
      const before = created.length
      const again = await board(found(shell)).open(found(shell))
      expect(again, shell).toEqual({ ...first, started: false })
      expect(created.length - before, shell).toBe(1)
      expect(await serverPid()).toBe(pid)
    }
  }, 40_000)

  it('starts it again on the same port after the server computer restarted', async () => {
    process.kill(await serverPid(), 'SIGKILL')
    await new Promise((done) => setTimeout(done, 200))
    const after = await board(found('bash'), { port: base }).open(found('bash'))
    expect(after).toMatchObject({ origin: `http://127.0.0.1:${base + 1}`, started: true })
    expect(await bots(after.origin, after.key)).toHaveProperty('bots')
  }, 40_000)

  it('hands the activity-text setting to the server, on unless it is turned off', async () => {
    const written = async () => JSON.parse(await readFile(join(dataDir, 'config.json'), 'utf8')).activityText
    await board(found('bash'), { port: base }).open(found('bash'))
    expect(await written()).toBe(true)
    await board(found('bash'), { port: base, activityText: false }).open(found('bash'))
    expect(await written()).toBe(false)
  }, 40_000)

  it('replaces a running server of an older version, uploading in parts', async () => {
    const newer = async () => Buffer.concat([await readFile('server/board-server.cjs'), Buffer.from('\n// newer\n')])
    const old = await serverPid()
    const before = created.length
    const reply = await board(found('sh'), { bundle: newer }).open(found('sh'))
    expect(reply.started).toBe(true)
    // A probe, then the parts a Windows client's short command lines need.
    expect(created.length - before).toBeGreaterThan(2)
    expect(await serverPid()).not.toBe(old)
    expect(() => process.kill(old, 0)).toThrow()
  }, 60_000)

  it('makes the board file only once, and stops the server', async () => {
    const who = found('bash')
    await board(who).writeBoardFile(who, { path: 'Tasks.botboard', content: 'first' })
    await board(who).writeBoardFile(who, { path: 'Tasks.botboard', content: 'second' })
    expect(await readFile(join(botHome, 'Tasks.botboard'), 'utf8')).toBe('first')
    const pid = await serverPid()
    await board(who).stop(who)
    await new Promise((done) => setTimeout(done, 200))
    expect(() => process.kill(pid, 0)).toThrow()
  }, 40_000)

  it('opens a page that loads when the terminal does not name orca, or names it bare', async () => {
    for (const cli of [undefined, 'orca']) {
      server.cli = cli
      const who = found('bash')
      const reply = await board(who).open(who)
      expect(await bots(reply.origin, reply.key), String(cli)).toMatchObject({ bots: [{ id: f.BOT_ID, name: 'Nova' }] })
      await board(who).stop(who)
    }
    server.cli = undefined
  }, 40_000)

  it('opens nothing when orca on the server does not answer', async () => {
    const cli = join(root, 'bin', 'orca')
    const working = await readFile(cli, 'utf8')
    await writeFile(cli, `#!${process.execPath}\nprocess.exit(1)\n`)
    try {
      const who = found('bash')
      await expect(board(who).open(who)).rejects.toThrow(/on Studio: The orca command line tool does not work/)
    } finally {
      await writeFile(cli, working)
    }
  }, 60_000)

  it('runs on the desktop Orca’s own program when the terminal has no Node.js', async () => {
    server.noNode = true
    try {
      const who = found('bash')
      const reply = await board(who, { appNodes: [process.execPath] }).open(who)
      expect(await bots(reply.origin, reply.key)).toHaveProperty('bots')
      await board(who, { appNodes: [process.execPath] }).stop(who)
    } finally {
      server.noNode = false
    }
  }, 40_000)

  it('says what to install when the server has no Node.js', async () => {
    server.noNode = true
    try {
      for (const shell of ['bash', 'sh'])
        await expect(board(found(shell)).open(found(shell)), shell).rejects.toThrow(
          /Studio: no Node\.js 18 or newer was found there\. Install Node\.js on that server, then press the button again\.$/,
        )
    } finally {
      server.noNode = false
    }
  }, 40_000)

  it('points a Windows server at the tab instead of asking to press again', async () => {
    server.platform = 'win32'
    try {
      await expect(board(found('bash')).open(found('bash'))).rejects.toThrow(
        /runs Windows\. Use .*tab in Orca" instead\.$/,
      )
    } finally {
      server.platform = 'linux'
    }
  }, 40_000)

  it('says what to do when this computer cannot reach the server', async () => {
    const who = found('bash')
    const real = globalThis.fetch
    globalThis.fetch = () => Promise.reject(Error('unreachable'))
    try {
      await expect(board(who).open(who)).rejects.toThrow(/cannot reach it at 127\.0\.0\.1.*firewall.*Tailscale/)
    } finally {
      globalThis.fetch = real
    }
  }, 40_000)
})
