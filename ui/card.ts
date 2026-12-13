// A card: Linear-style sub-issue counter and expandable child list, blockers, and for Needs you the
// question with its quick replies and a one-click way to answer.
import { blockers, progress, snoozed, type Blocker } from '../src/core/board'
import { isClosed, isLiveWorker, type Task, type Worker, type WorkspaceNode } from '../src/core/model'
import type { Words } from '../src/core/labels'
import type { Ctx } from './context'
import { ago, h, icon, statusGlyph, plain, when } from './dom'

export function workerKind(w: Worker) {
  if (w.neverStarted) return 'failed'
  return w.state === 'completed' ? 'done' : w.state === 'working' || w.state === 'unknown' ? 'working' : w.state
}
export const workerGlyph = (w: Worker) =>
  statusGlyph(workerKind(w), w.state === 'working' ? 0.5 : isLiveWorker(w.state) ? 0 : 1)

export function chatChip(task: Task, w: Words) {
  if (!task.chat) return null
  const name = task.chat.kind === 'home' ? 'home' : task.chat.kind === 'automation' ? 'bolt' : 'chat'
  return h(
    'span.chat-chip',
    { title: w.chatLabel + ': ' + task.chat.title },
    icon(name),
    h('span', null, task.chat.title),
  )
}

const blockerIcon: Record<Blocker['kind'], string> = {
  question: 'question',
  wait: 'clock',
  snooze: 'moon',
  worker: 'block',
  agent: 'user',
  chat: 'user',
  dependency: 'layers',
  gate: 'question',
  human: 'user',
}
export function blockerLabel(b: Blocker, w: Words, locale: string) {
  if (b.kind === 'snooze') return `${w.snoozed} ${when(Date.parse(b.text), locale)}`
  const prefix = {
    question: w.question,
    wait: w.waitsOn,
    worker: w.failed,
    agent: w.agent,
    chat: w.chat,
    dependency: w.dependency,
    gate: w.gate,
    human: w.human,
  }[b.kind]
  return b.kind === 'question' ? b.text : `${prefix}: ${b.text}`
}
export function blockerList(list: Blocker[], ctx: Ctx, limit = 3) {
  if (!list.length) return null
  const shown = list.slice(0, limit)
  return h(
    'div.blockers',
    { role: 'list', 'aria-label': ctx.w.blocked },
    shown.map((b) =>
      h(
        `div.blocker.blocker-${b.kind}`,
        { role: 'listitem', title: blockerLabel(b, ctx.w, ctx.locale) },
        icon(blockerIcon[b.kind]),
        h('span', null, blockerLabel(b, ctx.w, ctx.locale)),
      ),
    ),
    list.length > limit ? h('div.blocker.more', null, `+${list.length - limit}`) : null,
  )
}

export function questionBox(task: Task, ctx: Ctx, full = false) {
  const q = task.question
  if (task.status !== 'needs_you') return null
  const decisions = q?.decisions ?? []
  return h(
    'div.question',
    null,
    h('div.question-text', { class: full ? '' : 'clamp-4' }, q?.text ? plain(q.text) : ctx.w.question),
    decisions.map((d) =>
      h(
        'div.decision',
        null,
        d.question && decisions.length > 1 ? h('div.decision-q', null, plain(d.question)) : null,
        h(
          'div.replies',
          { 'aria-label': ctx.w.replies },
          d.replies.map((r) =>
            h(
              'button.reply',
              {
                type: 'button',
                class: r.recommended ? 'recommended' : '',
                title: (r.detail ? r.detail + ' · ' : '') + ctx.w.answer,
                onclick: (e: Event) => {
                  e.stopPropagation()
                  ctx.act.answer(task)
                },
              },
              r.recommended ? icon('star') : null,
              r.label,
            ),
          ),
        ),
      ),
    ),
    h(
      'button.answer',
      {
        type: 'button',
        onclick: (e: Event) => {
          e.stopPropagation()
          ctx.act.answer(task)
        },
      },
      ctx.w.answer,
      icon('external'),
    ),
  )
}

function agentDots(node: WorkspaceNode) {
  return node.agents.map((a) => h(`span.agent-dot.agent-${a.state}`, { title: `${a.title ?? 'agent'}: ${a.state}` }))
}
export function workspaceTree(node: WorkspaceNode | null, depth = 0): HTMLElement | null {
  if (!node) return null
  return h(
    'div.ws',
    { style: `--depth:${depth}` },
    h('div.ws-row', null, icon('branch'), h('span.ws-name', null, node.name), agentDots(node)),
    node.children.map((c) => workspaceTree(c, depth + 1)),
  )
}

export function subIssues(task: Task, ctx: Ctx) {
  return h(
    'div.subissues',
    { role: 'list' },
    task.workers.length
      ? [...task.workers]
          .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
          .map((w) =>
            h(
              'button.sub',
              {
                type: 'button',
                role: 'listitem',
                onclick: (e: Event) => {
                  e.stopPropagation()
                  ctx.act.select(task.number, w.ref)
                },
              },
              workerGlyph(w),
              h('span.sub-title', null, w.title),
              w.workspace?.children.length
                ? h('span.sub-kids', null, icon('branch'), w.workspace.children.length)
                : null,
              h('span.sub-age', null, ago(w.settledAt ?? w.startedAt, ctx.now, ctx.locale)),
            ),
          )
      : h('div.sub-empty', null, ctx.w.noWorkers),
  )
}

export function progressChip(task: Task, ctx: Ctx) {
  const p = progress(task)
  if (!p.total) return null
  const open = ctx.state.expanded.includes(task.number)
  return h(
    'button.progress',
    {
      type: 'button',
      'aria-expanded': String(open),
      title: `${ctx.w.workers}: ${p.done}/${p.total}`,
      onclick: (e: Event) => {
        e.stopPropagation()
        ctx.act.toggle(task.number)
      },
    },
    statusGlyph(p.done === p.total ? 'done' : 'working', p.total ? p.done / p.total : 0),
    h('span', null, `${p.done}/${p.total}`),
    p.failed ? h('span.progress-bad', null, `· ${p.failed}✕`) : null,
    p.live ? h('span.progress-live', null, `· ${p.live}●`) : null,
    icon(open ? 'down' : 'chevron', 'small'),
  )
}

export function card(task: Task, ctx: Ctx) {
  const list = blockers(task, ctx.snapshot.chatAgents, ctx.now)
  const open = ctx.state.expanded.includes(task.number)
  const selected = ctx.state.selected?.number === task.number
  const extra = list.filter((b) => b.kind !== 'question')
  return h(
    'article.card',
    {
      class: [
        `status-${task.status}`,
        extra.length ? 'is-blocked' : '',
        snoozed(task, ctx.now) ? 'is-snoozed' : '',
        selected ? 'is-selected' : '',
      ].join(' '),
      tabindex: 0,
      'data-number': task.number,
      onclick: () => ctx.act.select(task.number),
      onkeydown: (e: Event) => {
        if ((e as KeyboardEvent).key === 'Enter') ctx.act.select(task.number)
      },
    },
    h(
      'div.card-top',
      null,
      h('span.num', null, '#' + task.number),
      chatChip(task, ctx.w),
      h(
        'span.age',
        { title: when(task.lastActivityAt, ctx.locale) },
        ago(isClosed(task.status) ? (task.closedAt ?? task.lastActivityAt) : task.lastActivityAt, ctx.now, ctx.locale),
      ),
    ),
    h('div.card-title', null, task.title),
    extra.length ? h('div.blocked-tag', null, icon('block'), ctx.w.blocked) : null,
    blockerList(extra, ctx),
    questionBox(task, ctx),
    h(
      'div.card-foot',
      null,
      progressChip(task, ctx),
      task.madeBy ? h('span.made-by', { title: ctx.w.madeBy }, icon('user'), task.madeBy.name ?? '') : null,
      task.status === 'canceled' ? h('span.closed-tag.canceled', null, ctx.w.canceled) : null,
    ),
    open ? subIssues(task, ctx) : null,
  )
}
