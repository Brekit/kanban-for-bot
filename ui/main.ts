// Editor entry. Runs in Orca's isolated frame and in the browser-style sandboxed srcdoc frame alike:
// one inline script, no network, no browser storage, no workers. State lives in the worker and in
// the plugin's own storage through `orca.storage`.
import { parseBoardFile, type BoardFile } from '../src/core/boardfile'
import { DEMO_BOT } from '../src/core/demo'
import { runsInWindow, words } from '../src/core/labels'
import type { ClosedRange, Snapshot, Task } from '../src/core/model'
import type { OverviewBot } from '../src/core/overview'
import type { BoardReply } from '../src/protocol'
import { agentsPage } from './agents-page'
import { boardView } from './board-view'
import type { Ctx, ViewState } from './context'
import { h } from './dom'
import { hideLive, retired } from './demo-change'
import { createShell, type View } from './shell'

/** Set by the web page (web-shim.ts); absent inside Orca. */
const web = globalThis as {
  kfbPicker?: () => HTMLElement
  /** The web page only: chooses which bot the one-bot board shows. */
  kfbSelectBot?: (id: string) => void
}
const root = document.getElementById('app') ?? document.body.appendChild(h('div', { id: 'app' }))
// Read on every render: Orca's frame shell learns the locale from its `hello`, after this module runs.
const currentLocale = () => (typeof orca !== 'undefined' && orca.locale) || navigator.language || 'en'

function message(text: string, into: HTMLElement = root) {
  into.replaceChildren(h('div.message', { role: 'status' }, h('p', null, text)))
}

/** The tab's error state: what failed and what to do, never an empty board. */
function failure(text: string, retry?: () => void, into: HTMLElement = root) {
  const w = words(currentLocale())
  into.replaceChildren(
    h(
      'div.message.failure',
      { role: 'alert' },
      h('strong', null, w.loadFailed),
      h('p', null, text),
      h('p.hint', null, web.kfbPicker ? w.webHint : w.logsHint),
      retry ? h('button.answer', { type: 'button', onclick: retry }, w.refresh) : null,
    ),
  )
}

/** A page opened without a valid key says so in one sentence: nothing here can be retried. */
function noKey(into: HTMLElement = root) {
  into.replaceChildren(h('div.message.failure', { role: 'alert' }, h('p', null, words(currentLocale()).noKeyPage)))
}

async function readFile(): Promise<BoardFile> {
  if (!web.kfbPicker && (await orca.plugin.request('board.mode', {}))?.demo)
    return { bot: DEMO_BOT.name, botId: DEMO_BOT.id, demo: true }
  const api = orca.document
  if (!api) throw Error('This view needs a board file.')
  const doc = await api.get()
  if (doc.content.kind !== 'text') throw Error('The board file must be text.')
  const parsed = parseBoardFile(doc.content.text)
  if ('error' in parsed) throw Error(parsed.error)
  return parsed
}

/** Who the worker reads for this file; a demo file says so. */
const targetOf = (file: BoardFile) => ({ botId: file.botId, bot: file.bot, ...(file.demo ? { demo: true } : {}) })

async function fetchBoard(
  file: BoardFile,
  range: ClosedRange,
  fresh: boolean,
): Promise<{ rev: string; snapshot: Snapshot }> {
  const target = targetOf(file)
  const reply: BoardReply = await orca.plugin.request('board.get', { ...target, range, fresh }, { timeoutMs: 120_000 })
  if ('snapshot' in reply) {
    if (reply.demo && !file.demo) hideLive(currentLocale())
    return reply
  }
  const parts: string[] = []
  for (let index = 0; index < reply.chunks; index++)
    parts.push((await orca.plugin.request('board.chunk', { rev: reply.rev, index })).data)
  return { rev: reply.rev, snapshot: JSON.parse(parts.join('')) as Snapshot }
}

/** A saved (or demo-file) view, with anything unexpected dropped. Only a demo file opens a drawer. */
function viewOf(v: unknown, withSelection = false): ViewState {
  const r = v && typeof v === 'object' ? (v as Partial<ViewState>) : {}
  const sel = r.selected
  return {
    filter: typeof r.filter === 'string' ? r.filter : 'all',
    range: r.range === 'week' || r.range === 'all' ? r.range : 'today',
    expanded: Array.isArray(r.expanded) ? r.expanded.filter((n): n is number => typeof n === 'number').slice(-50) : [],
    selected:
      withSelection && sel && typeof sel === 'object' && typeof sel.number === 'number'
        ? { number: sel.number, ...(typeof sel.worker === 'string' ? { worker: sel.worker } : {}) }
        : null,
  }
}

async function loadState(key: string): Promise<ViewState> {
  try {
    return viewOf(await orca.storage.get(key))
  } catch {
    return viewOf(null)
  }
}

async function start() {
  if (typeof orca === 'undefined') return message('Open this file in Orca.')
  let file: BoardFile
  try {
    file = await readFile()
  } catch (error) {
    if ((error as { kind?: string } | null)?.kind === 'key') return noKey()
    // On the web page the cause is usually passing (Orca or the server was down): offer a retry.
    const retry = web.kfbPicker ? () => location.reload() : undefined
    return failure(String(error instanceof Error ? error.message : error), retry)
  }
  if (retired.signal.aborted) return
  let stateKey = 'view:' + file.botId
  const state = file.demo && file.view ? viewOf(file.view, true) : await loadState(stateKey)
  let snapshot: Snapshot | null = null
  let rev = ''
  let loading: Promise<void> | null = null
  /** Which bot and range the read in flight is for: another one is not waited for. */
  let loadingFor = ''
  /** What the Board on screen was drawn from; the same picture is not drawn again. */
  let drawn = ''
  let view: View = web.kfbPicker ? 'agents' : 'board'
  async function checkMode() {
    if (file.demo || retired.signal.aborted) return
    const mode = await orca.plugin.request('board.mode', {}).catch(() => null)
    if (mode?.demo) hideLive(currentLocale())
  }
  const shell = createShell(root, () => words(currentLocale()), {
    view: (v) => void setView(v),
    refresh: () => {
      void checkMode()
      if (view === 'board') act.refresh()
      agents.refresh()
    },
  })
  const savedView = await Promise.resolve(orca.storage.get('view-mode')).catch(() => null)
  if (savedView === 'agents' || savedView === 'board') view = savedView
  async function setView(next: View) {
    view = next
    shell.setView(view)
    void Promise.resolve(orca.storage.set('view-mode', view)).catch(() => undefined)
    if (view === 'agents') agents.start()
    else {
      // Whatever was shown last is drawn at once, and the board is asked again: it may have
      // changed while the Agents view was on screen.
      render()
      void load(false)
    }
  }

  const save = () => {
    const { filter, range, expanded } = state
    void Promise.resolve(orca.storage.set(stateKey, { filter, range, expanded })).catch(() => undefined)
  }
  const tell = (text: string) => {
    if (retired.signal.aborted) return
    const toast = h('div.toast', { role: 'status' }, text)
    document.body.appendChild(toast)
    setTimeout(() => toast.remove(), 3500)
  }
  // The window is a Mac thing: the button shows where the plugin says so, never in the window itself or on the read door's page.
  void Promise.resolve(orca.plugin.request('float.state', {})).then(
    (state) => {
      if (state?.mac && !runsInWindow() && !file.demo)
        shell.setFloat(
          () => {
            if (view === 'board' && (!snapshot || snapshot.bot.id !== file.botId))
              return tell(words(currentLocale()).missingBot)
            const selected = view === 'board' && snapshot ? { botId: snapshot.bot.id, hostKey: snapshot.bot.hostKey } : {}
            void Promise.resolve(orca.plugin.request('float.open', selected)).then(
              (reply) => tell(reply.text),
              (error: unknown) => tell(String(error instanceof Error ? error.message : error)),
            )
          },
        )
    },
    () => undefined,
  )
  const act: Ctx['act'] = {
    select: (number, worker) => {
      state.selected = { number, ...(worker ? { worker } : {}) }
      render()
    },
    close: () => {
      state.selected = null
      render()
    },
    toggle: (number) => {
      state.expanded = state.expanded.includes(number)
        ? state.expanded.filter((n) => n !== number)
        : [...state.expanded, number]
      save()
      render()
    },
    answer: (task: Task) => {
      void orca.plugin
        .request('board.open', { ...targetOf(file), kind: 'item', number: task.number })
        .then(tell, (e: unknown) => tell(String(e instanceof Error ? e.message : e)))
    },
    openHome: () => {
      void orca.plugin
        .request('board.open', { ...targetOf(file), kind: 'home' })
        .then(tell, (e: unknown) => tell(String(e)))
    },
    setFilter: (filter) => {
      state.filter = filter
      save()
      render()
    },
    setRange: (range) => {
      state.range = range
      save()
      void load(false)
    },
    refresh: () => {
      void orca.plugin
        .request('board.refresh', targetOf(file))
        .then(() => load(true))
        .catch((e: unknown) => tell(String(e)))
    },
  }

  let selection = 0
  const agents = agentsPage({
    shell,
    locale: currentLocale,
    demo: !!file.demo,
    onBoard: () => view === 'board',
    tell,
    changed: () => render(),
    ...(web.kfbSelectBot
      ? {
          showBoard: (bot: OverviewBot) => {
            const attempt = ++selection
            web.kfbSelectBot?.(bot.id)
            void readFile().then(
              async (next) => {
                // The chosen bot's own view: its filter, its open item, its storage key.
                const key = 'view:' + next.botId
                const nextState = next.demo && next.view ? viewOf(next.view, true) : await loadState(key)
                if (attempt !== selection) return
                file = next
                stateKey = key
                Object.assign(state, nextState)
                snapshot = null
                rev = ''
                drawn = ''
                message(words(currentLocale()).loading, shell.boardHost)
                void load(true)
                void setView('board')
              },
              (e: unknown) => attempt === selection && tell(String(e)),
            )
          },
        }
      : {}),
  })

  function render() {
    if (retired.signal.aborted || !snapshot || view !== 'board') return
    const locale = currentLocale()
    const now = Date.now()
    const here = agents.latest()?.bots.find((b) => b.id === snapshot!.bot.id)
    // Drawn again when the picture, the owner's choices, the agents of this bot or the minute changed.
    const sig = JSON.stringify([
      rev,
      state,
      here,
      Math.floor(now / 60_000),
      Math.floor(snapshot.fetchedAt / 60_000),
      locale,
    ])
    if (sig === drawn && shell.boardHost.querySelector('.board')) return
    drawn = sig
    const scroll = Array.from(root.querySelectorAll<HTMLElement>('.col-body'), (el) => el.scrollTop)
    const boardScroll = root.querySelector<HTMLElement>('.board')?.scrollLeft ?? 0
    const boardTop = root.querySelector<HTMLElement>('.board')?.scrollTop ?? 0
    const drawerScroll = root.querySelector<HTMLElement>('.drawer')?.scrollTop ?? 0
    shell.boardHost.replaceChildren(
      boardView({
        snapshot,
        w: words(locale),
        locale,
        now,
        state,
        act,
        picker: web.kfbPicker,
        ...(here ? { agentsOf: here } : {}),
      }),
    )
    root.querySelectorAll<HTMLElement>('.col-body').forEach((el, i) => (el.scrollTop = scroll[i] ?? 0))
    const board = root.querySelector<HTMLElement>('.board')
    if (board) {
      board.scrollLeft = boardScroll
      board.scrollTop = boardTop
    }
    const drawerEl = root.querySelector<HTMLElement>('.drawer')
    if (drawerEl) drawerEl.scrollTop = drawerScroll
  }

  function load(fresh: boolean): Promise<void> {
    if (retired.signal.aborted) return Promise.resolve()
    const wanted = file.botId + '|' + state.range
    if (loading && loadingFor === wanted) return loading
    loadingFor = wanted
    if (fresh) drawn = ''
    const read: Promise<void> = fetchBoard(file, state.range, fresh)
      .then((reply) => {
        if (retired.signal.aborted || loadingFor !== wanted) return
        rev = reply.rev
        snapshot = reply.snapshot
        render()
      })
      .catch((error: unknown) => {
        if (loadingFor !== wanted) return
        const text = error instanceof Error ? error.message : String(error)
        if (snapshot) tell(text)
        else failure(text, () => void load(true), shell.boardHost)
      })
      .finally(() => {
        if (loading === read) loading = null
      })
    loading = read
    return read
  }

  message(words(currentLocale()).loading, shell.boardHost)
  orca.plugin.on('board.changed', (push) => {
    if (push.demo && !file.demo) return hideLive(currentLocale())
    if (view === 'board' && push.botId === file.botId && push.rev !== rev && !document.hidden) void load(false)
  })
  orca.document?.onDidChange(() => {
    if (file.demo || retired.signal.aborted) return
    void readFile().then(
      (next) => {
        if (next.demo && !file.demo) return hideLive(currentLocale())
        if (next.botId === file.botId) return
        file = next
        snapshot = null
        rev = ''
        drawn = ''
        void load(true)
      },
      () => undefined,
    )
  })
  document.addEventListener('visibilitychange', () => {
    if (retired.signal.aborted) return
    if (!document.hidden && !file.demo) {
      root.hidden = true
      void checkMode().finally(() => { root.hidden = false })
    }
    void orca.plugin
      .request('board.visibility', { ...targetOf(file), visible: !document.hidden })
      .catch(() => undefined)
    // The Agents view does not read a board.
    if (!document.hidden && view === 'board') void load(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selected) act.close()
  })
  const timer = setInterval(render, 30_000)
  retired.signal.addEventListener('abort', () => {
    clearInterval(timer)
    agents.stop()
    snapshot = null
    state.selected = null
    selection++
  })
  shell.setView(view)
  // Not `fresh`: the worker answers from a board it read moments ago and refreshes behind it.
  const first = view === 'board' ? load(false) : null
  // The overview is asked whichever view is on screen: the count, the Live line and "Agent now" stay true.
  agents.start()
  await first
}

void start().catch((error: unknown) => failure(String(error)))
