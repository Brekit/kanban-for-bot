// The local picker and the page's view preference. A window hand-over does not change other tabs.
import { runsInWindow, words } from '../src/core/labels'
import type { WebBot } from '../src/core/web'
import { h } from './dom'

export const WINDOW_VIEW_KEY = 'kanban-for-bot:window-view'
let windowView: string | null = null
export function restoreWindowView() {
  windowView = sessionStorage.getItem(WINDOW_VIEW_KEY)
}
export function selectBoard() {
  windowView = 'board'
  sessionStorage.setItem(WINDOW_VIEW_KEY, windowView)
}

export function picker(bots: WebBot[], botId: string, params: URLSearchParams): HTMLElement {
  const select = h(
    'select.bot-picker',
    {
      'aria-label': words(navigator.language).pickBot,
      onchange: (event: Event) => {
        params.set('bot', (event.target as HTMLSelectElement).value)
        // The address keeps the bot, never the key; the key is read again from the session.
        history.replaceState(null, '', location.pathname + location.search + '#' + params.toString())
        location.reload()
      },
    },
    bots.map((b) => h('option', { value: b.id }, b.hostLabel ? `${b.name} · ${b.hostLabel}` : b.name)),
  ) as HTMLSelectElement
  select.value = botId
  return select
}

const stored = (name: string) => 'kanban-for-bot:' + name
export const viewStorage = (awaitingRoster: () => boolean) => ({
  async get(name: string) {
    if (name === 'view-mode' && awaitingRoster()) return 'agents'
    if (name === 'view-mode' && windowView) return windowView
    try {
      return JSON.parse(localStorage.getItem(stored(name)) ?? 'null') as unknown
    } catch {
      return null
    }
  },
  async set(name: string, value: unknown) {
    try {
      if (name === 'view-mode' && runsInWindow() && (value === 'board' || value === 'agents')) {
        windowView = value
        sessionStorage.setItem(WINDOW_VIEW_KEY, value)
      }
      localStorage.setItem(stored(name), JSON.stringify(value))
    } catch {
      // A private window: the view is simply not remembered.
    }
  },
})
