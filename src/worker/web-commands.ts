// The status bar button and the commands around the web board: which bot, starting the board where
// that bot lives, opening it in the browser, and saying in place what went wrong.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Discovery, FoundBot } from './discovery'
import type { Opener } from './jump'
import { launcher } from './launcher'
import { focusedBot } from './open-board'
import type { Cached } from './read-bot'
import type { WebBoard } from './web'

export interface WebCommandOptions {
  orca: OrcaWorkerApi
  web: WebBoard
  read: Cached
  discovery: Discovery
  status: { clearAlert(): void }
  opener: Opener
  log: (line: string) => void
  demo: () => boolean
  defaultBot: () => string
  /** Logs, turns the named status bar item red and notifies; returns the message. */
  report(error: unknown, item?: string): Promise<string>
}

const BUTTON = 'web'

export function webCommands(o: WebCommandOptions) {
  const { orca, web, log } = o

  async function button(text: string, tooltip = 'Open the bot’s Kanban board in your browser') {
    await orca.host
      .call('statusBar.update', { id: BUTTON, text, icon: 'layers', tone: 'neutral', tooltip })
      .catch((error: unknown) => log(`statusBar.update failed: ${String(error)}`))
  }

  async function noBots(): Promise<never> {
    const why = o.discovery.problems().join('; ')
    throw Error(
      'Found no bots on this computer or a paired Orca server.' +
        (why ? ` Could not read: ${why}.` : ' Check that the server with your bots is paired and connected.'),
    )
  }

  /** The bot in front of the owner, else the default bot, else the only one; null when unclear.
   *  Asked for by a press, so nothing remembered from earlier counts. */
  async function current(): Promise<{ found: FoundBot | null; all: FoundBot[] }> {
    o.discovery.forget()
    const focused = await focusedBot(orca, o.read, o.discovery, log)
    if (focused) return { found: focused, all: [] }
    const all = await o.discovery.all()
    if (!all.length) return noBots()
    const wanted = o.defaultBot()
    const found = (wanted && all.find((f) => f.bot.name === wanted)) || (all.length === 1 ? all[0]! : null)
    return { found, all }
  }

  /** Starts (or finds) the board where the bot lives and returns the link with its key. */
  async function link(found: FoundBot): Promise<string> {
    await button('Kanban: starting…', `Starting the board on ${found.host.label}`)
    try {
      const board = await web.open(found)
      o.status.clearAlert()
      await button('Kanban')
      return `${board.origin}/#k=${board.key}&bot=${encodeURIComponent(found.bot.id)}${o.demo() ? '&demo=1' : ''}`
    } catch (error) {
      await o.report(error, BUTTON)
      throw error
    }
  }

  const chooser = launcher({
    go: async (botId) => {
      o.discovery.forget()
      return link(await o.discovery.find(botId))
    },
    log,
  })

  /** Shows why the board did not open, in the browser, with a retry. */
  async function failed(message: string, found: FoundBot | null) {
    try {
      const retry = found ? { botId: found.bot.id, name: found.bot.name } : null
      await o.opener(await chooser.show({ kind: 'error', message, retry }))
    } catch (error) {
      log(`launcher: ${String(error)}`)
    }
    return message
  }

  async function open(chosen?: FoundBot): Promise<string> {
    let found = chosen ?? null
    try {
      if (!found) {
        const now = await current()
        found = now.found
        if (!found) {
          await o.opener(await chooser.show({ kind: 'choose', bots: now.all }))
          return 'Choose a bot in the browser.'
        }
      }
    } catch (error) {
      return failed(await o.report(error, BUTTON), null)
    }
    let url: string
    try {
      url = await link(found)
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error), found)
    }
    try {
      await o.opener(url)
    } catch (error) {
      // The key stays out of logs and error texts.
      return failed(
        await o.report(
          Error(`The board is running, but this computer could not open a browser: ${String(error).split('#')[0]}`),
          BUTTON,
        ),
        found,
      )
    }
    log(`web: opened ${found.bot.name}'s board in the browser`)
    return `Opened ${found.bot.name}'s board in the browser.`
  }

  /** For commands that need one bot and have no page to ask on. */
  async function require(): Promise<FoundBot> {
    const { found, all } = await current()
    const target = found ?? all[0]
    if (!target) return noBots()
    return target
  }

  /** Ends the board server on every computer that has bots. */
  async function stop(): Promise<string> {
    o.discovery.forget()
    const all = await o.discovery.all()
    if (!all.length) return noBots()
    const hosts = new Map(all.map((f) => [f.host.key, f]))
    const done: string[] = []
    const failures: string[] = []
    for (const found of hosts.values())
      await web.stop(found).then(
        () => done.push(found.host.label),
        (error: unknown) => failures.push(error instanceof Error ? error.message : String(error)),
      )
    if (failures.length) throw Error(failures.join(' '))
    const text = `The web board is stopped on ${done.join(', ')}.`
    await orca.host
      .call('notifications.show', { title: 'Kanban for Bot', body: text })
      .catch((error: unknown) => log(`notifications.show failed: ${String(error)}`))
    return text
  }

  return { open, require, stop, close: () => chooser.close() }
}
