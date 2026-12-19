// "Agent now" in the task's side panel: what the agents working on this task are doing this moment.
import { fill } from '../src/core/labels'
import { age } from './age'
import { askedLine, stateWord } from './agent-row'
import type { Ctx } from './context'
import { h } from './dom'

export function agentNow(taskNumber: number, ctx: Ctx): HTMLElement | null {
  const rows = (ctx.agentsOf?.agents ?? []).filter((a) => a.item?.number === taskNumber).slice(0, 4)
  if (!rows.length) return null
  const { w, now, locale } = ctx
  return h(
    'section.d-section',
    null,
    h('h3', null, w.agentNow),
    rows.map((a) =>
      h(
        'div.agent-now',
        null,
        h('p.d-strong', null, `${a.kind === 'home' ? w.home : a.title} · ${stateWord(w, a, now, locale)}`),
        a.updatedAt
          ? h('p.muted', null, fill(w.lastNews, { t: fill(w.ago, { t: age(a.updatedAt, now, locale) }) }))
          : null,
        a.asked ? h('p', null, askedLine(a, w)) : null,
        a.said ? h('p', null, `${w.said} ${a.said}`) : null,
        a.tool ? h('p', null, h('code.tool', null, a.tool.name), ' ', h('span.tool-input', null, a.tool.input)) : null,
        a.children ? h('p.muted', null, `+${a.children}`) : null,
      ),
    ),
  )
}
