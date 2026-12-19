// The part of a question card that answers it: the way to own words, the confirm strip and the
// outcome. It is built once with the card and updated in place, so what the owner is typing keeps
// its focus through every refresh. Sending always takes two steps (a pick or words open the strip,
// "Send answer" sends) and never happens from a key.
import { cleanText, GUARD_MS, LIMITS, QUIET_AFTER_MS } from '../src/core/answer'
import { answerWords, type AnswerWords } from '../src/core/answer-words'
import { fill } from '../src/core/labels'
import type { Need, OverviewBot } from '../src/core/overview'
import { clock } from './age'
import type { Draft } from './answer-state'
import type { AgentsCtx } from './agents-types'
import { needKey } from './agents-types'
import { h } from './dom'
import { setText } from './keyed'

/** Whether the page may offer controls for this question at all. */
export const answerable = (ctx: AgentsCtx, need: Need) =>
  ctx.overview.answers.mode !== 'off' && !!need.question?.eventId && need.question.decisions.length > 0

/** The controls exist when the question has choices, or when answering in words is on. */
export const asks = (ctx: AgentsCtx, need: Need) =>
  ctx.overview.answers.mode !== 'off' &&
  !!need.question?.eventId &&
  (need.question.decisions.length > 0 || ctx.overview.answers.mode === 'text')

export const recipient = (bot: OverviewBot) => bot.host ? `${bot.name} · ${bot.host}` : bot.name

const fulls = new WeakMap<HTMLElement, HTMLElement>()

/** The card's answer part. Its controls exist only while the page may answer: with answers off or a
 *  read-only link there is no field, no strip and no button of this part in the page at all. */
export function makeAnswer(): HTMLElement {
  const el = h('div.need-answer', null, h('p.ans-why'), h('p.ans-receipt', { role: 'status' }))
  fulls.set(el, makeControls())
  return el
}

function makeControls(): HTMLElement {
  return h(
    'div.ans-full',
    null,
    h('button.link.ans-own', { type: 'button' }),
    h(
      'div.ans-text',
      null,
      h('label.ans-label', null, h('span.ans-label-text'), h('textarea', { rows: 4, maxlength: LIMITS.text * 2, spellcheck: 'true' })),
      h('p.ans-hint'),
      h('p.ans-count'),
    ),
    h(
      'div.ans-strip',
      { role: 'group' },
      h('p.ans-to'),
      h('p.ans-yours'),
      h('p.ans-goes'),
      h(
        'div.ans-actions',
        null,
        h('button.ghost.ans-reset', { type: 'button' }),
        h('span.spacer'),
        h('button.primary.ans-send', { type: 'button' }),
      ),
    ),
    h('p.ans-result', { role: 'status' }),
    h('div.ans-result-actions'),
  )
}

/** What the owner's answer says, in one line, for the strip. */
function summary(need: Need, d: Draft, own: boolean): string {
  const q = need.question!
  if (own) {
    const clean = cleanText(d.text)
    return clean.ok ? clean.text : ''
  }
  return Object.keys(d.picks)
    .map(Number)
    .sort((a, b) => a - b)
    .map((i) => {
      const labels = [...(d.picks[i] ?? [])].sort((a, b) => a - b).map((r) => q.decisions[i]?.replies[r]?.label ?? '').join(', ')
      return q.decisions.length > 1 ? `${q.decisions[i]?.question ?? ''} → ${labels}` : labels
    })
    .join('\n')
}

const noteText = (a: AnswerWords, d: Draft): string => {
  if (!d.note) return ''
  if (d.note === 'rate') return fill(a.rate, { n: d.wait || 60 })
  return a[d.note]
}

export function syncAnswer(el: HTMLElement, ctx: AgentsCtx, bot: OverviewBot, need: Need) {
  const a = answerWords(ctx.locale)
  const q = need.question
  const key = needKey(bot, need)
  const mode = ctx.overview.answers
  const on = asks(ctx, need)
  const d = ctx.answers.draftOf(key, q)
  const full = fulls.get(el)!
  if (on !== full.isConnected) {
    if (on) el.appendChild(full)
    else full.remove()
  }
  const get = <T extends HTMLElement>(sel: string) => (sel === '.ans-why' ? el : full).querySelector<T>(sel)!
  const settled = need.answered && need.answered.eventId === q?.eventId ? need.answered : null
  if (settled && d.stage === 'confirm') {
    d.stage = 'edit'
    d.picks = {}
  }
  if (d.stage === 'sent' || (settled && d.stage === 'edit')) {
    d.text = ''
    d.picks = {}
  }
  const earlier = !!settled && d.stage === 'edit'
  const editing = !earlier && (d.stage === 'sending' || !ctx.answers.busy(d))

  // Why there are no controls: said once, quietly, above the one button that remains.
  const why = get('.ans-why')
  const reason =
    mode.why === 'demo'
      ? a.whyDemo
      : mode.why === 'setting'
        ? a.whySetting
        : mode.why === 'unsupported'
          ? a.whyUnsupported
          : a.whyReadOnly
  why.hidden = on || mode.mode !== 'off' || !q
  setText(why, reason)

  const text = mode.mode === 'text' && !!q?.eventId
  const hasChoices = !!q?.decisions.length
  const showText = on && text && (d.own || !hasChoices) && editing
  const own = get<HTMLButtonElement>('.ans-own')
  own.hidden = !(on && text && hasChoices) || !editing
  own.disabled = d.stage === 'sending'
  setText(own, d.own ? a.backToChoices : a.ownWords)
  own.onclick = () => q && ctx.answers.own(key, q, !d.own)
  const box = get('.ans-text')
  box.hidden = !showText
  const area = box.querySelector('textarea')!
  area.disabled = d.stage === 'sending'
  area.setAttribute('aria-invalid', String(d.note === 'bad'))
  setText(box.querySelector('.ans-label-text')!, a.textLabel)
  setText(box.querySelector('.ans-hint')!, a.textHint)
  setText(box.querySelector('.ans-count')!, fill(a.count, { n: d.text.length, max: LIMITS.text }))
  if (area.value !== d.text && (!showText || document.activeElement !== area)) area.value = d.text
  area.oninput = () => q && ctx.answers.type(key, q, area.value)
  // Escape cancels the open strip; Enter in the field is only a new line.
  el.onkeydown = (event) => {
    if (event.key === 'Escape' && q && d.stage === 'confirm') ctx.answers.reset(key, q)
  }

  const strip = get('.ans-strip')
  const confirm = on && !settled && d.stage === 'confirm' && ctx.answers.complete(d, q!)
  strip.hidden = !confirm && d.stage !== 'sending'
  if (strip.hidden) setText(get('.ans-yours'), '')
  if (!strip.hidden) {
    setText(get('.ans-to'), fill(a.to, { bot: recipient(bot), n: need.number, title: need.title }))
    setText(get('.ans-yours'), `${a.yours} ${summary(need, d, ctx.answers.words(d, q!))}`)
    setText(get('.ans-goes'), fill(a.sendsTo, { bot: bot.name }))
    const send = get<HTMLButtonElement>('.ans-send')
    const wait = Date.now() - d.since < GUARD_MS
    setText(send, d.stage === 'sending' ? a.sending : d.note === 'notSent' ? a.tryAgain : a.send)
    send.disabled = wait || d.stage === 'sending' || !ctx.online
    // A click only: a key press on the button (a click with no pointer) sends nothing.
    send.onclick = (event) => {
      if (event.detail !== 1) return
      // Guard the next pointer click even if a quick reply moves another action under the pointer.
      if (event.isTrusted) {
        const stop = (e: MouseEvent) => {
          if (e.detail && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 8) e.stopImmediatePropagation()
        }
        document.addEventListener('click', stop, true)
        setTimeout(() => document.removeEventListener('click', stop, true), GUARD_MS)
      }
      ctx.answers.send(key, bot, need)
    }
    const reset = get<HTMLButtonElement>('.ans-reset')
    setText(reset, a.reset)
    reset.disabled = d.stage === 'sending'
    reset.onclick = () => q && ctx.answers.reset(key, q)
  }
  el.closest('.need')?.classList.toggle('frozen', !strip.hidden)

  // A journal receipt belongs to the question, not necessarily to this page’s request.
  const result = get('.ans-result')
  const acts = get('.ans-result-actions')
  let line = ''
  let buttons: HTMLElement[] = []
  const open = h('button.ghost', { type: 'button', onclick: () => ctx.act.openItem(bot, need.number) }, a.openInOrca)
  const at = d.stage === 'sent' ? (d.sentAt ?? Date.now()) : settled?.outcome === 'sent' ? settled.at : null
  if (at === null && (d.stage === 'unknown' || (settled?.outcome === 'unknown' && d.stage === 'edit'))) {
    line = d.stage === 'unknown' ? a.unknown : a.pending
    buttons = [open]
    if (d.stage === 'unknown')
      buttons.push(
        h('button.ghost', { type: 'button', onclick: (e: Event) => (e as MouseEvent).detail > 0 && ctx.answers.check(key, bot, need) }, a.check),
      )
  } else if (at !== null) {
    line =
      Date.now() - at >= QUIET_AFTER_MS
        ? fill(a.quiet, { bot: bot.name })
        : fill(d.stage === 'sent' ? a.sent : a.answered, { t: clock(at, ctx.locale), bot: bot.name })
    buttons = [open]
  } else if (d.note && d.stage !== 'sending') {
    line = noteText(a, d)
  } else if (on && !ctx.online && d.stage === 'confirm') line = a.offline
  if (settled && d.stage === 'edit' && (d.note === 'busy' || d.note === 'duplicate' || d.note === 'notSent'))
    line = a.refusedHere + ' ' + line
  const receipt = el.querySelector<HTMLElement>('.ans-receipt')!
  receipt.hidden = on || !line || (!settled && d.stage !== 'sent' && d.stage !== 'unknown')
  setText(receipt, receipt.hidden ? '' : line)
  result.hidden = !line
  setText(result, line)
  result.classList.toggle('bad', !!d.note && d.note !== 'changed')
  acts.hidden = buttons.length === 0
  if (acts.getAttribute('data-sig') !== buttons.map((b) => b.textContent).join('|') + ctx.locale) {
    acts.setAttribute('data-sig', buttons.map((b) => b.textContent).join('|') + ctx.locale)
    acts.replaceChildren(...buttons)
  } else {
    // Same buttons: only their handlers move on to this draw's need.
    const mine = Array.from(acts.children) as HTMLButtonElement[]
    buttons.forEach((b, i) => (mine[i]!.onclick = b.onclick))
  }
}
