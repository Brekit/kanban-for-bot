// The editor ↔ worker contract. Both sides import it, so names and shapes are type-checked.
import type { AnswerReply } from './core/answer'
import type { ClosedRange, Snapshot } from './core/model'
import type { Overview } from './core/overview'

export type BoardReply = { rev: string; snapshot: Snapshot; demo?: boolean } | { rev: string; chunks: number }
export type OverviewReply = { overview: Overview } | { rev: string; chunks: number }
export interface WindowBoard {
  botId: string
  hostKey: string
}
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
    'board.mode': { input: Record<string, never>; output: { demo: boolean } }
    'board.get': { input: BoardTarget & { range: ClosedRange; fresh?: boolean }; output: BoardReply }
    /** The Agents page: every bot's agents and questions. `since` is the `rev` the page already has. */
    'overview.get': { input: { since?: string | null; demo?: boolean }; output: OverviewReply }
    'board.chunk': { input: { rev: string; index: number }; output: { data: string } }
    'board.visibility': { input: BoardTarget & { visible: boolean }; output: null }
    'board.refresh': { input: BoardTarget; output: null }
    'board.open': { input: OpenRequest; output: string }
    /** An answer to a bot's question. The worker checks it as strictly as the door does. */
    'answer.send': { input: unknown; output: AnswerReply }
    /** An answering page revokes answering on every active page. */
    'answer.block': { input: Record<string, never>; output: null }
    /** Whether the floating window can exist here (macOS), so the page shows its button. */
    'float.state': { input: Record<string, never>; output: { mac: boolean } }
    /** The page's "Floating window" button: hands the page to the window; the text says how it went. */
    'float.open': { input: Partial<WindowBoard>; output: { text: string } }
  }
  interface PluginPanelEvents {
    'board.changed': { botId: string; rev: string; demo?: boolean }
  }
}
