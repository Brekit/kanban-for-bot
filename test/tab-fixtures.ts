// Shared by the tab tests: a fake of Orca's tab commands and of the host API.
import type { OrcaWorkerApi } from 'orca/worker'
import { argsOf, TabCommandError, type TabRunner } from '../src/worker/tab'

export const HOME = 'id:repo-1::/Users/someone/code/site'
export const FOLDER = 'folder:00000000-0000-4000-8000-000000000001'
export const BOARD = 'http://100.64.0.7:47615'
export const LINK = `${BOARD}/#k=SECRET&bot=bot-1`

export interface Tab {
  browserPageId: string
  url: string
  loaded?: boolean
}

/** A fake `orca` that knows tabs per workspace selector and per `--environment`. */
export function fakeRun(world: { tabs: Record<string, Tab[]>; local: string[]; servers?: string[] }) {
  const calls: string[][] = []
  const run: TabRunner = async (verb, flags) => {
    const args = argsOf(verb, flags).slice(0, -1)
    calls.push(args)
    const flag = (name: string) => flags[name] as string | undefined
    const env = flag('environment') ?? ''
    const worktree = flag('worktree') ?? ''
    // A workspace of a paired server is not in this computer's catalog.
    const known = env ? (world.servers ?? []).includes(env) : world.local.includes(worktree)
    if (!known) throw new TabCommandError('selector_not_found')
    const key = `${env}|${worktree}`
    const tabs = (world.tabs[key] ??= [])
    const cmd = verb.join(' ')
    if (cmd === 'tab list') return { tabs }
    if (cmd === 'tab create') {
      const tab = { browserPageId: `page-${tabs.length + 1}`, url: flag('url')! }
      tabs.push(tab)
      return { browserPageId: tab.browserPageId }
    }
    const tab = tabs.find((t) => t.browserPageId === flag('page'))
    if (cmd === 'goto' && tab) return void (tab.url = flag('url')!)
    if (cmd === 'tab close') return void tabs.splice(tabs.indexOf(tab!), 1)
    if (cmd === 'tab switch' && !tab) throw new TabCommandError('page_not_found')
    if (cmd === 'reload' || cmd === 'tab switch') return {}
    throw Error('unexpected: ' + cmd)
  }
  return { run, calls, tabs: world.tabs, summary: () => calls.map((a) => (a[0] === 'tab' ? `tab ${a[1]}` : a[0]!)) }
}

export function fakeOrca(
  workspaceId: string | undefined = HOME.slice(3),
  extra: (name: string) => unknown = () => null,
) {
  const host: [string, unknown][] = []
  const api = {
    log: () => undefined,
    host: {
      call: async (name: string, params: unknown) => {
        host.push([name, params])
        if (name === 'workspace.readContext')
          return workspaceId ? { workspaceId, branch: '', displayName: 'site', terminals: [] } : null
        return extra(name)
      },
    },
  }
  return { api: api as unknown as OrcaWorkerApi, host }
}
