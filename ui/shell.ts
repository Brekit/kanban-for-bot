// The frame around both views: the Agents | Board switch with the count of what needs the owner,
// when the picture was last refreshed, and a place for what went wrong. Built once.
import type { Words } from '../src/core/labels'
import { h, icon } from './dom'
import { setText } from './keyed'

export type View = 'agents' | 'board'

export function createShell(root: HTMLElement, w: () => Words, on: { view(v: View): void; refresh(): void }) {
  const float = h('button.ghost.float-btn', { type: 'button', hidden: true })
  const agentsTab = h(
    'button.vtab',
    { type: 'button', role: 'tab', onclick: () => on.view('agents') },
    h('span.vtab-name'),
    h('span.vtab-count'),
  )
  const boardTab = h(
    'button.vtab',
    { type: 'button', role: 'tab', onclick: () => on.view('board') },
    h('span.vtab-name'),
  )
  // Not a live region: its seconds tick every second. A change of state is announced by the banner.
  const live = h('span.live', null, h('span.cdot'), h('span.live-text'))
  const refresh = h(
    'button.icon-btn',
    { type: 'button', 'aria-label': w().refresh, title: w().refresh, onclick: on.refresh },
    icon('refresh'),
  )
  const banner = h('div.banner', { role: 'alert', hidden: true })
  const bar = h(
    'header.viewbar',
    null,
    h('div.vtabs', { role: 'tablist' }, agentsTab, boardTab),
    h('span.spacer'),
    live,
    float,
    refresh,
  )
  const agentsHost = h('div.view-agents')
  const boardHost = h('div.view-board')
  root.replaceChildren(bar, banner, agentsHost, boardHost)

  return {
    agentsHost,
    boardHost,
    setView(view: View) {
      agentsHost.hidden = view !== 'agents'
      boardHost.hidden = view !== 'board'
      root.classList.toggle('on-agents', view === 'agents')
      agentsTab.setAttribute('aria-selected', String(view === 'agents'))
      boardTab.setAttribute('aria-selected', String(view === 'board'))
      setText(agentsTab.querySelector('.vtab-name')!, w().vAgents)
      setText(boardTab.querySelector('.vtab-name')!, w().vBoard)
    },
    /** The "Floating window" button: shown only where it can work; `null` hides it. */
    setFloat(click: (() => void) | null) {
      float.hidden = click === null
      float.onclick = click
      float.textContent = w().floatButton
      float.title = w().floatTitle
    },
    setNeeds(count: number) {
      const el = agentsTab.querySelector<HTMLElement>('.vtab-count')!
      el.hidden = count === 0
      setText(el, String(count))
    },
    setLive(text: string, ok: boolean) {
      live.classList.toggle('bad', !ok)
      setText(live.querySelector('.live-text')!, text)
    },
    /** What went wrong, with the last picture still on screen; `null` clears it. */
    setBanner(text: string | null, retry?: () => void) {
      banner.hidden = text === null
      banner.replaceChildren(
        ...(text === null
          ? []
          : retry
            ? [h('span', null, text), h('button.ghost', { type: 'button', onclick: retry }, w().retry)]
            : [h('span', null, text)]),
      )
    },
  }
}
