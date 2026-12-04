// The small file that puts a bot's board in the bot's own workspace, beside its chats. Orca opens
// it in this plugin's editor; the file only says whose board it is.
export const BOARD_FILE = 'Tasks.botboard'
// The plugin's former id, kept so board files made before the rename still open.
export const BOARD_KIND = 'orca-bot-task-board'

export interface BoardFile {
  bot: string
  botId: string
  /** Where the bot lived when the file was made; informational, the worker finds the bot by id. */
  host?: string
  /** Show the built-in demo board instead of reading the bot. */
  demo?: boolean
  /** Demo files only: the view to open at (filter, range, expanded cards, the open drawer), so a
   *  demo or a screenshot shows a given state without clicks. */
  view?: Record<string, unknown>
}

export function serializeBoardFile(file: BoardFile): string {
  return (
    JSON.stringify(
      {
        kind: BOARD_KIND,
        version: 1,
        bot: file.bot,
        botId: file.botId,
        ...(file.host ? { host: file.host } : {}),
        ...(file.demo ? { demo: true } : {}),
        note: 'Opens the Kanban for Bot plugin view of this bot. Read-only; safe to delete.',
      },
      null,
      2,
    ) + '\n'
  )
}

export function parseBoardFile(text: string): BoardFile | { error: string } {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { error: 'This file is not a board file (invalid JSON).' }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'This file is not a board file.' }
  const v = value as Record<string, unknown>
  if (v.kind !== BOARD_KIND) return { error: 'This file is not a Kanban for Bot file.' }
  if (typeof v.botId !== 'string' || !v.botId || typeof v.bot !== 'string')
    return { error: 'The board file names no bot.' }
  return {
    bot: v.bot,
    botId: v.botId,
    ...(typeof v.host === 'string' ? { host: v.host } : {}),
    ...(v.demo === true ? { demo: true } : {}),
    ...(v.demo === true && v.view && typeof v.view === 'object' && !Array.isArray(v.view)
      ? { view: v.view as Record<string, unknown> }
      : {}),
  }
}
