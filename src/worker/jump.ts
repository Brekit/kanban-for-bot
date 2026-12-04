// Takes the owner from a card to where Orca lets them act on it.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { itemLink } from '../core/board'

export type Opener = (url: string) => Promise<void>

/** Hands an `orca://` link to the OS, which gives it to the Orca app on this computer: the app the
 *  owner is looking at, even when the bot lives on a paired server. */
export const systemOpener: Opener = async (url) => {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
  await promisify(execFile)(command, [url], { timeout: 10_000 })
}

/** Orca's item view: the question with its quick replies and the reply box, beside a link to the
 *  item's chat. `orca://bot/<id>?botItem=<n>` resolves the bot on whichever computer owns it. */
export async function openItem(open: Opener, botId: string, number: number) {
  await open(itemLink(botId, number))
  return `Opened item #${number} in Orca.`
}
