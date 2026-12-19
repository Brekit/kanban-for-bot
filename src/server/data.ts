// What the board server reads: this computer's own bots and their Items, through the same
// read-only `orca` commands the plugin's editor tab uses.
import type { ClosedRange, Snapshot } from '../core/model'
import { roster, type RosterBot } from '../core/normalize'
import { CliError, UNAVAILABLE, type Runner } from '../worker/cli'
import { memo, readBot } from '../worker/read-bot'
import { overviewReader } from '../worker/read-overview'
import { PublicError, type BoardData } from './http'

/** A page polls every 30 s; several open pages share one read. */
const SNAPSHOT_TTL = 10_000

export function boardData(run: Runner, label: () => string, log: (line: string) => void): BoardData {
  const read = memo(run)
  const overview = overviewReader(read, log)
  const snapshots = new Map<string, { at: number; value: Promise<Snapshot> }>()

  /** Only bots that live here: a mirror of a paired server's bot belongs to that server's board. */
  async function own(): Promise<RosterBot[]> {
    try {
      return roster(await read(['bot', 'list'], 30_000)).filter((b) => !b.server)
    } catch (error) {
      // A missing CLI already says what to do.
      if (error instanceof CliError && error.code === UNAVAILABLE) throw new PublicError(error.message, { cause: error })
      log(`data: orca bot list failed: ${error instanceof Error ? error.message : 'error'}`)
      throw new PublicError(`Orca on ${label()} did not answer. Check that Orca is running there, then refresh.`, {
        cause: error,
      })
    }
  }

  return {
    async overview() {
      const here = { key: 'local', label: label(), args: [] }
      return overview((await own()).map((bot) => ({ bot, host: here })))
    },
    async bots() {
      return (await own()).map((b) => ({ id: b.id, name: b.name }))
    },
    async snapshot(botId: string, range: ClosedRange, fresh: boolean) {
      const key = `${botId} ${range}`
      const hit = snapshots.get(key)
      if (hit && !fresh && Date.now() - hit.at < SNAPSHOT_TTL) return hit.value
      const value = (async () => {
        const bot = (await own()).find((b) => b.id === botId)
        if (!bot) throw new PublicError('This bot is no longer on this server. Pick another one at the top of the page.')
        const found = { bot, host: { key: 'local', label: label(), args: [] } }
        const snapshot = await readBot(read, found, range, log)
        return { ...snapshot, range }
      })()
      snapshots.set(key, { at: Date.now(), value })
      value.catch(() => snapshots.delete(key))
      return value
    },
  }
}
