// Lets the editor run as an ordinary web page: stands in for the `orca` object Orca gives a plugin
// frame, reading from the board server that served the page. The access key and the chosen bot
// are in the link's fragment (`#k=…&bot=…`), which the browser never sends anywhere by itself.
import { itemLink } from '../src/core/board'
import { serializeBoardFile } from '../src/core/boardfile'
import { words } from '../src/core/labels'
import type { BotsReply, SnapshotReply, WebBot } from '../src/core/web'
import { h } from './dom'

const POLL_MS = 30_000
const params = new URLSearchParams(location.hash.slice(1))
const key = params.get('k') ?? ''
const demo = params.get('demo') === '1'
let botId = params.get('bot') ?? ''
let bots: WebBot[] = []
const w = () => words(navigator.language)

/** A lasting notice while the server cannot be read; the board keeps what it last showed. */
let notice: HTMLElement | null = null
function offline(text: string | null) {
  notice?.remove()
  // Without a board on screen the page itself says what failed; once is enough.
  const stale = text && document.querySelector('.board')
  notice = stale ? document.body.appendChild(h('div.offline', { role: 'alert' }, text)) : null
}

async function api<T>(path: string): Promise<T> {
  if (!key) throw Error(w().noKey)
  let response: Response
  try {
    response = await fetch(path, { headers: { authorization: 'Bearer ' + key }, cache: 'no-store' })
  } catch (error) {
    offline(w().serverGone)
    throw Error(w().serverGone, { cause: error })
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) {
    const text = response.status === 401 ? w().noKey : (body.error ?? `HTTP ${response.status}`)
    offline(text)
    throw Error(text)
  }
  offline(null)
  return body as T
}

function picker(): HTMLElement {
  const select = h(
    'select.bot-picker',
    {
      'aria-label': w().pickBot,
      onchange: (event: Event) => {
        params.set('bot', (event.target as HTMLSelectElement).value)
        location.hash = params.toString()
        location.reload()
      },
    },
    bots.map((b) => h('option', { value: b.id }, b.name)),
  ) as HTMLSelectElement
  select.value = botId
  return select
}

const stored = (name: string) => 'kanban-for-bot:' + name
const storage = {
  async get(name: string) {
    try {
      return JSON.parse(localStorage.getItem(stored(name)) ?? 'null') as unknown
    } catch {
      return null
    }
  },
  async set(name: string, value: unknown) {
    try {
      localStorage.setItem(stored(name), JSON.stringify(value))
    } catch {
      // A private window: the view is simply not remembered.
    }
  },
}

async function request(name: string, input: Record<string, unknown>): Promise<unknown> {
  if (name === 'board.get') {
    const query = new URLSearchParams({
      bot: String(input.botId),
      range: String(input.range),
      ...(input.fresh ? { fresh: '1' } : {}),
      ...(demo ? { demo: '1' } : {}),
    })
    return api<SnapshotReply>('/api/board?' + query.toString())
  }
  if (name === 'board.open') {
    if (demo) return w().demoNoOpen
    // Set in the click's own turn, so the browser allows handing the link to the Orca app.
    const number = typeof input.number === 'number' ? input.number : undefined
    location.assign(number === undefined ? `orca://bot/${botId}` : itemLink(botId, number))
    return w().opening
  }
  return null
}

const light = matchMedia('(prefers-color-scheme: light)')
const theme = () => document.documentElement.classList.toggle('light', light.matches)
light.addEventListener('change', theme)
theme()

Object.assign(globalThis, {
  kfbPicker: picker,
  orca: {
    document: {
      async get() {
        bots = (await api<BotsReply>('/api/bots')).bots
        const bot = bots.find((b) => b.id === botId) ?? bots[0]
        if (!bot) throw Error(w().noBots)
        botId = bot.id
        document.title = `${bot.name} · Kanban`
        const text = serializeBoardFile({ bot: bot.name, botId: bot.id, ...(demo ? { demo: true } : {}) })
        return { content: { kind: 'text', text } }
      },
      onDidChange: () => () => undefined,
    },
    storage,
    plugin: {
      request,
      on(event: string, listener: (payload: { botId: string; rev: string }) => void) {
        const timer = setInterval(() => {
          if (event === 'board.changed' && !document.hidden) listener({ botId, rev: 'poll' })
        }, POLL_MS)
        return () => clearInterval(timer)
      },
    },
  },
})
