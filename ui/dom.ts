// Tiny DOM helpers: the editor ships as one inline script, so no framework.
type Child = Node | string | number | null | undefined | false | Child[]
type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>

export function h(tag: string, attrs: Attrs | null = null, ...children: Child[]): HTMLElement {
  const [name, ...classes] = tag.split('.')
  const node = document.createElement(name || 'div')
  if (classes.length) node.className = classes.join(' ')
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue
    if (typeof value === 'function') node.addEventListener(key.replace(/^on/, '').toLowerCase(), value)
    else if (key === 'class') node.className = [node.className, String(value)].filter(Boolean).join(' ')
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  append(node, children)
  return node
}
function append(node: Node, children: Child[]) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    if (Array.isArray(child)) append(node, child)
    else node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)))
  }
}

/** Inline SVG icons (Lucide paths), so the frame needs no files or fonts. */
const paths: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  external: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  chevron: 'm9 18 6-6-6-6',
  down: 'm6 9 6 6 6-6',
  close: 'M18 6 6 18M6 6l12 12',
  block: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  question: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  layers: 'm12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  check: 'M20 6 9 17l-5-5',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
}
export function icon(name: keyof typeof paths | string, cls = ''): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'icon ' + cls)
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', paths[name] ?? paths.question!)
  svg.appendChild(path)
  return svg
}

/** A status glyph drawn like Linear's: dashed ring, half-filled, check, cross. */
export function statusGlyph(kind: string, fraction = 0): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'glyph glyph-' + kind)
  svg.setAttribute('aria-hidden', 'true')
  const ns = 'http://www.w3.org/2000/svg'
  const ring = document.createElementNS(ns, 'circle')
  ring.setAttribute('cx', '8')
  ring.setAttribute('cy', '8')
  ring.setAttribute('r', '6')
  ring.setAttribute('class', 'ring')
  svg.appendChild(ring)
  if (fraction > 0 && fraction < 1) {
    const pie = document.createElementNS(ns, 'path')
    const a = fraction * 2 * Math.PI
    const x = 8 + 3.5 * Math.sin(a)
    const y = 8 - 3.5 * Math.cos(a)
    pie.setAttribute('d', `M8 8V4.5A3.5 3.5 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`)
    pie.setAttribute('class', 'fill')
    svg.appendChild(pie)
  }
  if (fraction >= 1) {
    const dot = document.createElementNS(ns, 'circle')
    dot.setAttribute('cx', '8')
    dot.setAttribute('cy', '8')
    dot.setAttribute('r', '6')
    dot.setAttribute('class', 'fill')
    svg.appendChild(dot)
    const mark = document.createElementNS(ns, 'path')
    mark.setAttribute(
      'd',
      kind === 'failed' || kind === 'canceled' || kind === 'stopped'
        ? 'M5.5 5.5l5 5M10.5 5.5l-5 5'
        : 'M5 8.2l2 2 4-4.2',
    )
    mark.setAttribute('class', 'mark')
    svg.appendChild(mark)
  }
  return svg
}

export function ago(at: number | null, now: number, locale: string): string {
  if (!at) return ''
  const s = Math.round((now - at) / 1000)
  // 'short', not 'narrow': Chromium's Russian narrow past form is a bare minus ("-21 мин").
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
  const abs = Math.abs(s)
  if (abs < 60) return rtf.format(-Math.sign(s) * 0, 'second')
  if (abs < 3600) return rtf.format(-Math.round(s / 60), 'minute')
  if (abs < 86400) return rtf.format(-Math.round(s / 3600), 'hour')
  return rtf.format(-Math.round(s / 86400), 'day')
}
export const when = (at: number, locale: string) =>
  new Date(at).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Bot text is Markdown; cards show it plain (emphasis and code marks dropped, links as their text). */
export const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
