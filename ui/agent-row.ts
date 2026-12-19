// One agent in a bot's list: two lines, the state always as icon, word and time together.
import { fill, type Words } from '../src/core/labels'
import { type AgentState, type OverviewAgent, type OverviewBot } from '../src/core/overview'
import { age } from './age'
import type { AgentsCtx } from './agents-types'
import { h, icon, statusGlyph } from './dom'
import { setText } from './keyed'

function glyph(state: AgentState): SVGSVGElement {
  switch (state) {
    case 'needs_you':
      return icon('question', 'g-needs')
    case 'needs_orca':
      return icon('lock', 'g-needs')
    case 'working':
      return statusGlyph('working', 0.5)
    case 'quiet':
      return statusGlyph('working', 0.25)
    case 'watching':
      return icon('clock', 'g-wait')
    case 'waiting':
      return icon('clock', 'g-wait')
    case 'failed':
      return statusGlyph('failed', 1)
    case 'interrupted':
      return icon('block', 'g-bad')
    case 'never_started':
      return statusGlyph('missing', 0)
    case 'done':
      return statusGlyph('done', 1)
    default:
      return statusGlyph('planned', 0)
  }
}

export function stateWord(w: Words, row: OverviewAgent, now: number, locale: string): string {
  const word: Record<AgentState, string> = {
    needs_you: w.sNeedsYou,
    needs_orca: w.sNeedsOrca,
    working: w.sWorking,
    quiet: fill(w.sQuiet, { n: age(row.updatedAt, now, locale) }),
    watching: w.sWatching,
    waiting: w.sWaiting,
    failed: w.sFailed,
    interrupted: w.sInterrupted,
    never_started: w.sNeverStarted,
    idle: w.sIdle,
    done: w.sDone,
  }
  return word[row.state]
}

/** Time shown beside the word: how long it has waited, or how long since its last news. */
export function stateTime(row: OverviewAgent, now: number, locale: string): string {
  const quiet = row.state === 'quiet'
  const at = quiet
    ? null
    : row.state === 'working' || row.state === 'watching'
      ? row.updatedAt
      : (row.since ?? row.updatedAt)
  return age(at, now, locale)
}

/** What the agent last asked, or (when the last message is the answer this board sent) what was answered. */
export const askedLine = (row: OverviewAgent, w: Words) => `${row.askedBy === 'board' ? w.boardAnswered : w.asked} ${row.asked}`

function detail(row: OverviewAgent, w: Words): [string, string] | null {
  if (row.tool && row.state === 'working') return ['tool', `${row.tool.name}\u0000${row.tool.input}`]
  if (row.reason) return ['reason', `${w.reasonLine} ${row.reason}`]
  if (row.waitsOn) return ['text', `${w.waitsOnLine} ${row.waitsOn}`]
  if (row.asked && (row.state === 'needs_you' || row.state === 'needs_orca')) return ['text', askedLine(row, w)]
  if (row.tool) return ['tool', `${row.tool.name}\u0000${row.tool.input}`]
  if (row.said) return ['text', `${w.said} ${row.said}`]
  return null
}

export function makeRow(): HTMLElement {
  return h(
    'div.arow',
    null,
    h(
      'div.l1',
      null,
      h('span.glyph-slot'),
      h('span.kind-slot'),
      h('strong.a-title'),
      h('span.tag.a-agent'),
      h('span.a-kids'),
      h('span.spacer'),
      h('span.a-word'),
      h('span.a-when'),
    ),
    h('div.l2', null, h('span.a-num'), h('span.a-detail'), h('span.spacer'), h('span.a-action')),
  )
}

export function updateRow(el: HTMLElement, ctx: AgentsCtx, bot: OverviewBot, row: OverviewAgent) {
  const { w, now, locale } = ctx
  el.className = `arow s-${row.state} k-${row.kind}${row.parent ? ' indent' : ''}`
  const sig = `${row.state}|${row.kind}`
  const slot = el.querySelector('.glyph-slot')!
  if (slot.getAttribute('data-sig') !== sig) {
    slot.setAttribute('data-sig', sig)
    slot.replaceChildren(glyph(row.state))
    el.querySelector('.kind-slot')!.replaceChildren(
      icon(row.kind === 'home' ? 'home' : row.kind === 'chat' ? 'chat' : 'branch', 'kind'),
    )
  }
  setText(el.querySelector('.a-title')!, row.kind === 'home' ? w.home : row.title)
  const tag = el.querySelector<HTMLElement>('.a-agent')!
  tag.hidden = !row.agent
  setText(tag, row.agent ?? '')
  const kids = el.querySelector<HTMLElement>('.a-kids')!
  kids.hidden = !row.children
  setText(kids, row.children ? `+${row.children}` : '')
  setText(el.querySelector('.a-word')!, stateWord(w, row, now, locale))
  setText(el.querySelector('.a-when')!, stateTime(row, now, locale))
  setText(el.querySelector('.a-num')!, row.item ? `#${row.item.number}` : '')
  const d = detail(row, w)
  const text = el.querySelector('.a-detail')!
  const dsig = d ? d.join('|') : ''
  if (text.getAttribute('data-sig') !== dsig) {
    text.setAttribute('data-sig', dsig)
    if (!d) text.replaceChildren()
    else if (d[0] === 'tool') {
      const [name, input] = d[1].split('\u0000')
      text.replaceChildren(h('code.tool', null, name), ' ', h('span.tool-input', null, input ?? ''))
    } else text.replaceChildren(d[1])
  }
  const action = el.querySelector('.a-action')!
  const wants = row.state === 'needs_you' && row.item ? row.item.number : null
  if (action.getAttribute('data-sig') !== String(wants)) {
    action.setAttribute('data-sig', String(wants))
    action.replaceChildren(
      ...(wants === null
        ? []
        : [h('button.ans-pill', { type: 'button', onclick: () => ctx.act.showNeed(bot, wants) }, w.answerShort)]),
    )
  }
}
