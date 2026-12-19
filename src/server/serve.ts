// The long-running board server. `ensure` starts it detached, so it outlives the terminal and the
// Orca process that asked for it. Its settings are files in the data folder, next to the key.
import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { PORT_TRIES } from '../core/web'
import { runner, serverOrca } from '../worker/cli'
import { boardData } from './data'
import { handler } from './http'

export interface ServerConfig {
  orca: string
  port: number
  label: string
  hosts: string[]
  allowPublic: boolean
  liveSeconds?: number
  activityText?: boolean
}
export interface ServerState {
  port: number
  pid: number
  instance: string
  version: string
}

export const paths = (dir: string) => ({
  key: join(dir, 'key'),
  config: join(dir, 'config.json'),
  state: join(dir, 'state.json'),
  log: join(dir, 'server.log'),
  lock: join(dir, 'lock'),
})

export function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return null
  }
}
export function writeJson(path: string, value: unknown) {
  writeFileSync(path + '.tmp', JSON.stringify(value), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}
export function readKey(dir: string): string | null {
  try {
    return readFileSync(paths(dir).key, 'utf8').trim() || null
  } catch {
    return null
  }
}

export async function serve(dir: string, version: string, instance: string, page: string) {
  const file = paths(dir)
  const config = () => readJson<ServerConfig>(file.config)
  const first = config()
  if (!first) throw Error('No config.json in ' + dir)
  const log = (line: string) => process.stdout.write(`${new Date().toISOString()} ${line}\n`)
  const data = boardData(
    runner(() => config()?.orca ?? first.orca, log, serverOrca()),
    () => config()?.label ?? first.label,
    log,
  )
  let port = 0
  const server = createServer()
  const handle = handler({
    page,
    instance,
    version,
    port: () => port,
    key: () => readKey(dir),
    config: () => config() ?? first,
    data,
    log,
  })
  // Whatever a handler throws ends that one request, never the process.
  server.on('request', (request, response) => {
    handle(request, response).catch((error: unknown) => {
      log(`http: a request failed: ${error instanceof Error ? error.message : String(error)}`)
      if (!response.headersSent) response.writeHead(500).end()
      else response.destroy()
    })
  })
  for (let i = 0; ; i++) {
    const candidate = first.port + i
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(candidate, '0.0.0.0', () => {
          server.off('error', reject)
          resolve()
        })
      })
      port = candidate
      break
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if ((code !== 'EADDRINUSE' && code !== 'EACCES') || i >= PORT_TRIES) throw error
    }
  }
  writeJson(file.state, { port, pid: process.pid, instance, version } satisfies ServerState)
  log(`Kanban for Bot ${version} listening on 0.0.0.0:${port}`)
  return server
}

export const newId = () => randomBytes(12).toString('hex')
