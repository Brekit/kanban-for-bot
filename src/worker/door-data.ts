// What the loopback door shows: the worker's own reads, over every computer that has bots.
import type { ClosedRange } from '../core/model'
import { computerLabels, type Discovery, type FoundBot } from './discovery'
import type { DoorData } from './door'
import { readBot, type Cached } from './read-bot'
import type { OverviewContent } from '../core/overview'

export interface DoorDataOptions {
  read: Cached
  discovery: Discovery
  log: (line: string) => void
  /** The shared reader of the Agents page's data. */
  overviews(found: FoundBot[]): Promise<OverviewContent>
  /** Opens the bot (no number) or its item in Orca. */
  jump(found: FoundBot, number: number | undefined): Promise<void>
}

/** Keep the last roster and advertise even a first failure with no cached bots. */
export async function overviewFor(o: Pick<DoorDataOptions, 'overviews' | 'discovery'>): Promise<OverviewContent> {
  const found = await o.discovery.all(true)
  const incomplete = o.discovery.problems().length > 0
  const content = await o.overviews(found)
  return incomplete ? { ...content, incomplete: true } : content
}

export function doorData(o: DoorDataOptions): DoorData {
  const overviews = o.overviews
  /** Found by id only: a name is never taken for an id. */
  const byId = async (id: string) => (await o.discovery.all()).find((f) => f.bot.id === id)
  return {
    incomplete: () => o.discovery.problems().length > 0,
    async bots() {
      const seen = new Set<string>()
      const bots = (await o.discovery.all(true)).filter(({ bot }) => !seen.has(bot.id) && seen.add(bot.id))
      const computer = computerLabels(bots)
      return bots.map((found) => {
        const { id, name } = found.bot
        const hostLabel = computer(found)
        return { id, name, ...(hostLabel ? { hostLabel } : {}) }
      })
    },
    async snapshot(botId: string, range: ClosedRange) {
      const found = await byId(botId)
      if (!found) throw Error('No such bot')
      return { ...(await readBot(o.read, found, range, o.log)), range }
    },
    overview: () => overviewFor(o),
    async open(botId, number) {
      const found = await byId(botId)
      if (!found) return 'no_bot'
      if (number !== undefined) {
        // The item must be one the worker itself has just read for this bot.
        const content = await overviews(await o.discovery.all())
        const bot = content.bots.find((b) => b.id === found.bot.id && b.hostKey === found.host.key)
        const known = bot?.needs.some((n) => n.number === number) || bot?.agents.some((a) => a.item?.number === number)
        if (!known) return 'no_item'
      }
      await o.jump(found, number)
      return 'ok'
    },
  }
}
