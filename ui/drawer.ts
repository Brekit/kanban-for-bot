// The details drawer: a task with its sub-issues (workers), or one worker with a link back to its
// parent task, as Linear shows a sub-issue.
import { agentNow } from './agent-now'
import { blockers, progress } from '../src/core/board'
import { statusWord, workerStateWord } from '../src/core/labels'
import type { Task, Worker } from '../src/core/model'
import { blockerList, chatChip, questionBox, subIssues, workerGlyph, workerKind, workspaceTree } from './card'
import type { Ctx } from './context'
import { ago, h, icon, statusGlyph, when } from './dom'

const section = (title: string, ...body: (Node | null)[]) =>
  body.some(Boolean) ? h('section.d-section', null, h('h3', null, title), ...body) : null
const para = (text: string | null) => (text ? h('p.d-text', null, text) : null)

function head(ctx: Ctx, crumbs: (Node | string)[]) {
  return h(
    'div.d-head',
    null,
    h(
      'nav.crumbs',
      { 'aria-label': 'breadcrumb' },
      crumbs.flatMap((c, i) => (i ? [h('span.sep', null, '›'), c] : [c])),
    ),
    h('button.icon-btn', { type: 'button', title: 'Close', onclick: () => ctx.act.close() }, icon('close')),
  )
}

function taskView(task: Task, ctx: Ctx) {
  const p = progress(task)
  const list = blockers(task, ctx.snapshot.chatAgents, ctx.now)
  return [
    head(ctx, [ctx.snapshot.bot.name, task.chat?.title ?? '', '#' + task.number]),
    h(
      'div.d-title-row',
      null,
      h(`span.pill.status-${task.status}`, null, statusWord(ctx.w, task.status)),
      chatChip(task, ctx.w),
    ),
    h('h2.d-title', null, task.title),
    h(
      'div.d-actions',
      null,
      h(
        'button.answer',
        { type: 'button', onclick: () => ctx.act.answer(task) },
        task.status === 'needs_you' ? ctx.w.answer : ctx.w.open,
        icon('external'),
      ),
    ),
    list.length ? section(ctx.w.blocked, blockerList(list, ctx, 20)) : null,
    task.status === 'needs_you' ? section(ctx.w.question, questionBox(task, ctx, true)) : null,
    agentNow(task.number, ctx),
    para(task.description),
    task.doneMeans ? section(ctx.w.doneMeans, para(task.doneMeans)) : null,
    task.closeNote ? section(statusWord(ctx.w, task.status), para(task.closeNote)) : null,
    section(
      `${ctx.w.workers} · ${p.done}/${p.total}`,
      p.total
        ? h(
            'div.bar',
            { role: 'progressbar', 'aria-valuenow': p.done, 'aria-valuemax': p.total },
            h('span', { style: `width:${(100 * p.done) / p.total}%` }),
          )
        : null,
      subIssues(task, ctx),
    ),
    task.links.length
      ? section(
          ctx.w.links,
          h(
            'ul.links',
            null,
            task.links.map((l) =>
              h(
                'li',
                null,
                icon(l.kind === 'automation' ? 'bolt' : 'link'),
                h('span', null, l.label ?? l.ref.replace(/^url:/, '')),
                l.kind === 'automation' ? h('span.muted', null, l.active ? ' · on' : ' · off') : null,
              ),
            ),
          ),
        )
      : null,
    task.madeBy ? section(ctx.w.madeBy, para(task.madeBy.name ?? task.madeBy.botId)) : null,
    h(
      'div.d-meta',
      null,
      `#${task.number} · ${when(task.createdAt, ctx.locale)} → ${when(task.closedAt ?? task.lastActivityAt, ctx.locale)}`,
    ),
  ]
}

function workerView(task: Task, w: Worker, ctx: Ctx) {
  const o = w.orchestration
  const parentLink = h(
    'button.parent-link',
    { type: 'button', onclick: () => ctx.act.select(task.number) },
    statusGlyph(
      task.status === 'done' ? 'done' : task.status === 'canceled' ? 'canceled' : 'working',
      task.status === 'done' || task.status === 'canceled' ? 1 : 0.5,
    ),
    h('span', null, `#${task.number} ${task.title}`),
  )
  return [
    head(ctx, [ctx.snapshot.bot.name, '#' + task.number, ctx.w.workers]),
    h('div.d-parent', null, h('span.muted', null, ctx.w.parent + ': '), parentLink),
    h(
      'div.d-title-row',
      null,
      workerGlyph(w),
      h(`span.pill.worker-${workerKind(w)}`, null, workerStateWord(ctx.w, w.state)),
      w.agent ? h('span.muted', null, w.agent) : null,
    ),
    h('h2.d-title', null, w.title),
    blockerList(
      blockers({ ...task, workers: [w] }, [], ctx.now).filter((b) => b.worker === w.ref),
      ctx,
      20,
    ),
    w.reason ? section('Reason', para(w.reason)) : null,
    w.progress ? section(ctx.w.progress, para(w.progress)) : null,
    w.report ? section(ctx.w.report, h('p.d-strong', null, w.report.subject), para(w.report.body)) : null,
    w.workspace ? section(ctx.w.workspaces, workspaceTree(w.workspace)) : null,
    o
      ? section(
          'Orchestration',
          o.parent ? para(`${ctx.w.parent}: ${o.parent.title}`) : null,
          o.deps.length
            ? h(
                'ul.links',
                null,
                o.deps.map((d) =>
                  h(
                    'li',
                    null,
                    statusGlyph(d.status === 'completed' ? 'done' : 'working', d.status === 'completed' ? 1 : 0),
                    h('span', null, d.title),
                    h('span.muted', null, ' · ' + d.status),
                  ),
                ),
              )
            : null,
          o.gates.length
            ? h(
                'ul.links',
                null,
                o.gates.map((g) => h('li', null, icon('question'), g.question)),
              )
            : null,
          o.activity ? para(o.activity) : null,
        )
      : null,
    w.pr ? section('PR', h('p.d-text', null, `#${w.pr.number} · ${w.pr.state}`)) : null,
    h(
      'div.d-meta',
      null,
      [
        w.startedAt ? `${ctx.w.started} ${ago(w.startedAt, ctx.now, ctx.locale)}` : '',
        w.settledAt ? `${ctx.w.settled} ${ago(w.settledAt, ctx.now, ctx.locale)}` : '',
      ]
        .filter(Boolean)
        .join(' · ') + ` · ${w.ref}`,
    ),
  ]
}

export function drawer(ctx: Ctx): HTMLElement | null {
  const sel = ctx.state.selected
  const task = sel && ctx.snapshot.tasks.find((t) => t.number === sel.number)
  if (!task) return null
  const worker = sel.worker ? task.workers.find((w) => w.ref === sel.worker) : undefined
  return h(
    'aside.drawer',
    { role: 'dialog', 'aria-label': task.title },
    ...(worker ? workerView(task, worker, ctx) : taskView(task, ctx)),
  )
}
