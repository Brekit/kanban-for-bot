// Starts the worker the way the tests need: its door on a free port of 127.0.0.1 and the floating
// window's ticket folder in a temporary home, so no test listens on a port the plugin really uses or
// sweeps the real ~/.orca/kanban-for-bot.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Opener } from '../src/worker/jump'
import { freePort } from './free-port'

export async function start(orca: OrcaWorkerApi, opener: Opener = async () => undefined): Promise<() => void> {
  const home = mkdtempSync(join(tmpdir(), 'kfb-home-'))
  const { default: activate } = await import('../src/worker/index')
  const dispose = await activate(orca, opener, { home, doorPort: await freePort() })
  return () => {
    dispose()
    rmSync(home, { recursive: true, force: true })
  }
}
