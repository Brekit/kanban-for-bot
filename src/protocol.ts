// The editor ↔ worker contract. Both sides import it, so names and shapes are type-checked.
import type { ClosedRange, Snapshot } from './core/model'

export type BoardReply = { rev: string; snapshot: Snapshot } | { rev: string; chunks: number }
export interface BoardTarget {
  botId: string
  bot: string
  /** The board file asks for demo data (`"demo": true`). */
  demo?: boolean
}
export interface OpenRequest extends BoardTarget {
  /** `item`: Orca's item view (question, quick replies, link to its chat); `home`: the bot's workspace. */
  kind: 'item' | 'home'
  number?: number
}

/** Orca refuses a worker reply over 1 MiB (PLUGIN_PANEL_RESULT_MAX_BYTES), counted in UTF-8 bytes.
 *  A whole board goes in one reply up to `replyBytes`; larger ones in chunks of `chunkChars`
 *  characters, which stay under the cap even if every character took three bytes. */
export const replyBytes = 768 * 1024
export const chunkChars = 300 * 1024

declare module 'orca' {
  interface PluginRequests {
    'board.get': { input: BoardTarget & { range: ClosedRange; fresh?: boolean }; output: BoardReply }
    'board.chunk': { input: { rev: string; index: number }; output: { data: string } }
    'board.visibility': { input: BoardTarget & { visible: boolean }; output: null }
    'board.refresh': { input: BoardTarget; output: null }
    'board.open': { input: OpenRequest; output: string }
  }
  interface PluginPanelEvents {
    'board.changed': { botId: string; rev: string }
  }
}
