// The Agents page: every bot's agents on one side, the questions waiting for the owner on the other.
// Built once; every poll updates it in place (see keyed.ts), so focus, selection and an open
// disclosure survive a refresh.
import { fill } from '../src/core/labels'
import { counterOf, type Counter, type Need, type OverviewAgent, type OverviewBot } from '../src/core/overview'
import { clock } from './age'
import { makeRow, stateTime, stateWord, updateRow } from './agent-row'
import { type AgentsCtx, extrasOf, incomplete, inOrcaOnly, needKey, needsCount } from './agents-types'
import { h, icon } from './dom'
import { reconcile, setText, type Keyed } from './keyed'
import { avatar, makeNeed, updateNeed } from './need-card'
import { answerWords } from '../src/core/answer-words'

const FILTERS: Counter[] = ['needs', 'working', 'waiting', 'failed', 'idle']

type Entry = { bot: OverviewBot; need: Need }
const answered = (n: Need) => (n.answered && n.answered.eventId === n.question?.eventId ? 1 : 0)
type OrcaRow = { bot: OverviewBot; row: OverviewAgent }

export function createAgentsView() {
  const chips = h('nav.chips')
  const blocks = h('div.blocks')
  const cards = h('div.cards')
  const orcaOnly = h('div.orca-only-list')
  const colAgents = h('section.col-agents')
  const colNeeds = h('section.col-needs')
  const agentsHead = h(
    'header.ap-head',
    null,
    h('span.cdot.cdot-run'),
    h('strong.ap-title'),
    h('span.count.agents-count'),
    h('span.spacer'),
    h('span.ap-note'),
  )
  const needsHead = h(
    'header.ap-head',
    null,
    h('span.cdot.cdot-needs'),
    h('strong.ap-title'),
    h('span.count.needs-count'),
    h('span.spacer'),
    h('span.ap-note'),
  )
  const others = h('p.others')
  const answersOn = h(
    'div.answers-on',
    { role: 'status' },
    h('span.ao-text'),
    h('button.ghost.ao-block', { type: 'button' }),
  )
  const empty = h('p.empty-needs', { role: 'status' })
  const orcaTitle = h('h4.only-orca')
  colAgents.append(agentsHead, blocks, others)
  colNeeds.append(needsHead, cards, orcaTitle, orcaOnly)
  // The sentence sits above both columns: the questions column is not drawn when nothing waits.
  const el = h('div.agents-page', null, answersOn, chips, empty, h('div.cols', null, colAgents, colNeeds))
  const chipEls = new Map<string, HTMLElement>()
  const blockCache = new Map<string, HTMLElement>()
  const cardCache = new Map<string, HTMLElement>()
  const orcaCache = new Map<string, HTMLElement>()

  function update(ctx: AgentsCtx) {
    const { overview: o, w, filter } = ctx
    const bots = o.bots
    const all = bots.flatMap((b) => b.agents.map((row) => ({ bot: b, row })))
    const needs: Entry[] = bots
      .flatMap((bot) => bot.needs.map((need) => ({ bot, need })))
      // Oldest first; a question already answered goes to the end, where it no longer asks for a look.
      .sort((a, b) => answered(a.need) - answered(b.need) || a.need.since - b.need.since)
    const mode = o.answers
    const ans = answerWords(ctx.locale)
    answersOn.hidden = mode.mode === 'off'
    setText(
      answersOn.querySelector('.ao-text')!,
      mode.until ? fill(ans.onUntil, { t: clock(mode.until, ctx.locale) }) : ans.on,
    )
    const block = answersOn.querySelector<HTMLButtonElement>('.ao-block')!
    block.hidden = !ctx.act.blockAnswers || !mode.until
    setText(block, ans.block)
    block.title = ans.blockHint
    block.onclick = () => ctx.act.blockAnswers?.()
    const orca: OrcaRow[] = all.filter((x) => inOrcaOnly(x.row))
    const counts: Record<string, number> = { all: all.length, needs: needsCount(o) }
    chips.setAttribute('aria-label', w.filterLabel)
    // `needs` also counts a question that has no agent row of its own.
    for (const f of FILTERS.slice(1)) counts[f] = all.filter((x) => counterOf(x.row.state) === f).length
    const labels: Record<string, string> = {
      all: w.fAll,
      needs: w.fNeeds,
      working: w.fWorking,
      waiting: w.fWaiting,
      failed: w.fFailed,
      idle: w.fIdle,
    }
    for (const f of ['all', ...FILTERS]) {
      let chip = chipEls.get(f)
      if (!chip) {
        chip = h(
          'button.chip.f-' + f,
          { type: 'button', onclick: () => ctx.act.setFilter(f as Counter | 'all') },
          h('span.chip-title'),
          h('span.chip-count'),
        )
        chipEls.set(f, chip)
        chips.appendChild(chip)
      }
      chip.setAttribute('aria-pressed', String(filter === f))
      setText(chip.firstElementChild!, labels[f]!)
      // "All" has no number: the Agents head says how many there are, and a filter may count questions too.
      setText(chip.lastElementChild!, f === 'all' ? '' : String(counts[f] ?? 0))
      ;(chip.lastElementChild as HTMLElement).hidden = f === 'all'
    }

    const shows = (row: OverviewAgent) => filter === 'all' || counterOf(row.state) === filter
    setText(agentsHead.querySelector('.ap-title')!, w.vAgents)
    setText(agentsHead.querySelector('.agents-count')!, String(all.length))
    setText(agentsHead.querySelector('.ap-note')!, fill(w.botsLine, { n: bots.length }))
    const visible = bots.filter((b) => filter === 'all' || !b.ok || b.agents.some(shows))
    const blockSpec: Keyed<OverviewBot> = {
      key: (b) => b.id,
      make: (b) => makeBlock(ctx, b),
      update: (node, b) => updateBlock(node, ctx, b, shows),
    }
    reconcile(blocks, visible, blockSpec, blockCache)
    setText(others, o.others ? fill(w.othersLine, { n: o.others }) : '')
    others.hidden = !o.others

    const showNeeds = filter === 'all' || filter === 'needs'
    const cardSpec: Keyed<Entry> = {
      key: (e) => needKey(e.bot, e.need),
      make: (e) => makeNeed(ctx, e.bot, e.need),
      update: (node, e) => updateNeed(node, ctx, e.bot, e.need),
    }
    reconcile(cards, showNeeds ? needs : [], cardSpec, cardCache)
    setText(needsHead.querySelector('.ap-title')!, w.needsYouHead)
    const headCount = needsHead.querySelector<HTMLElement>('.needs-count')!
    // The same number as the chip and the tab; not shown while another filter empties the column.
    headCount.hidden = !showNeeds
    setText(headCount, String(needsCount(o)))
    setText(needsHead.querySelector('.ap-note')!, w.oldestFirst)
    const working = all.filter((x) => counterOf(x.row.state) === 'working').length
    empty.hidden = !!incomplete(o) || !(showNeeds && !needs.length && !orca.length)
    setText(empty, fill(w.nothingWaits, { n: working }))
    const orcaSpec: Keyed<OrcaRow> = {
      key: (x) => `${x.bot.id}:${x.row.key}`,
      make: (x) => makeOrcaRow(ctx, x),
      update: (node, x) => updateOrcaRow(node, ctx, x),
    }
    reconcile(orcaOnly, showNeeds ? orca : [], orcaSpec, orcaCache)
    setText(orcaTitle, w.answeredInOrca)
    orcaTitle.hidden = orcaOnly.childElementCount === 0
    // With nothing to answer, the questions column is not drawn on a wide window.
    el.classList.toggle('no-needs', !needs.length && !orca.length)
  }

  return { el, update, focusNeed: (key: string) => cardCache.get(key) }
}

function makeBlock(ctx: AgentsCtx, bot: OverviewBot): HTMLElement {
  return h(
    'section.agent-bot',
    null,
    h(
      'header.ab-head',
      null,
      avatar(bot.name),
      h('strong.ab-name'),
      h('span.tag.ab-agent'),
      h('span.tag.ab-paused'),
      h('span.ab-counts'),
      h('span.spacer'),
      h('button.ghost.ab-board', { type: 'button' }),
    ),
    h('div.ab-error', { role: 'status' }),
    h('p.ab-live', { hidden: true }),
    h('div.rows'),
    h('p.earlier'),
    h('p.more'),
    h('p.cut', { hidden: true }),
  )
}

const rowCaches = new WeakMap<HTMLElement, Map<string, HTMLElement>>()

function updateBlock(node: HTMLElement, ctx: AgentsCtx, bot: OverviewBot, shows: (r: OverviewAgent) => boolean) {
  const { w, locale } = ctx
  setText(node.querySelector('.ab-name')!, bot.host ? `${bot.name} · ${bot.host}` : bot.name)
  const tag = node.querySelector<HTMLElement>('.ab-agent')!
  tag.hidden = !bot.agent
  setText(tag, bot.agent ?? '')
  const paused = node.querySelector<HTMLElement>('.ab-paused')!
  paused.hidden = !bot.paused
  setText(paused, w.paused)
  const parts = [
    bot.counts.needs_you ? fill(w.needs2, { n: bot.counts.needs_you }) : '',
    bot.counts.in_progress ? fill(w.inWork, { n: bot.counts.in_progress }) : '',
    bot.counts.waiting ? fill(w.waits2, { n: bot.counts.waiting }) : '',
    bot.counts.planned ? fill(w.planned2, { n: bot.counts.planned }) : '',
  ].filter(Boolean)
  const counts = node.querySelector<HTMLElement>('.ab-counts')!
  setText(counts, parts.join(' · '))
  counts.classList.toggle('has-needs', bot.counts.needs_you > 0)
  const board = node.querySelector<HTMLButtonElement>('.ab-board')!
  board.hidden = !ctx.act.showBoard
  setText(board, w.vBoard)
  board.onclick = () => ctx.act.showBoard?.(bot)
  const error = node.querySelector<HTMLElement>('.ab-error')!
  error.hidden = bot.ok
  if (!bot.ok) {
    const since = bot.lastOkAt ? clock(bot.lastOkAt, locale) : ''
    const text = bot.lastOkAt
      ? bot.host
        ? fill(w.noDataFrom, { c: bot.host, t: since })
        : fill(w.noDataSince, { t: since })
      : w.orcaSilent
    if (error.getAttribute('data-sig') !== text) {
      error.setAttribute('data-sig', text)
      error.replaceChildren(
        h('span', null, text),
        h('button.ghost', { type: 'button', onclick: () => ctx.act.retry() }, w.retry),
      )
    }
  }
  // `worktree ps` failed for this bot's computer: the questions stay, the agents may be old.
  const liveEl = node.querySelector<HTMLElement>('.ab-live')!
  const down = extrasOf(bot).live
  liveEl.hidden = !down
  setText(
    liveEl,
    down ? (down.lastOkAt ? fill(w.liveDown, { t: clock(down.lastOkAt, locale) }) : fill(w.liveDown, { t: '—' })) : '',
  )
  let cache = rowCaches.get(node)
  if (!cache) rowCaches.set(node, (cache = new Map()))
  const spec: Keyed<OverviewAgent> = {
    key: (r) => r.key,
    make: () => makeRow(),
    update: (row, r) => updateRow(row, ctx, bot, r),
  }
  reconcile(node.querySelector<HTMLElement>('.rows')!, bot.agents.filter(shows), spec, cache)
  const earlier = node.querySelector<HTMLElement>('.earlier')!
  earlier.hidden = !bot.earlier || ctx.filter !== 'all'
  const failedEarlier = extrasOf(bot).earlierFailed ?? 0
  setText(
    earlier,
    failedEarlier > 0
      ? fill(w.earlierFailed, { n: bot.earlier, f: failedEarlier })
      : fill(w.earlier, { n: bot.earlier }),
  )
  const more = node.querySelector<HTMLElement>('.more')!
  more.hidden = !bot.more || ctx.filter !== 'all'
  setText(more, fill(w.moreRows, { n: bot.more }))
  const cut = node.querySelector<HTMLElement>('.cut')!
  cut.hidden = !extrasOf(bot).cut
  setText(cut, extrasOf(bot).cut ? w.cutShort : '')
}

function makeOrcaRow(ctx: AgentsCtx, x: OrcaRow): HTMLElement {
  return h(
    'div.orca-row',
    null,
    icon('lock', 'g-needs'),
    avatar(x.bot.name),
    h('div.orca-text', null, h('div.orca-l1'), h('div.orca-l2')),
    h('button.ghost.orca-open', { type: 'button' }, ctx.w.open, icon('external')),
  )
}
function updateOrcaRow(node: HTMLElement, ctx: AgentsCtx, x: OrcaRow) {
  const { w, now, locale } = ctx
  setText(
    node.querySelector('.orca-l1')!,
    `${x.bot.name} · ${x.row.kind === 'home' ? w.home : x.row.title} · ${stateWord(w, { ...x.row, state: 'needs_orca' }, now, locale)} ${stateTime(x.row, now, locale)}`,
  )
  setText(node.querySelector('.orca-l2')!, x.row.tool ? `${x.row.tool.name} ${x.row.tool.input}` : '')
  node.querySelector<HTMLButtonElement>('.orca-open')!.onclick = () => ctx.act.openItem(x.bot, x.row.item?.number)
}
