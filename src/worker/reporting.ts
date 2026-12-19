// What the commands do around a body of work: say what went wrong where the owner will see it, and put
// the status bar back when it worked.
import type { OrcaWorkerApi } from 'orca/worker'
import { clip, type needsYouStatus } from './status'

export function reporting(orca: OrcaWorkerApi, status: ReturnType<typeof needsYouStatus>, log: (line: string) => void) {
  /** A failure the owner must see: the plugin log, a red status bar item in Orca's window, and
   *  an OS notification (which macOS may not show while Orca is in front). */
  const report = async (error: unknown, item?: string) => {
    const text = error instanceof Error ? error.message : String(error)
    log(`failed: ${text}`)
    await status.alert('Kanban for Bot: could not open', text, item)
    const shown = (await orca.host
      .call('notifications.show', { title: 'Kanban for Bot could not open the board', body: clip(text, 1000) })
      .catch((e: unknown) => (log(`notifications.show failed: ${String(e)}`), null))) as { delivered?: boolean } | null
    if (shown && shown.delivered === false) log('notifications.show: the system did not show the notification')
    return text
  }
  /** A finished open: log it and put the status bar back from any earlier alert. */
  function succeeded(text: string) {
    log(text)
    status.clearAlert()
    void status.refresh().catch((e: unknown) => log(String(e)))
    return text
  }
  const command = (name: string, body: () => Promise<string>) =>
    orca.commands.register(name, async () => {
      log(`${name}: start`)
      if (name !== 'kanban-for-bot.stop') status.resume()
      status.clearAlert()
      try {
        return succeeded(await body())
      } catch (error) {
        return report(error)
      }
    })
  const button = (name: string, body: () => Promise<string>) =>
    orca.commands.register(name, async () => {
      log(`${name}: start`)
      if (name !== 'kanban-for-bot.needs-you') status.resume()
      status.clearAlert()
      return await body()
    })
  return { report, succeeded, command, button }
}
