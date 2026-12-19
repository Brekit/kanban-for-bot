import type { ClosedRange, Snapshot, Task } from '../src/core/model'
import type { Words } from '../src/core/labels'
import type { OverviewBot } from '../src/core/overview'

export interface ViewState {
  filter: string
  range: ClosedRange
  expanded: number[]
  selected: { number: number; worker?: string } | null
}

export interface Actions {
  select(number: number, worker?: string): void
  close(): void
  toggle(number: number): void
  answer(task: Task): void
  openHome(): void
  setFilter(filter: string): void
  setRange(range: ClosedRange): void
  refresh(): void
}

export interface Ctx {
  snapshot: Snapshot
  w: Words
  locale: string
  now: number
  state: ViewState
  act: Actions
  /** The web page's bot switcher, in place of the bot's name. */
  picker?: () => HTMLElement
  /** What the Agents page last saw of this bot: the side panel's "Agent now". */
  agentsOf?: OverviewBot
}
