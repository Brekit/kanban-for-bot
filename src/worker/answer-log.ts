// The journal of answers: `answers.log`, one JSON line per step of an attempt, only appended to,
// mode 0600, rotated at 1 MiB with three files kept. It holds who and what (ids, numbers, indexes,
// the length and the SHA-256 of the message) but never the owner's words, a question, a title, a
// token, a header, a link or the arguments given to `orca`.
import { createHash } from 'node:crypto'
import { chmod, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const ROTATE_BYTES = 1024 * 1024
export const KEEP = 3


export interface Entry {
  at: number
  requestId: string
  /** First 8 hex characters of the session token's hash; `tab` for the plugin's own tab. */
  session: string
  entry: 'local' | 'tab'
  remote: string
  agent: string
  hostKey: string
  botId: string
  number: number
  uid: string
  eventId: string
  version: number | null
  mode: 'choices' | 'text'
  picked: string
  textLength: number
  contentSha256: string
  outcome: string
  ms: number
  orcaRequestId: string | null
}
export type Pending = Omit<Entry, 'outcome' | 'ms' | 'orcaRequestId'>

/** Where this computer's plugin files are: `~/.orca/kanban-for-bot`, the folder of the board's key. */
export const filesDir = () => join(homedir(), '.orca', 'kanban-for-bot')

type Target = Pick<Entry, 'hostKey' | 'botId' | 'uid' | 'eventId'>
type Receipt = { outcome: 'sent' | 'unknown'; at: number }
const keyOf = (t: Target) =>
  createHash('sha256').update(JSON.stringify([t.hostKey, t.botId, t.uid, t.eventId])).digest('hex')

async function read(path: string) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Respect answers from versions that only kept a rotating journal. */
async function previous(file: string) {
  const rows = new Map<string, Receipt>()
  for (let i = KEEP - 1; i >= 0; i--) {
    const data = await read(i ? file + '.' + i : file)
    for (const line of data?.split('\n') ?? []) {
      if (!line) continue
      try {
        const row = JSON.parse(line) as Entry
        if (row.outcome !== 'sent' && row.outcome !== 'unknown') continue
        const key = keyOf(row)
        if (rows.get(key)?.outcome !== 'sent') rows.set(key, { at: row.at, outcome: row.outcome })
      } catch {
        // Ignore a torn journal line.
      }
    }
  }
  return rows
}

export function answerLog(dir: () => string = filesDir) {
  const file = () => join(dir(), 'answers.log')
  const folder = () => join(dir(), 'receipts')
  const path = (target: Target) => join(folder(), keyOf(target))
  let legacy: Promise<Map<string, Receipt>> | undefined
  const older = () => legacy ??= previous(file()).catch((error: unknown) => {
    legacy = undefined
    throw error
  })
  async function rotate() {
    const size = await stat(file()).then((s) => s.size, () => 0)
    if (size < ROTATE_BYTES) return
    await rm(`${file()}.${KEEP - 1}`, { force: true })
    for (let n = KEEP - 2; n >= 1; n--) await rename(`${file()}.${n}`, `${file()}.${n + 1}`).catch(() => undefined)
    await rename(file(), `${file()}.1`)
  }
  return {
    file,
    /** Appends one line and flushes it to the disk before returning. */
    async append(line: Pending | Entry): Promise<void> {
      await mkdir(dir(), { recursive: true, mode: 0o700 })
      await rotate()
      const handle = await open(file(), 'a', 0o600)
      try {
        await handle.write(`${JSON.stringify(line)}\n`)
        await handle.datasync()
      } finally {
        await handle.close()
      }
      await chmod(file(), 0o600).catch(() => undefined)
    },
    /** Exclusive across tabs, worker instances and restarts. Even an interrupted write holds the slot. */
    async claim(target: Target, at: number) {
      if ((await older()).has(keyOf(target))) return false
      await mkdir(folder(), { recursive: true, mode: 0o700 })
      const handle = await open(path(target), 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') return null
        throw error
      })
      if (!handle) return false
      try {
        await handle.write(String(at))
        await handle.datasync()
      } catch (error) {
        await rm(path(target))
        throw error
      } finally {
        await handle.close()
      }
      return true
    },
    release: (target: Target) => rm(path(target)),
    async confirm(target: Target, at: number) {
      const handle = await open(path(target), 'a', 0o600)
      try {
        await handle.write('\n' + at + '\n')
        await handle.datasync()
      } finally {
        await handle.close()
      }
    },
    async receipt(target: Target): Promise<Receipt | undefined> {
      const history = await older()
      const data = await read(path(target))
      if (data === null) return history.get(keyOf(target))
      const [start, sent, end] = data.split('\n')
      return sent && end === '' ? { outcome: 'sent', at: Number(sent) } : { outcome: 'unknown', at: Number(start) || 0 }
    },
  }
}
export type AnswerLog = ReturnType<typeof answerLog>
