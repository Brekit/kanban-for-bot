// Starts the plugin's loopback door and gives the commands what they need of it: a one-time
// ticket for a page, and the sign that the page took it.
import { readFile } from 'node:fs/promises'
import type { WindowBoard } from '../protocol'
import type { OrcaWorkerApi } from 'orca/worker'
import { LOCAL_PORT } from '../core/web'
import { answerHours, type wireAnswers } from './answers'
import { door as makeDoor, type Door } from './door'
import { doorData, type DoorDataOptions } from './door-data'
import type { Opener } from './jump'
import { openItem } from './jump'
import type { FoundBot } from './discovery'
import type { Tickets } from './tickets'
import type { DoorLink } from './web-commands'

export interface DoorHostOptions {
  orca: OrcaWorkerApi
  settings: () => Record<string, unknown>
  tickets: Tickets
  answers: ReturnType<typeof wireAnswers>
  read: DoorDataOptions['read']
  discovery: DoorDataOptions['discovery']
  overviews: DoorDataOptions['overviews']
  opener: Opener
  /** Opens the bot's own tab in Orca. */
  openTab: (found: FoundBot) => Promise<unknown>
  demo: () => boolean
  /** A port to use instead of the setting (a test's). */
  port?: number | undefined
  /** The floating window's hand-over, looked up when the door starts (it needs this door's link). */
  float: () => { mac: boolean; open(board?: WindowBoard, allowed?: () => boolean): Promise<string> }
  log: (line: string) => void
}

export function doorHost(o: DoorHostOptions) {
  let local: Door | null = null
  const start = async () => {
    try {
      const page = await readFile(new URL('../../editor/web.html', import.meta.url), 'utf8')
      const data = doorData({
        read: o.read,
        discovery: o.discovery,
        log: o.log,
        overviews: o.overviews,
        jump: async (found, number) => {
          if (number === undefined) await o.openTab(found)
          else await openItem(o.opener, found.bot.id, number)
        },
      })
      const listener = makeDoor({
        page,
        data,
        tickets: o.tickets,
        seconds: () => Number(o.settings().webLiveSeconds),
        log: o.log,
        answers: o.answers,
        demo: o.demo,
        float: { mac: () => o.float().mac, open: (board, allowed) => o.float().open(board, allowed) },
        alert: (text) =>
          void o.orca.host.call('notifications.show', { title: 'Kanban for Bot', body: text }).catch(() => undefined),
      })
      local = await listener.start(o.port ?? (Number(o.settings().localPort) || LOCAL_PORT))
      o.log(`door: listening on 127.0.0.1:${local.port}`)
    } catch (error) {
      o.log(`door: could not start: ${error instanceof Error ? error.message : 'error'}`)
    }
  }
  const link = (): DoorLink | null =>
    local && {
      origin: local.origin,
      pingKey: local.pingKey,
      // The right to answer is given by the button, and only while the setting is on.
      issue: (holder, board, allowed) =>
        o.tickets.issue(
          undefined,
          !o.demo() && o.answers.settings().answers && (!allowed || allowed()) ? ['read', 'answer'] : ['read'],
          answerHours(o.settings().answersHours),
          holder,
          board,
        ),
      end: (id: string) => o.tickets.endFrom(id),
      exchanged: (id: string, ms: number) => o.tickets.wait(id, ms),
    }
  return { start, link, close: () => void local?.close() }
}
