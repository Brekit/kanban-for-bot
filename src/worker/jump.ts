// Takes the owner from a card to where Orca lets them act on it.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { itemLink } from '../core/board'

export type Opener = (url: string) => Promise<void>

/** Hands a link to the OS on this computer: an `http://` one opens in the browser, an `orca://` one
 *  in the Orca app the owner is looking at, even when the bot lives on a paired server. */
export const systemOpener: Opener = async (url) => {
  const [command, ...args] =
    process.platform === 'darwin'
      ? ['open']
      : process.platform === 'win32'
        ? // `explorer` drops the fragment of a link, which is where the board's key is.
          ['rundll32', 'url.dll,FileProtocolHandler']
        : ['xdg-open']
  await promisify(execFile)(command!, [...args, url], { timeout: 10_000 })
}

/** Orca's item view: the question with its quick replies and the reply box, beside a link to the
 *  item's chat. `orca://bot/<id>?botItem=<n>` resolves the bot on whichever computer owns it. */
export async function openItem(open: Opener, botId: string, number: number) {
  await open(itemLink(botId, number))
  return `Opened item #${number} in Orca.`
}
