// Keeps a list of elements in step with a list of data without rebuilding it: an element is made
// once per key and updated in place. An element that holds the focus, or that the owner has put
// something in (marked `data-pinned`), is never re-created, and is never moved: the others are placed around it.
export interface Keyed<T> {
  key(item: T): string
  make(item: T): HTMLElement
  update(el: HTMLElement, item: T): void
}

const pinned = (el: HTMLElement) => el.dataset.pinned === '1' || el.contains(document.activeElement)

export function reconcile<T>(parent: HTMLElement, items: T[], spec: Keyed<T>, cache: Map<string, HTMLElement>) {
  const wanted = new Set<string>()
  const order: HTMLElement[] = []
  for (const item of items) {
    const key = spec.key(item)
    wanted.add(key)
    let el = cache.get(key)
    if (!el) {
      el = spec.make(item)
      el.dataset.key = key
      cache.set(key, el)
    }
    spec.update(el, item)
    order.push(el)
  }
  for (const [key, el] of cache)
    if (!wanted.has(key)) {
      el.remove()
      cache.delete(key)
    }
  // Elements that hold the focus or the owner's input stay exactly where they are: they are fixed
  // anchors, and every other element is placed around them, in the wanted order.
  const here = Array.from(parent.children).filter((c) => wanted.has((c as HTMLElement).dataset.key ?? ''))
  const slots: (HTMLElement | undefined)[] = new Array(order.length)
  const fixed = new Set<HTMLElement>()
  for (const el of order) {
    const index = here.indexOf(el)
    if (index >= 0 && pinned(el)) {
      slots[Math.min(index, order.length - 1)] = el
      fixed.add(el)
    }
  }
  const rest = order.filter((el) => !fixed.has(el))
  for (let i = 0; i < slots.length; i++) slots[i] ??= rest.shift()
  // From the end: each element goes right before the one placed after it; anchors are never moved.
  let before: ChildNode | null = null
  for (let i = slots.length - 1; i >= 0; i--) {
    const el = slots[i]!
    if (!fixed.has(el) && (el.parentNode !== parent || el.nextSibling !== before)) parent.insertBefore(el, before)
    before = el
  }
}

/** Sets text only when it changed, so a selection inside it survives an update. */
export function setText(el: Node, text: string) {
  if (el.textContent !== text) el.textContent = text
}
