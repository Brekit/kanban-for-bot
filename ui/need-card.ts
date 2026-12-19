// One question waiting for the owner. Everything a bot wrote is set as text, never as markup.
// The card is built once and updated in place; its question is redrawn only when it changed, so a
// disclosure the owner opened stays open. Without the right to answer the options are a list and the
// one action is to answer in Orca; with it each option is a button that opens the confirm strip
// (answer-box.ts), and "Answer in Orca" stays beside it.
import { fill } from '../src/core/labels'
import type { Need, NeedQuestion, OverviewBot } from '../src/core/overview'
import { age } from './age'
import { type AgentsCtx, needKey } from './agents-types'
import { h, icon, plain } from './dom'
import { setText } from './keyed'
import { answerable, asks, makeAnswer, recipient, syncAnswer } from './answer-box'

export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()
/** A steady colour for a bot's letter, from its name. */
export function tint(name: string) {
  let hash = 0
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) % 360
  return String(hash)
}
export function avatar(name: string): HTMLElement {
  const el = h('span.avatar', { 'aria-hidden': 'true' }, initial(name))
  el.style.setProperty('--hue', tint(name))
  return el
}

/** The card's headline: the bot's own short form, else the first lines of the full text. */
export function headline(q: NeedQuestion | null, title: string): string {
  if (!q) return title
  if (q.gist) return plain(q.gist)
  const lines = plain(q.text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  return lines.slice(0, 2).join(' ').slice(0, 240) || title
}

function questionBox(ctx: AgentsCtx, bot: OverviewBot, need: Need): HTMLElement {
  const live = answerable(ctx, need)
  const key = needKey(bot, need)
  const draft = ctx.answers.draftOf(key, need.question)
  const locked = ctx.answers.busy(draft) || draft.own || !!(need.answered && need.answered.eventId === need.question?.eventId)
  const { w } = ctx
  const q = need.question
  const box = h('div.q-box')
  if (!q) {
    box.appendChild(h('p.q-none', null, w.noOptions))
    return box
  }
  const head = headline(q, need.title)
  box.appendChild(h('p.q-head', null, head))
  const full = plain(q.text).trim()
  // The full text is the whole question, options included, so it stays behind a disclosure.
  if (full && full !== head)
    box.appendChild(h('details.q-full', null, h('summary', null, w.fullText), h('pre.q-text', null, full)))
  q.decisions.forEach((d, di) => {
    box.appendChild(
      h(
        'div.q-decision',
        null,
        h('p.d-question', null, h('strong', null, d.question), live ? ` · ${d.multi ? w.chooseMany : w.chooseOne}` : ''),
        h(
          'ul.options',
          { role: live ? 'radiogroup' : 'list' },
          d.replies.map((r, ri) => {
            const picked = draft.picks[di]?.includes(ri) === true
            const body = [
              h(
                'span.opt-body',
                null,
                h('span.opt-label', null, r.label),
                r.detail ? h('span.opt-detail', null, r.detail) : null,
              ),
              r.recommended ? h('span.opt-rec', null, icon('star'), w.recommended) : null,
            ]
            // A pick is a button of its own; the star only points, nothing is ever picked for the owner.
            return h(
              'li.option' + (r.recommended ? '.recommended' : '') + (picked ? '.picked' : ''),
              null,
              live
                ? h(
                    'button.opt-pick',
                    {
                      type: 'button',
                      role: d.multi ? 'checkbox' : 'radio',
                      'aria-checked': String(picked),
                      disabled: locked,
                      onclick: (e: Event) => (e as MouseEvent).detail > 0 && ctx.answers.pick(key, need.question!, di, ri),
                    },
                    ...body,
                  )
                : body,
            )
          }),
        ),
      ),
    )
  })
  // With the right to answer in words the box below is the way to answer, and the sentence says so.
  if (!q.decisions.length) box.appendChild(h('p.q-none', null, asks(ctx, need) ? w.noOptionsWords : w.noOptions))
  // Nothing here can be chosen: say so, once, instead of drawing choosers that do nothing.
  else if (!live) box.appendChild(h('p.q-readonly', null, w.readOnlyNote))
  if (q.images) {
    box.appendChild(
      h(
        'p.q-images',
        null,
        fill(w.imagesAttached, { n: q.images }) + ' ',
        h('button.link', { type: 'button', onclick: () => ctx.act.openItem(bot, need.number) }, w.open),
      ),
    )
  }
  return box
}

export function makeNeed(ctx: AgentsCtx, bot: OverviewBot, need: Need): HTMLElement {
  const { w } = ctx
  return h(
    'article.need',
    { tabindex: -1, 'aria-label': need.title },
    h(
      'header.need-top',
      null,
      avatar(bot.name),
      h('strong.need-bot', null, recipient(bot)),
      h('span.need-num', null, `#${need.number}`),
      h('span.need-chat'),
      h('span.need-wait'),
    ),
    h('h3.need-title', null, need.title),
    h('p.need-gist'),
    h('div.need-body'),
    makeAnswer(),
    h(
      'footer.need-foot',
      null,
      h('button.need-toggle', { type: 'button', 'aria-expanded': 'false' }, h('span.nt-label'), icon('down')),
      h(
        'button.answer.primary',
        { type: 'button', onclick: () => ctx.act.openItem(bot, need.number) },
        w.answer,
        icon('external'),
      ),
    ),
  )
}

export function updateNeed(el: HTMLElement, ctx: AgentsCtx, bot: OverviewBot, need: Need) {
  const { w, locale, now } = ctx
  const chat = el.querySelector('.need-chat')!
  const kind = need.chat?.kind === 'home' ? 'home' : 'chat'
  const chatSig = need.chat ? `${kind}:${need.chat.title}` : ''
  if (chat.getAttribute('data-sig') !== chatSig) {
    chat.setAttribute('data-sig', chatSig)
    chat.replaceChildren(...(need.chat ? [icon(kind), need.chat.kind === 'home' ? w.home : need.chat.title] : []))
  }
  setText(el.querySelector('.need-bot')!, recipient(bot))
  setText(el.querySelector('.need-wait')!, fill(w.waitsFor, { t: age(need.since, now, locale) }))
  setText(el.querySelector('.need-title')!, need.title)
  setText(el.querySelector('.need-gist')!, headline(need.question, need.title))
  const body = el.querySelector<HTMLElement>('.need-body')!
  const draft = ctx.answers.draftOf(needKey(bot, need), need.question)
  if (ctx.overview.answers.mode !== 'text' && draft.own && !ctx.answers.busy(draft)) {
    draft.own = false
    draft.stage = 'edit'
    draft.picks = {}
  }
  const sig = JSON.stringify([need.question, w.fullText, w.readOnlyNote, answerable(ctx, need), draft.picks, draft.own, ctx.answers.busy(draft), need.answered ?? null])
  if (body.dataset.sig !== sig) {
    body.dataset.sig = sig
    body.replaceChildren(questionBox(ctx, bot, need))
  }
  const open = ctx.open.has(needKey(bot, need))
  el.classList.toggle('open', open)
  const toggle = el.querySelector<HTMLButtonElement>('.need-toggle')!
  toggle.setAttribute('aria-expanded', String(open))
  toggle.onclick = () => ctx.act.toggleNeed(needKey(bot, need))
  setText(toggle.querySelector('.nt-label')!, w.answerShort)
  syncAnswer(el.querySelector<HTMLElement>('.need-answer')!, ctx, bot, need)
}
