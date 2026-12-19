import type { Words } from '../src/core/labels'
import type { Counter, Need, Overview, OverviewAgent, OverviewBot } from '../src/core/overview'
import type { AnswerState } from './answer-state'

export interface AgentsActions {
  /** Hands the item (or, without a number, the bot's home) to Orca's own view, where it is answered. */
  openItem(bot: OverviewBot, number?: number): void
  /** Shows the question card of an item (and opens it on a narrow screen). */
  showNeed(bot: OverviewBot, number: number): void
  setFilter(filter: Counter | 'all'): void
  toggleNeed(key: string): void
  toggleEarlier(botId: string): void
  /** The one-bot board of this bot, when the page can show it. */
  showBoard?(bot: OverviewBot): void
  retry(): void
  /** Ends this page's right to answer ("Block answers"). Not offered where there is no session. */
  blockAnswers?(): void
}

export interface AgentsCtx {
  overview: Overview
  w: Words
  locale: string
  now: number
  filter: Counter | 'all'
  /** Question cards the owner opened on a narrow screen. */
  open: Set<string>
  act: AgentsActions
  /** What the owner has picked and typed for each question, and how sending went. */
  answers: AnswerState
  /** The page can reach the plugin right now (the last read worked). */
  online: boolean
}

export const needKey = (bot: OverviewBot, need: Need) => bot.hostKey === 'local' ? `${bot.id}:${need.uid}` : JSON.stringify([bot.hostKey, bot.id, need.uid])

/** What the page reads of a bot beyond the shared type (all optional: an older server leaves them out). */
export type BotExtras = {
  earlierFailed?: number
  live?: { ok: false; lastOkAt?: number }
  cut?: boolean
}
export const extrasOf = (bot: OverviewBot) => bot as OverviewBot & BotExtras

/** An agent that waits in Orca, listed under "Answered in Orca only": one stuck on a permission
 *  prompt, also when a question of the same chat keeps its row at "needs you". */
export const inOrcaOnly = (row: OverviewAgent) =>
  row.state === 'needs_orca' || (row.state === 'needs_you' && !!(row as OverviewAgent & { prompt?: unknown }).prompt)

/** The one number for "waits for you": question cards plus agents that wait in Orca (counted once). */
export const needsCount = (overview: Overview) =>
  overview.bots.reduce((n, b) => n + b.needs.length + b.agents.filter((a) => a.state === 'needs_orca').length, 0)

export const incomplete = (o: Overview) => o.incomplete || o.bots.some((b) => !b.ok || b.live?.ok === false)

/** How long without fresh data counts as a computer gone quiet: about three of the page's asks. */
export const quietMs = (overview: Overview, fallbackSeconds = 5) =>
  Math.max(20, 3 * (overview.poll ?? fallbackSeconds)) * 1000

/**
 * The computers the picture on screen has no fresh data from, and since when. The age is the age of
 * the data, not of the answer: the plugin answers at once from its last finished read when a computer
 * is slow, and a bot it could not read keeps its last questions on screen with the time they are from.
 * `null` while the data is fresh.
 */
export function quiet(overview: Overview, now: number): { since: number; computers: string[] } | null {
  const limit = quietMs(overview)
  const label = (b: OverviewBot) => b.host ?? ''
  const named = (bots: OverviewBot[]) => [...new Set(bots.map(label).filter(Boolean))]
  const dataAt = overview.dataAt ?? overview.at
  if (now - dataAt > limit) return { since: dataAt, computers: named(overview.bots) }
  const old = overview.bots.filter((b) => !b.ok && b.lastOkAt !== undefined && now - b.lastOkAt > limit)
  if (!old.length) return null
  return { since: Math.min(...old.map((b) => b.lastOkAt!)), computers: named(old) }
}
