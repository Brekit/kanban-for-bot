// Editor entry. Runs in Orca's isolated frame and in the browser-style sandboxed srcdoc frame alike:
// one inline script, no network, no browser storage, no workers. State lives in the worker and in
// the plugin's own storage through `orca.storage`.
import { parseBoardFile, type BoardFile } from '../src/core/boardfile'
import { words } from '../src/core/labels'
import type { ClosedRange, Snapshot, Task } from '../src/core/model'
import type { BoardReply } from '../src/protocol'
import { boardView } from './board-view'
import type { Ctx, ViewState } from './context'
import { h } from './dom'

/** Set by the web page (web-shim.ts); absent inside Orca. */
const web = globalThis as { kfbPicker?: () => HTMLElement }
const root = document.getElementById('app') ?? document.body.appendChild(h('div', { id: 'app' }))
// Read on every render: Orca's frame shell learns the locale from its `hello`, after this module runs.
const currentLocale = () => (typeof orca !== 'undefined' && orca.locale) || navigator.language || 'en'

function message(text: string) {
  root.replaceChildren(h('div.message', { role: 'status' }, h('p', null, text)))
}

/** The tab's error state: what failed and what to do, never an empty board. */
function failure(text: string, retry?: () => void) {
  const w = words(currentLocale())
  root.replaceChildren(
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

async function readFile(): Promise<BoardFile> {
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
  if ('snapshot' in reply) return reply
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
    // On the web page the cause is usually passing (Orca or the server was down): offer a retry.
    const retry = web.kfbPicker ? () => location.reload() : undefined
    return failure(String(error instanceof Error ? error.message : error), retry)
  }
  const stateKey = 'view:' + file.botId
  const state = file.demo && file.view ? viewOf(file.view, true) : await loadState(stateKey)
  let snapshot: Snapshot | null = null
  let rev = ''
  let loading: Promise<void> | null = null

  const save = () => {
    const { filter, range, expanded } = state
    void Promise.resolve(orca.storage.set(stateKey, { filter, range, expanded })).catch(() => undefined)
  }
  const tell = (text: string) => {
    const toast = h('div.toast', { role: 'status' }, text)
    document.body.appendChild(toast)
    setTimeout(() => toast.remove(), 3500)
  }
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

  function render() {
    if (!snapshot) return
    const scroll = Array.from(root.querySelectorAll<HTMLElement>('.col-body'), (el) => el.scrollTop)
    const boardScroll = root.querySelector<HTMLElement>('.board')?.scrollLeft ?? 0
    const drawerScroll = root.querySelector<HTMLElement>('.drawer')?.scrollTop ?? 0
    const locale = currentLocale()
    root.replaceChildren(
      boardView({ snapshot, w: words(locale), locale, now: Date.now(), state, act, picker: web.kfbPicker }),
    )
    root.querySelectorAll<HTMLElement>('.col-body').forEach((el, i) => (el.scrollTop = scroll[i] ?? 0))
    const board = root.querySelector<HTMLElement>('.board')
    if (board) board.scrollLeft = boardScroll
    const drawerEl = root.querySelector<HTMLElement>('.drawer')
    if (drawerEl) drawerEl.scrollTop = drawerScroll
  }

  function load(fresh: boolean): Promise<void> {
    loading ??= fetchBoard(file, state.range, fresh)
      .then((reply) => {
        rev = reply.rev
        snapshot = reply.snapshot
        render()
      })
      .catch((error: unknown) => {
        const text = error instanceof Error ? error.message : String(error)
        if (snapshot) tell(text)
        else failure(text, () => void load(true))
      })
      .finally(() => (loading = null))
    return loading
  }

  message(words(currentLocale()).loading)
  orca.plugin.on('board.changed', (push) => {
    if (push.botId === file.botId && push.rev !== rev && !document.hidden) void load(false)
  })
  orca.document?.onDidChange(() => {
    void readFile().then(
      (next) => {
        if (next.botId === file.botId) return
        file = next
        snapshot = null
        rev = ''
        void load(true)
      },
      () => undefined,
    )
  })
  document.addEventListener('visibilitychange', () => {
    void orca.plugin
      .request('board.visibility', { ...targetOf(file), visible: !document.hidden })
      .catch(() => undefined)
    if (!document.hidden) void load(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selected) act.close()
  })
  setInterval(render, 30_000)
  // Not `fresh`: the worker answers from a board it read moments ago and refreshes behind it.
  await load(false)
}

void start().catch((error: unknown) => failure(String(error)))
