// Header (bot, chat chips, closed range) and the columns, named as Orca names the statuses.
import { chips, columns, needsYou, type Chip } from '../src/core/board'
import { statusWord } from '../src/core/labels'
import type { ClosedRange } from '../src/core/model'
import { card } from './card'
import type { Ctx } from './context'
import { drawer } from './drawer'
import { ago, h, icon } from './dom'

function chipView(c: Chip, ctx: Ctx) {
  const name = c.kind === 'home' ? 'home' : c.kind === 'automations' ? 'bolt' : c.kind === 'chat' ? 'chat' : 'layers'
  const title = c.kind === 'all' ? ctx.w.all : c.kind === 'automations' ? ctx.w.automations : c.title
  return h(
    'button.chip',
    {
      type: 'button',
      'aria-pressed': String(ctx.state.filter === c.id),
      title,
      onclick: () => ctx.act.setFilter(c.id),
    },
    icon(name),
    h('span.chip-title', null, title),
    h('span.chip-count', null, c.open),
    c.needsYou ? h('span.chip-needs', { title: ctx.w.needs_you }, c.needsYou) : null,
  )
}

function rangeSwitch(ctx: Ctx) {
  const ranges: [ClosedRange, string][] = [
    ['today', ctx.w.today],
    ['week', ctx.w.week],
    ['all', ctx.w.allTime],
  ]
  return h(
    'div.segmented',
    { role: 'group', 'aria-label': ctx.w.closed },
    h('span.seg-label', null, ctx.w.closed),
    ranges.map(([r, label]) =>
      h(
        'button.seg',
        { type: 'button', 'aria-pressed': String(ctx.state.range === r), onclick: () => ctx.act.setRange(r) },
        label,
      ),
    ),
  )
}

function header(ctx: Ctx) {
  const s = ctx.snapshot
  const waiting = needsYou(s)
  return h(
    'header.top',
    null,
    h(
      'div.top-row',
      null,
      h(
        'div.bot',
        null,
        h('span.avatar', null, s.bot.name.slice(0, 1).toUpperCase()),
        ctx.picker ? ctx.picker() : h('span.bot-name', null, s.bot.name),
        h('span.host', { title: s.bot.homePath ?? '' }, s.bot.hostLabel),
      ),
      s.demo ? h('span.demo-tag', null, ctx.w.demo) : null,
      waiting.length
        ? h(
            'button.needs-banner',
            {
              type: 'button',
              onclick: () => (waiting.length === 1 ? ctx.act.answer(waiting[0]!) : ctx.act.setFilter('all')),
            },
            icon('question'),
            `${statusWord(ctx.w, 'needs_you')} · ${waiting.length}`,
          )
        : null,
      h('div.spacer'),
      rangeSwitch(ctx),
      h(
        'button.icon-btn.refresh',
        {
          type: 'button',
          title: `${ctx.w.refresh} · ${ago(s.fetchedAt, ctx.now, ctx.locale)}`,
          onclick: () => ctx.act.refresh(),
        },
        icon('refresh'),
        h('span.fetched', null, ago(s.fetchedAt, ctx.now, ctx.locale)),
      ),
    ),
    h(
      'nav.chips',
      { 'aria-label': ctx.w.chatLabel },
      chips(s).map((c) => chipView(c, ctx)),
    ),
    s.warnings.length ? h('div.warning', { title: s.warnings.join('\n') }, icon('block'), s.warnings[0]!) : null,
  )
}

export function boardView(ctx: Ctx) {
  const cols = columns(ctx.snapshot, ctx.state.filter, ctx.state.range, ctx.now)
  return h(
    'div.app',
    { class: ctx.state.selected ? 'with-drawer' : '' },
    header(ctx),
    h(
      'main.board',
      null,
      cols.map((col) =>
        h(
          `section.column.col-${col.status}`,
          { 'aria-label': statusWord(ctx.w, col.status), 'data-status': col.status },
          h(
            'div.col-head',
            null,
            h('span.dot'),
            h('span.col-title', null, statusWord(ctx.w, col.status)),
            h('span.col-count', null, col.tasks.length),
          ),
          h(
            'div.col-body',
            null,
            col.tasks.length ? col.tasks.map((t) => card(t, ctx)) : h('div.empty', null, ctx.w.empty),
            col.status === 'closed' && col.hidden
              ? h(
                  'button.more-closed',
                  { type: 'button', onclick: () => ctx.act.setRange('all') },
                  `+${col.hidden} ${ctx.w.closedHidden}`,
                )
              : null,
            col.status === 'closed' && ctx.snapshot.closedTruncated ? h('div.empty', null, '…') : null,
          ),
        ),
      ),
    ),
    ctx.state.selected ? h('div.scrim', { onclick: ctx.act.close }) : null,
    drawer(ctx),
  )
}
