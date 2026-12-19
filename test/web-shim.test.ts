// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://127.0.0.1:47615/"}
// The web page's stand-in for Orca: where the access key lives, and that it never goes back into
// the address. Plus a rule for everything in ui/: bot text is only ever set as text.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'SECRET-KEY-VALUE-0123456789abcdefghijklmnopq'
const fetched: { path: string; headers: Record<string, string> }[] = []

async function loadPage(hash: string) {
  vi.resetModules()
  fetched.length = 0
  history.replaceState(null, '', '/' + hash)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: { headers: Record<string, string> }) => {
      fetched.push({ path, headers: init.headers })
      return { ok: true, status: 200, json: async () => ({ bots: [{ id: 'bot-1', name: 'Nova' }] }) }
    }),
  )
  await import('../ui/web-shim')
  return globalThis as unknown as { orca: { document: { get(): Promise<unknown> } }; kfbPicker: () => HTMLElement }
}

beforeEach(() => {
  sessionStorage.clear()
  if (typeof localStorage !== 'undefined') localStorage.clear()
})

describe('the access key of the web page', () => {
  it('leaves the address before anything is drawn and is kept for this tab only', async () => {
    await loadPage(`#k=${KEY}&bot=bot-1`)
    expect(location.hash).toBe('#bot=bot-1')
    expect(location.href).not.toContain(KEY)
    expect(sessionStorage.getItem('kanban-for-bot:key')).toBe(KEY)
    if (typeof localStorage !== 'undefined') expect(JSON.stringify({ ...localStorage })).not.toContain(KEY)
    expect(document.cookie).not.toContain(KEY)
  })

  it('is sent as a header, and still known after a reload that has no key in the address', async () => {
    const page = await loadPage(`#k=${KEY}&bot=bot-1`)
    await page.orca.document.get()
    expect(fetched[0]!.headers.authorization).toBe('Bearer ' + KEY)
    expect(fetched[0]!.path).not.toContain(KEY)
    const again = await loadPage('#bot=bot-1')
    await again.orca.document.get()
    expect(fetched[0]!.headers.authorization).toBe('Bearer ' + KEY)
  })

  it('does not come back into the address when another bot is chosen', async () => {
    const page = await loadPage(`#k=${KEY}&bot=bot-1`)
    await page.orca.document.get()
    const select = page.kfbPicker() as HTMLSelectElement
    select.value = 'bot-1'
    select.dispatchEvent(new Event('change'))
    expect(location.href).not.toContain(KEY)
    expect(location.hash).toBe('#bot=bot-1')
  })

  it('never reaches the address for a demo link either', async () => {
    await loadPage(`#k=${KEY}&bot=bot-1&demo=1`)
    expect(location.hash).toBe('#bot=bot-1&demo=1')
  })
})

describe('what ui/ may do with text from a bot', () => {
  const files = readdirSync('ui')
    .filter((f) => f.endsWith('.ts'))
    .map((f) => [f, readFileSync(join('ui', f), 'utf8')] as const)
  const code = (text: string) => text.replace(/\/\*[^]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('never parses markup', () => {
    for (const [name, text] of files)
      expect(code(text), name).not.toMatch(
        /innerHTML|outerHTML|insertAdjacentHTML|document\.write|srcdoc|createContextualFragment/,
      )
  })

  it('never builds a link from text', () => {
    for (const [name, text] of files) {
      const lines = code(text).split('\n')
      const bad = lines.filter((l) => /\bhref\b|window\.open|\.src\s*=|\bsrc:/.test(l))
      expect(bad, name).toEqual([])
    }
  })

  it('only hands the Orca app a link built from ids and numbers', () => {
    for (const [name, text] of files)
      for (const m of code(text).matchAll(/location\.assign\(([^)]*)\)/g))
        expect(m[1], name).toMatch(/itemLink|orca:\/\/bot\//)
  })
})
