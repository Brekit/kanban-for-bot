import { words } from '../src/core/labels'
import { h } from './dom'

// A transition retires this document. Keep late completions in its detached tree, never in the sample.
export const retired = new AbortController()
export function hideLive(locale: string) {
  if (retired.signal.aborted) return
  retired.abort()
  document.title = 'Kanban for Bot'
  document.body.replaceChildren(h('div.message', { role: 'status' }, words(locale).demoChanged))
}
