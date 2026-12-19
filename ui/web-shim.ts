// Lets the editor run as an ordinary web page: stands in for the `orca` object Orca gives a plugin
// frame, reading from the board server that served the page. The access key and the chosen bot
// are in the link's fragment (`#k=…&bot=…`), which the browser never sends anywhere by itself.
import { itemLink } from '../src/core/board'
import { serializeBoardFile } from '../src/core/boardfile'
import { demoOverview } from '../src/core/demo-overview'
import { demoBoard } from '../src/core/demo-overview'
import { fill, runsInWindow, setInWindow, words } from '../src/core/labels'
import type { ClosedRange } from '../src/core/model'
import type { Overview } from '../src/core/overview'
import type { BotsReply, SnapshotReply, WebBot } from '../src/core/web'
import { h } from './dom'
import { hideLive, retired } from './demo-change'
import { picker, restoreWindowView, selectBoard, viewStorage, WINDOW_VIEW_KEY } from './web-view'

const POLL_MS = 30_000
/** A request the server does not answer in this long is a silent server. */
const REQUEST_MS = 15_000
const SESSION_KEY = 'kanban-for-bot:key'
const DOOR_KEY = 'kanban-for-bot:door'
/** The page was opened by the floating window: its recovery texts say how to bring the board back to it. */
const WINDOW_KEY = 'kanban-for-bot:window'
/** The door's "Demo data" setting was on when this page's session was made. */
const DEMO_KEY = 'kanban-for-bot:demo'
/** The plugin runs on a Mac, where the floating window exists. */
const FLOAT_KEY = 'kanban-for-bot:float'
const params = new URLSearchParams(location.hash.slice(1))

/** Best effort: the token may be long dead. */
async function endSession(token: string): Promise<void> {
  await fetch('/api/session/end', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: '{}',
    cache: 'no-store',
  }).catch(() => undefined)
}

/** The access key (read door) or a one-time ticket (the plugin's door) comes in the link's fragment
 *  once. Either leaves the address before anything is drawn; what the page keeps is in this tab's
 *  session storage only (never local storage, a cookie or the address). */
/** Whether the door said the floating window can exist here (it runs on a Mac). */
let floatMac = false
function takeSecrets(): { key: string; ticket: string; door: boolean } {
  let key = params.get('k') ?? ''
  const ticket = params.get('t') ?? ''
  let door = false
  try {
    if (ticket) {
      // A new ticket wins over whatever the tab still holds (a window that quit without ending its
      // session, say): the old token is ended, at the door if it still answers, and forgotten.
      const old = sessionStorage.getItem(SESSION_KEY)
      if (old && sessionStorage.getItem(DOOR_KEY) === '1') void endSession(old)
      for (const name of [SESSION_KEY, DOOR_KEY, WINDOW_KEY, WINDOW_VIEW_KEY, DEMO_KEY, FLOAT_KEY]) {
        sessionStorage.removeItem(name)
      }
      key = ''
    } else if (key) sessionStorage.setItem(SESSION_KEY, key)
    else key = sessionStorage.getItem(SESSION_KEY) ?? ''
    door = !ticket && sessionStorage.getItem(DOOR_KEY) === '1'
    setInWindow(!ticket && sessionStorage.getItem(WINDOW_KEY) === '1')
    if (runsInWindow()) restoreWindowView()
    if (!ticket && sessionStorage.getItem(DEMO_KEY) === '1') params.set('demo', '1')
    floatMac = !ticket && sessionStorage.getItem(FLOAT_KEY) === '1'
  } catch {
    // No session storage: the key lives as long as this page does.
  }
  params.delete('k')
  params.delete('t')
  history.replaceState(null, '', location.pathname + location.search + (params.size ? '#' + params.toString() : ''))
  return { key, ticket, door }
}
const taken = takeSecrets()
let key = taken.key
/** Pages served by the plugin's own door can ask it to open an item in Orca. */
let door = taken.door
/** Settles when a ticket has been traded for a session (at once when there is none). */
let tradeError: Error | null = null
const ready: Promise<void> = taken.ticket ? trade(taken.ticket) : Promise.resolve()

async function trade(ticket: string): Promise<void> {
  try {
    const response = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
      cache: 'no-store',
    })
    const body = (await response.json().catch(() => ({}))) as {
      token?: string
      bot?: string
      error?: string
      window?: boolean
      demo?: boolean
      float?: boolean
    }
    if (!response.ok || !body.token) throw failed(body.error ?? `HTTP ${response.status}`, 'key')
    key = body.token
    door = true
    setInWindow(body.window === true)
    if (body.demo === true) {
      demo = true
      forgetBot()
    } else if (body.window && body.bot) {
      botId = body.bot
      params.set('bot', botId)
      history.replaceState(null, '', location.pathname + location.search + '#' + params.toString())
    }
    // Persist the hand-over at exchange time, before the first roster or board read can be interrupted.
    floatMac = body.float === true
    try {
      sessionStorage.setItem(SESSION_KEY, key)
      sessionStorage.setItem(DOOR_KEY, '1')
      if (body.window === true) sessionStorage.setItem(WINDOW_KEY, '1')
      if (body.window && botId && !demo) selectBoard()
      if (body.demo === true) sessionStorage.setItem(DEMO_KEY, '1')
      if (body.float === true) sessionStorage.setItem(FLOAT_KEY, '1')
    } catch {
      // The session lasts as long as this page does.
    }
  } catch (error) {
    tradeError = error instanceof Error ? error : failed(String(error), 'server')
  }
}
let demo = params.get('demo') === '1'
let botId = params.get('bot') ?? ''
let bots: WebBot[] = []
let pendingBot: string | null = null
let awaitingRoster = false
const w = () => words(navigator.language)

function forgetBot() {
  pendingBot = null
  bots = []
  botId = ''
  params.delete('bot')
  params.set('demo', '1')
  history.replaceState(null, '', location.pathname + location.search + '#' + params.toString())
}

function checkDemo(body: { demo?: unknown; code?: unknown }) {
  if (door && !demo && (body.demo === true || body.code === 'demo')) {
    demo = true
    hideLive(navigator.language)
    forgetBot()
    try {
      sessionStorage.setItem(DEMO_KEY, '1')
    } catch {
      // The address also asks only for the sample.
    }
    location.reload()
  }
  if (retired.signal.aborted) throw Error(w().demoChanged)
}

// A link with a key entered in a tab that already shows the board: the key is taken and leaves the
// address, and the page starts over with it.
addEventListener('hashchange', () => {
  const next = new URLSearchParams(location.hash.slice(1))
  const given = next.get('k')
  if (!given) return
  try {
    sessionStorage.setItem(SESSION_KEY, given)
  } catch {
    // No session storage: the reload below cannot keep the key.
  }
  key = given
  next.delete('k')
  history.replaceState(null, '', location.pathname + location.search + (next.size ? '#' + next.toString() : ''))
  location.reload()
})

/** A lasting notice while the server cannot be read; the board keeps what it last showed. */
let notice: HTMLElement | null = null
function offline(text: string | null) {
  if (retired.signal.aborted) return
  notice?.remove()
  // Without a board on screen the page itself says what failed; once is enough.
  const stale = text && document.querySelector('.board')
  notice = stale ? document.body.appendChild(h('div.offline', { role: 'alert' }, text)) : null
}

/** The server says which build it runs in every answer; a page loaded from an older build reloads. */
let loadedVersion = ''
function checkVersion(version: unknown) {
  if (typeof version !== 'string' || !version) return
  if (!loadedVersion) loadedVersion = version
  else if (version !== loadedVersion) {
    document.body.appendChild(h('div.offline', { role: 'status' }, w().updated))
    setTimeout(() => location.reload(), 800)
  }
}

/** An error tagged with where it came from: the server, the Orca behind it, or the key. */
function failed(text: string, kind: 'server' | 'orca' | 'key' | 'http' | 'older', cause?: unknown) {
  return Object.assign(Error(text, { cause }), { kind })
}

/** The door no longer knows this session (Orca restarted, or a newer page took its place): the page
 *  says so and asks nothing more, so that it does not count as noise at the door. */
function forgetKey() {
  key = ''
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Nothing kept.
  }
}

async function api<T>(path: string): Promise<T> {
  await ready
  if (!key) throw tradeError ?? failed(w().noKey, 'key')
  let response: Response
  let body: { error?: string; version?: string; demo?: boolean; code?: string }
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), REQUEST_MS)
  try {
    response = await fetch(path, {
      headers: { authorization: 'Bearer ' + key },
      cache: 'no-store',
      signal: limit.signal,
    })
    body = (await response.json().catch(() => ({}))) as { error?: string; version?: string }
    if (limit.signal.aborted) throw Error('The server did not finish its answer.')
  } catch (error) {
    offline(w().serverGone)
    throw failed(w().serverGone, 'server', error)
  } finally {
    clearTimeout(timer)
  }
  checkDemo(body)
  checkVersion(body.version)
  // A server of an older build has no overview and puts no version into its answers.
  if (path.startsWith('/api/overview') && (response.status === 404 || (response.ok && !body.version))) {
    const text = fill(w().olderServer, { host: location.hostname })
    offline(text)
    throw failed(text, 'older')
  }
  if (!response.ok) {
    if (response.status === 401) forgetKey()
    const text = response.status === 401 ? w().noKey : (body.error ?? `HTTP ${response.status}`)
    offline(text)
    throw failed(text, response.status === 401 ? 'key' : response.status === 502 ? 'orca' : 'http')
  }
  offline(null)
  return body as T
}

/** The plugin opens the item in Orca itself: from inside Orca's own browser an `orca://` link would
 *  ask the owner to confirm opening another app. Only an id and a number are sent. */
async function openThroughPlugin(target: string, number: number | undefined): Promise<string> {
  let response: Response
  try {
    response = await fetch('/api/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify(number === undefined ? { botId: target } : { botId: target, number }),
      cache: 'no-store',
    })
  } catch (error) {
    throw failed(w().serverGone, 'server', error)
  }
  if (!response.ok) {
    if (response.status === 401) forgetKey()
    const body = (await response.json().catch(() => ({}))) as { error?: string; code?: string }
    checkDemo(body)
    throw failed(
      response.status === 401 ? w().noKey : (body.error ?? `HTTP ${response.status}`),
      response.status === 401 ? 'key' : 'http',
    )
  }
  return w().openedByPlugin
}

/** Sends an answer to the door. Whatever the door says (a refusal too) is the reply; only a failure
 *  to reach it is an error, and then nobody can tell whether it arrived. */
async function postAnswer(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  await ready
  let response: Response
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
      cache: 'no-store',
    })
  } catch (error) {
    throw failed(w().serverGone, 'server', error)
  }
  if (response.status === 401) forgetKey()
  const reply = (await response.json().catch(() => ({}))) as Record<string, unknown>
  checkDemo({ demo: reply.demo, code: path === '/api/answer' ? undefined : reply.code })
  checkVersion(reply.version)
  const retry = Number(response.headers.get('retry-after'))
  return { status: response.status, body: retry > 0 ? { ...reply, retryAfter: retry } : reply }
}

async function request(name: string, input: Record<string, unknown>): Promise<unknown> {
  if (retired.signal.aborted) throw Error(w().demoChanged)
  if (name === 'board.mode') return door && !demo ? api('/api/session') : { demo }
  if (name === 'answer.send') {
    if (demo) return { status: 403, body: { outcome: 'refused', code: 'demo', message: w().demoNoOpen } }
    return postAnswer('/api/answer', input)
  }
  if (name === 'answer.block') {
    const reply = await postAnswer('/api/session/block', {})
    if (reply.status !== 200) throw failed(String(reply.body.error ?? `HTTP ${reply.status}`), 'http')
    return null
  }
  // The floating window's button: only a page the plugin's own door serves has one (the read door has no way in).
  if (name === 'float.state') return await ready.then(() => ({ mac: door && floatMac }))
  if (name === 'float.open') {
    if (demo) return { text: w().demoNoOpen }
    const reply = await postAnswer('/api/float', input)
    if (reply.status !== 200) throw failed(String(reply.body.error ?? `HTTP ${reply.status}`), 'http')
    return { text: String(reply.body.text ?? '') }
  }
  if (name === 'board.get') {
    if (demo) {
      // The demo board is made here, for the bot the page was asked about: nothing to read from the server.
      const range: ClosedRange = input.range === 'week' || input.range === 'all' ? input.range : 'today'
      const bot = bots.find((b) => b.id === String(input.botId))
      const base = demoBoard(bot?.id ?? String(input.botId), bot?.name ?? 'Demo bot')
      return { rev: `demo:${botId}:${range}`, snapshot: { ...base, range } } satisfies SnapshotReply
    }
    const query = new URLSearchParams({
      bot: String(input.botId),
      range: String(input.range),
      ...(input.fresh ? { fresh: '1' } : {}),
      ...(demo ? { demo: '1' } : {}),
    })
    return api<SnapshotReply>('/api/board?' + query.toString())
  }
  if (name === 'overview.get') {
    const query = new URLSearchParams({
      ...(typeof input.since === 'string' && input.since ? { since: input.since } : {}),
      ...(demo ? { demo: '1' } : {}),
    })
    return { overview: await api<Overview>('/api/overview?' + query.toString()) }
  }
  if (name === 'board.open') {
    if (demo) return w().demoNoOpen
    // Set in the click's own turn, so the browser allows handing the link to the Orca app. Only an
    // id and a number go into the link, never text.
    const number = typeof input.number === 'number' ? input.number : undefined
    const target = typeof input.botId === 'string' && input.botId ? input.botId : botId
    if (door) return openThroughPlugin(target, number)
    location.assign(number === undefined ? `orca://bot/${encodeURIComponent(target)}` : itemLink(target, number))
    return w().opening
  }
  return null
}

const light = matchMedia('(prefers-color-scheme: light)')
const theme = () => document.documentElement.classList.toggle('light', light.matches)
light.addEventListener('change', theme)
theme()

Object.assign(globalThis, {
  kfbPicker: () => picker(bots, botId, params),
  kfbSelectBot: (id: string) => {
    pendingBot = id
  },
  orca: {
    document: {
      async get() {
        const chosen = pendingBot
        await ready
        const target = chosen ?? botId
        if (!key) throw tradeError ?? failed(w().noKey, 'key')
        const list: BotsReply & { incomplete?: boolean } = demo
          ? { bots: demoOverview().bots.map(({ id, name }) => ({ id, name })) }
          : await api<BotsReply>('/api/bots')
        if (chosen !== pendingBot) throw Error(w().missingBot)
        pendingBot = null
        const selected = list.bots.find((b) => b.id === target)
        const found = selected ?? (!target || (demo && !chosen) ? list.bots[0] : undefined)
        awaitingRoster = !found && !chosen && !!list.incomplete
        // The Agents page can recover from a failed first roster without choosing a different bot.
        const bot = found ?? (awaitingRoster ? { id: target || 'unavailable', name: 'Kanban' } : undefined)
        if (!bot) throw Error(target ? w().missingBot : w().noBots)
        if (retired.signal.aborted) throw Error(w().demoChanged)
        if (demo && !selected && target) forgetBot()
        bots = list.bots
        botId = bot.id
        if (chosen) {
          params.set('bot', botId)
          history.replaceState(null, '', location.pathname + location.search + '#' + params.toString())
        }
        document.title = `${bot.name} · Kanban`
        const text = serializeBoardFile({ bot: bot.name, botId: bot.id, ...(demo ? { demo: true } : {}) })
        return { content: { kind: 'text', text } }
      },
      onDidChange: () => () => undefined,
    },
    storage: viewStorage(() => awaitingRoster),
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
