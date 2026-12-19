// @vitest-environment happy-dom
// Rules of section 3.4 that need a width. happy-dom has no layout, so these read computed styles
// (media queries included): a rule that lost to another one, or never applied, shows here.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { h } from '../ui/dom'

const css = ['ui/styles.css', 'ui/agents.css'].map((f) => readFileSync(f, 'utf8')).join('\n')
const at = (width: number) => {
  document.head.innerHTML = ''
  document.head.appendChild(document.createElement('style')).textContent = css
  ;(window as unknown as { happyDOM: { setViewport(v: { width: number; height: number }): void } }).happyDOM.setViewport({ width, height: 800 })
}
const style = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name)
const mount = (...children: HTMLElement[]) => {
  document.body.replaceChildren(...children)
  return children
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe('long unbroken words', () => {
  it('wrap inside the card in every bot-written place', () => {
    at(390)
    const els = ['need-title', 'need-gist', 'need-bot', 'need-chat', 'ab-name'].map((c) => h('span.' + c))
    const box = h('div.q-box', null, h('p', null, 'x'))
    mount(...els, box)
    for (const el of els) expect(style(el, 'overflow-wrap'), el.className).toBe('anywhere')
    expect(style(box.querySelector('p')!, 'overflow-wrap')).toBe('anywhere')
  })
})

describe('phone width', () => {
  it('makes the bot picker 16 px, and the link and the Refresh button 44 px to tap', () => {
    at(390)
    const [picker, link, refresh] = mount(h('select.bot-picker'), h('button.link'), h('button.icon-btn'))
    expect(style(picker!, 'font-size')).toBe('16px')
    expect(style(link!, 'min-height')).toBe('44px')
    expect(style(refresh!, 'min-width')).toBe('44px')
    expect(style(refresh!, 'min-height')).toBe('44px')
  })

  it('leaves a strip of the dim beside the side panel, where a tap closes it', () => {
    at(390)
    const [drawer] = mount(h('aside.drawer'))
    expect(style(drawer!, 'width')).toBe('88%')
  })
})

describe('the empty list', () => {
  it('keeps the sentence out of the column that is not drawn, at every width', () => {
    for (const width of [1280, 1099, 760, 390]) {
      at(width)
      const empty = h('p.empty-needs', null, 'Nothing is waiting for you.')
      const col = h('section.col-needs')
      const page = h('div.agents-page.no-needs', null, empty, h('div.cols', null, h('section.col-agents'), col))
      mount(page)
      expect(style(col, 'display'), String(width)).toBe('none')
      expect(style(empty, 'display'), String(width)).not.toBe('none')
    }
  })
})
