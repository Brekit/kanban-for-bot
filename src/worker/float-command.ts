// The floating window as the plugin's commands and pages ask for it: the palette command, the page's
// "Floating window" button and the Kanban button when the setting says `float`. All run the same hand-over.
import { FloatError, handOver, INSTALL_HELP, NOT_INSTALLED } from './float'
import type { WindowBoard } from '../protocol'
import type { DoorLink } from './web-commands'

export interface FloatCommandOptions {
  settings: () => Record<string, unknown>
  door: () => DoorLink | null
  notify: (text: string) => void
  log: (line: string) => void
  platform?: string
  /** The home folder; a test brings a temporary one. */
  home?: string
  /** Reads an Info.plist key; a test brings one that finds no app. */
  plistValue?: (plist: string, key: string) => Promise<string | null>
}

export function floatCommands(o: FloatCommandOptions) {
  const mac = (o.platform ?? process.platform) === 'darwin'
  const hand = (board?: WindowBoard, allowed?: () => boolean, notify = false) =>
    handOver({
      configured: String(o.settings().floatAppPath || ''),
      door: o.door,
      ...(board ? { bot: board.botId, hostKey: board.hostKey } : {}),
      ...(allowed ? { allowed } : {}),
      ...(notify ? { notify: o.notify } : {}),
      log: o.log,
      ...(o.platform ? { platform: o.platform } : {}),
      ...(o.home ? { home: o.home } : {}),
      ...(o.plistValue ? { plistValue: o.plistValue } : {}),
    })
  return {
    mac,
    /** For the command: the owner's text, or a throw with it. */
    open: async () => (await hand(undefined, undefined, true)).text,
    /** For a place that falls back: what happened, and whether the window got the page. */
    tried: async (board?: WindowBoard, allowed?: () => boolean): Promise<{ ok: boolean; text: string }> =>
      hand(board, allowed).catch((error: unknown) => {
        if (error instanceof FloatError)
          return { ok: false, text: error.message === INSTALL_HELP ? NOT_INSTALLED : error.message }
        o.log('float: the hand-over failed')
        return { ok: false, text: 'The floating window could not be opened.' }
      }),
  }
}
