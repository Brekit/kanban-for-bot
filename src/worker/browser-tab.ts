// Opens the web board as a tab of Orca's own browser, in the workspace the owner is looking at.
//
// Orca's plugin API (host API 1.x) has no method for this: `shell.openExternal` is the system
// browser, and `workspace.open` / `editor.open` / `commands.run` show workspaces, files and fixed
// actions. What Orca does offer is its command line: `orca tab create --url … --worktree …` opens a
// URL as a browser tab of a workspace, and `tab list`, `goto`, `reload` and `tab switch` find and
// reuse one. The plugin's worker runs inside the Orca window's app, so those commands act on the
// window the owner is using, also when the bot and the board live on a paired server.
import type { OrcaWorkerApi } from 'orca/worker'
import { TabCommandError, type TabRunner } from './tab'

/** `orca`: a browser tab where this computer can serve it, else the plugin's own tab; `tab`: always the
 *  plugin's own tab; `browser`: the system browser; `float`: the floating window (macOS), else as `orca`. */
export type OpenWhere = 'orca' | 'tab' | 'browser' | 'float'

/** The "Open the web board in" setting; the default is `orca`. */
export const openWhere = (value: unknown): OpenWhere => (value === 'browser' || value === 'tab' || value === 'float' ? value : 'orca')

/** Why a tab could not be used. The text is shown to the owner, so it never holds the board's key. */
export class TabError extends Error {}

/** The link without its fragment, where the board's key is. */
export const withoutKey = (text: string) => text.replace(/#\S*/g, '#…')

/** A workspace id from `workspace.readContext`, as the CLI's `--worktree` names it. */
export function selectorOf(workspaceId: string): string {
  return /^(folder|identity|id|path|name|branch|issue):/.test(workspaceId) ? workspaceId : `id:${workspaceId}`
}

interface Tab {
  browserPageId: string
  url: string
  loaded: boolean | null
}

function tabsOf(value: unknown): Tab[] {
  const list = value && typeof value === 'object' && 'tabs' in value && Array.isArray(value.tabs) ? value.tabs : []
  return list.flatMap((t: unknown) => {
    if (!t || typeof t !== 'object') return []
    const id = 'browserPageId' in t && typeof t.browserPageId === 'string' ? t.browserPageId : null
    const url = 'url' in t && typeof t.url === 'string' ? t.url : ''
    return id
      ? [{ browserPageId: id, url, loaded: 'loaded' in t && typeof t.loaded === 'boolean' ? t.loaded : null }]
      : []
  })
}

function parts(url: string): { origin: string; path: string; hash: string } | null {
  try {
    const u = new URL(url)
    return { origin: u.origin, path: u.pathname + u.search, hash: u.hash }
  } catch {
    return null
  }
}

/** The tabs this plugin opened: per workspace (and server), the page id and the link it was opened
 *  with. In memory only, so a restart of the plugin forgets them, and the link (with its key) is
 *  never written anywhere. */
export type TabMemory = Map<string, { pageId: string; link: string }>
const remembered: TabMemory = new Map()

export interface TabOptions {
  orca: OrcaWorkerApi
  /** Runs the tab commands; see tab.ts for why it is not the shared runner. */
  tab: TabRunner
  log: (line: string) => void
  memory?: TabMemory
  /** Told which tab now shows the link, and how to take that same tab to another link. */
  placed?: (tab: { go(url: string): Promise<void> }) => void
}

/** Whether the workspace in front is one of this computer's own. A browser tab of a workspace that lives
 *  on a paired server is drawn here but loads its pages from the server, where this computer's loopback
 *  door does not exist. `'none'`: Orca has no workspace in front, so there is no place for a browser tab.
 *  `null`: it could not be told (Orca did not answer), and nothing is assumed. The CLI's catalog is this
 *  computer's own, so it does not list a server's. */
export async function focusIsLocal(o: Pick<TabOptions, 'orca' | 'tab' | 'log'>): Promise<boolean | 'none' | null> {
  let context: { workspaceId?: string | null } | null
  try {
    context = await o.orca.host.call('workspace.readContext', {})
  } catch {
    o.log('tab: could not tell whether a workspace is in front')
    return null
  }
  const workspaceId = context?.workspaceId
  if (!workspaceId) return 'none'
  try {
    await o.tab(['tab', 'list'], { worktree: selectorOf(workspaceId) })
    return true
  } catch (error) {
    if (error instanceof TabCommandError && error.code === 'selector_not_found') return false
    o.log('tab: could not tell whether the workspace in front is on this computer')
    return null
  }
}

/** What a tab was asked to show: `opened` is a new tab, `reused` one this plugin opened before. */
export type TabResult = 'opened' | 'reused'

const pageIdOf = (result: unknown): string | null => {
  const r = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
  const inner = r.tab && typeof r.tab === 'object' ? (r.tab as Record<string, unknown>) : {}
  const id = r.browserPageId ?? inner.browserPageId
  return typeof id === 'string' && id ? id : null
}

/**
 * Shows `url` in an Orca browser tab of the focused workspace. The tab this plugin opened for the
 * same link is shown again instead of adding another (its page id is remembered; a row that Orca
 * has not loaded yet counts as existing). The page takes its key out of the address once loaded, so
 * the address of a tab cannot say whether it holds the key: a tab on the board's address that this
 * plugin did not open, or opened for another link, is closed and opened afresh with this link.
 *
 * `servers` are the names of paired servers (`--environment=<name>`): a workspace of a server is not
 * in this computer's catalog, so the CLI says `selector_not_found` for it and is asked again there.
 */
export async function openInOrcaTab(o: TabOptions, url: string, servers: string[] = []): Promise<TabResult> {
  const context = await o.orca.host.call('workspace.readContext', {}).catch((error: unknown) => {
    o.log(`tab: workspace.readContext failed: ${String(error)}`)
    return null
  })
  const workspaceId = context?.workspaceId
  if (!workspaceId) throw new TabError('Orca has no workspace in front to put the tab in')
  const selector = selectorOf(workspaceId)
  for (const at of ['', ...new Set(servers)]) {
    try {
      return await place(o, url, selector, at)
    } catch (error) {
      if (!(error instanceof TabCommandError) || error.code !== 'selector_not_found') throw error
      o.log(`tab: ${at ? 'a paired server' : 'this computer'} does not list the focused workspace`)
    }
  }
  throw new TabError('the workspace in front is on another computer than this page was opened for')
}

async function place(o: TabOptions, url: string, selector: string, at: string): Promise<TabResult> {
  const { tab } = o
  const memory = o.memory ?? remembered
  const where = at ? ' on a paired server' : ''
  const target = { worktree: selector, ...(at ? { environment: at } : {}) }
  const slot = `${at}|${selector}`
  const wanted = parts(url)
  const tabs = tabsOf(await tab(['tab', 'list'], target))
  const known = memory.get(slot)
  const mine = known ? tabs.find((t) => t.browserPageId === known.pageId) : undefined
  // Still on the board's address (a row Orca has not loaded yet still counts): else the owner went
  // elsewhere in it, and it is stale like any other tab that is not the board.
  const showsBoard = !!mine && (!wanted || parts(mine.url)?.origin === wanted.origin)
  if (known && mine && showsBoard && known.link === url) {
    try {
      await tab(['tab', 'switch'], { page: mine.browserPageId, focus: true, ...target })
      o.placed?.(mover(o, mine.browserPageId, slot, target))
      o.log(`tab: showed the tab again${where}`)
      return 'reused'
    } catch (error) {
      // Closed between the list and the switch: open a new one.
      if (!(error instanceof TabCommandError) || error.code !== 'page_not_found') throw error
    }
  }
  const stale = mine ?? (wanted ? tabs.find((t) => parts(t.url)?.origin === wanted.origin) : undefined)
  if (stale) {
    await tab(['tab', 'close'], { page: stale.browserPageId, ...target }).catch((error: unknown) => {
      if (!(error instanceof TabCommandError) || error.code !== 'page_not_found') throw error
    })
    o.log(`tab: closed an earlier board tab${where}`)
  }
  const created = pageIdOf(await tab(['tab', 'create'], { url, focus: true, ...target }))
  if (created) {
    memory.set(slot, { pageId: created, link: url })
    o.placed?.(mover(o, created, slot, target))
  } else memory.delete(slot)
  o.log(`tab: opened a new tab${where}`)
  return 'opened'
}

/** Takes a tab this plugin opened to another link, keeping it the tab that is remembered. */
function mover(o: TabOptions, page: string, slot: string, target: Record<string, string>) {
  return {
    async go(url: string) {
      await o.tab(['goto'], { url, page, ...target })
      ;(o.memory ?? remembered).set(slot, { pageId: page, link: url })
    },
  }
}
