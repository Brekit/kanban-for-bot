// @vitest-environment happy-dom
// reconcile(): an element that holds the focus is a fixed anchor; the others are placed around it.
import { beforeEach, describe, expect, it } from 'vitest'
import { reconcile, type Keyed } from '../ui/keyed'

const spec: Keyed<string> = {
  key: (s) => s,
  make: (s) => Object.assign(document.createElement('button'), { textContent: s }),
  update: () => undefined,
}
const names = (parent: HTMLElement) => Array.from(parent.children, (c) => c.textContent).join('')

beforeEach(() => {
  document.body.replaceChildren()
})

describe('reconcile', () => {
  // [start, focused, wanted, expected result]: the focused element keeps its index.
  const cases: [string, string, string, string][] = [
    ['ABC', 'C', 'CAB', 'ABC'],
    ['ABC', 'A', 'BAC', 'ABC'],
    ['ABC', 'A', 'BCA', 'ABC'],
    ['ABC', 'B', 'BAC', 'ABC'],
    ['ABC', 'C', 'CBA', 'BAC'],
    ['ABCD', 'B', 'BACD', 'ABCD'],
    ['ABCD', 'B', 'DCBA', 'DBCA'],
  ]
  for (const [start, focus, wanted, expected] of cases)
    it(`${start} with focus on ${focus}, wanted ${wanted}: the focus stays at its index, the rest follow the wanted order`, () => {
      const parent = document.body.appendChild(document.createElement('div'))
      const cache = new Map<string, HTMLElement>()
      reconcile(parent, [...start], spec, cache)
      const el = cache.get(focus)!
      el.focus()
      expect(document.activeElement).toBe(el)
      const index = Array.from(parent.children).indexOf(el)
      reconcile(parent, [...wanted], spec, cache)
      expect(names(parent)).toBe(expected)
      expect(Array.from(parent.children).indexOf(el)).toBe(index)
      expect(document.activeElement).toBe(el)
    })

  it('puts new and unpinned elements in the wanted order when nothing is pinned, and drops what is gone', () => {
    const parent = document.body.appendChild(document.createElement('div'))
    const cache = new Map<string, HTMLElement>()
    reconcile(parent, [...'ABC'], spec, cache)
    reconcile(parent, [...'DCAB'.replace('B', '')], spec, cache)
    expect(names(parent)).toBe('DCA')
    expect(cache.has('B')).toBe(false)
  })

  it('keeps a pinned element where it is, with a new one placed around it', () => {
    const parent = document.body.appendChild(document.createElement('div'))
    const cache = new Map<string, HTMLElement>()
    reconcile(parent, [...'ABC'], spec, cache)
    cache.get('B')!.dataset.pinned = '1'
    reconcile(parent, [...'NCBA'], spec, cache)
    expect(names(parent)).toBe('NBCA')
    expect(Array.from(parent.children).indexOf(cache.get('B')!)).toBe(1)
    expect(parent.children).toHaveLength(4)
  })
})
