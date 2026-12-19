// Starting and stopping the board server through `ensure`: no server is left that cannot be stopped.
// Spare loopback-range ports only, a fake orca, a data folder of its own; never the real port.
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ensure, type EnsureContext } from '../src/server/ensure'
import type { EnsureRequest } from '../src/core/web'
import { freePort } from './free-port'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const pidOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).pid as number

describe.skipIf(process.platform === 'win32')('ensure leaves no server behind', () => {
  const dirs: string[] = []
  const pids: number[] = []
  afterEach(() => {
    for (const pid of pids.splice(0)) if (alive(pid)) process.kill(pid)
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const request = (port: number, action: 'serve' | 'stop' = 'serve'): EnsureRequest => ({
    action,
    version: 'ensure-test',
    port,
    label: 'Here',
    hosts: [],
    allowPublic: false,
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  })
  function setup(script = join(process.cwd(), 'server/board-server.cjs')) {
    const dir = mkdtempSync(join(tmpdir(), 'kwb-ensure-'))
    dirs.push(dir)
    const cli = join(dir, 'orca')
    writeFileSync(cli, `#!/bin/sh\necho '{"ok":true,"result":{"bots":[]}}'\n`, { mode: 0o755 })
    const ctx: EnsureContext = {
      dir,
      script,
      env: { PATH: '/usr/bin:/bin', HOME: dir, ORCA_CLI_COMMAND: cli },
      execPath: process.execPath,
      startTimeoutMs: 1500,
    }
    return { dir, ctx }
  }

  it('ends the server it started when it cannot confirm it', async () => {
    const port = await freePort()
    // A server that writes its state and listens, but never proves it holds the key.
    const dir0 = mkdtempSync(join(tmpdir(), 'kwb-fake-'))
    dirs.push(dir0)
    const script = join(dir0, 'unprovable.cjs')
    writeFileSync(
      script,
      `const [, , , dir, version, instance] = process.argv
const server = require('node:http').createServer((q, r) => r.end('{}'))
server.listen(${port}, '127.0.0.1', () =>
  require('node:fs').writeFileSync(dir + '/fake.pid', String(process.pid)) ||
  require('node:fs').writeFileSync(dir + '/state.json', JSON.stringify({ port: ${port}, pid: process.pid, instance, version })))
`,
    )
    const { dir, ctx } = setup(script)
    const reply = await ensure(request(port), ctx)
    expect(reply).toMatchObject({ ok: false, error: expect.stringContaining('did not start') })
    const pid = Number(readFileSync(join(dir, 'fake.pid'), 'utf8'))
    pids.push(pid)
    await new Promise((done) => setTimeout(done, 500))
    expect(alive(pid)).toBe(false)
  })

  it('keeps one server when the key file is deleted to revoke the link, and stop ends it', async () => {
    const port = await freePort()
    const { dir, ctx } = setup()
    const first = await ensure(request(port), ctx)
    expect(first.ok).toBe(true)
    const pid = pidOf(dir)
    pids.push(pid)
    const oldKey = readFileSync(join(dir, 'key'), 'utf8')
    rmSync(join(dir, 'key'))
    const second = await ensure(request(port), ctx)
    expect(second.ok).toBe(true)
    expect(readFileSync(join(dir, 'key'), 'utf8')).not.toBe(oldKey)
    // The same server, on the same port: not a second one on the next port.
    expect(pidOf(dir)).toBe(pid)
    expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).port).toBe(port)
    expect(alive(pid)).toBe(true)
    await ensure(request(port, 'stop'), ctx)
    await new Promise((done) => setTimeout(done, 300))
    expect(alive(pid)).toBe(false)
  })

  it('stops a server of this bundle even when its key file is gone', async () => {
    const port = await freePort()
    const { dir, ctx } = setup()
    expect((await ensure(request(port), ctx)).ok).toBe(true)
    const pid = pidOf(dir)
    pids.push(pid)
    rmSync(join(dir, 'key'))
    expect(await ensure(request(port, 'stop'), ctx)).toEqual({ ok: true })
    await new Promise((done) => setTimeout(done, 300))
    expect(alive(pid)).toBe(false)
  })
})
