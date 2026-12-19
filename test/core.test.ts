import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blockers, chips, columns, itemLink, progress, rangeStart } from '../src/core/board'
import { parseBoardFile, serializeBoardFile } from '../src/core/boardfile'
import { demoSnapshot } from '../src/core/demo'
import { words } from '../src/core/labels'
import type { Snapshot } from '../src/core/model'
import { trees } from '../src/core/agents'
import { itemsPage, orchestrationOf, roster, runTasks, gates, workerShow, task } from '../src/core/normalize'
import * as f from './fixtures'

const snapshot = (): Snapshot => ({
  bot: { id: f.BOT_ID, name: 'Nova', hostKey: 'local', hostLabel: 'studio', homePath: null },
  chats: [],
  tasks: [...itemsPage(f.openItems).tasks, ...itemsPage(f.closedItems).tasks],
  chatAgents: trees(f.worktrees, 'Nova').homeAgents,
  range: 'week',
  closedTruncated: false,
  fetchedAt: f.NOW,
  warnings: [],
})

describe('normalize', () => {
  it('reads an item, one worker per follow-up chain, and its links once each', () => {
    const t = task(f.openItems.items[0])
    expect(t.status).toBe('in_progress')
    expect(t.workers.map((w) => w.ref)).toEqual(['dsp_b', 'dsp_c', 'dsp_d'])
    expect(t.workers[2]).toMatchObject({ state: 'failed', reason: 'port busy' })
    expect(t.links).toEqual([
      { kind: 'url', ref: 'https://example.com/notes/2', label: null },
      { kind: 'automation', ref: 'auto-1', label: 'Hourly check', active: true },
    ])
  })
  it('accepts Orca’s own `working` status and reads questions with quick replies', () => {
    expect(task({ ...f.openItems.items[0], status: 'working' }).status).toBe('in_progress')
    const q = task(f.openItems.items[1]).question!
    expect(q.gist).toBe('Which buttons?')
    expect(q.decisions[0]!.replies).toEqual([
      { label: 'A', recommended: true },
      { label: 'B', detail: 'heavier' },
    ])
    expect(() => task({ ...f.openItems.items[0], status: 'bogus' })).toThrow(/Unknown item status/)
  })
  it('skips roster mirrors of another server’s bots', () => {
    expect(roster(f.roster)).toEqual([
      expect.objectContaining({ id: f.BOT_ID, name: 'Nova', server: null }),
      expect.objectContaining({ id: 'other', name: 'Mirror', server: { on: 'env-1', name: 'Studio' } }),
    ])
  })
  it('builds the workspace tree and the bot home’s chat agents', () => {
    const t = trees(f.worktrees, 'Nova')
    expect(t.homePath).toBe('/Users/me/.orca/bots/nova')
    expect(t.homeAgents[0]).toMatchObject({ chatId: 'chat-front', state: 'waiting' })
    const round = t.byName.get('sync-round')!
    expect(round.branch).toBe('me/sync-round')
    expect(round.children.map((c) => c.name)).toEqual(['sync-round-e2e'])
  })
  it('joins orchestration: parent task, dependencies and pending gates', () => {
    const o = orchestrationOf(workerShow(f.workerShow), runTasks(f.taskList), gates(f.gateList))
    expect(o.parent).toEqual({ id: 'task_0', title: 'Root' })
    expect(o.deps).toEqual([{ id: 'task_1', title: 'Migrate DB', status: 'dispatched' }])
    expect(o.gates).toEqual([{ id: 'gate_1', question: 'Ship to prod?' }])
    expect(o.waitingOnHuman).toBe(false)
  })
})

describe('board', () => {
  it('orders columns as Orca names statuses and keeps closed tasks by range', () => {
    const s = snapshot()
    const cols = columns(s, 'all', 'today', f.NOW)
    expect(cols.map((c) => c.status)).toEqual(['needs_you', 'in_progress', 'waiting', 'planned', 'closed'])
    expect(cols[4]!.tasks.map((t) => t.number)).toEqual([80])
    expect(cols[4]!.hidden).toBe(2)
    expect(columns(s, 'all', 'week', f.NOW)[4]!.tasks.map((t) => t.number)).toEqual([80, 70])
    expect(columns(s, 'all', 'all', f.NOW)[4]!.tasks.map((t) => t.number)).toEqual([80, 70, 60])
    expect(rangeStart('all', f.NOW)).toBeNull()
  })
  it('filters by chat and groups automation chats under one chip', () => {
    const s = snapshot()
    const list = chips(s)
    expect(list.map((c) => c.title)).toEqual(['All', 'Home', 'Web app', 'Backend', 'Automations'])
    expect(list.find((c) => c.id === 'chat-front')).toMatchObject({ open: 1, needsYou: 1 })
    const front = columns(s, 'chat-front', 'all', f.NOW)
    expect(front.flatMap((c) => c.tasks.map((t) => t.number))).toEqual([85])
    expect(columns(s, 'automations', 'all', f.NOW)[3]!.tasks.map((t) => t.number)).toEqual([87])
  })
  it('counts sub-issues like Linear and names what blocks a task', () => {
    const s = snapshot()
    const t84 = s.tasks.find((t) => t.number === 84)!
    expect(progress(t84)).toEqual({ total: 3, done: 1, failed: 1, live: 1 })
    // dsp_d failed after dsp_c, but dsp_b started later: the bot already reacted, so it does not block.
    expect(blockers(t84, [], f.NOW).map((b) => b.kind)).toEqual([])
    const unanswered = { ...t84, workers: t84.workers.filter((w) => w.ref !== 'dsp_b') }
    expect(blockers(unanswered, [], f.NOW)).toEqual([
      { kind: 'worker', text: 'Worker dsp_d — port busy', worker: 'dsp_d' },
    ])
    const needs = s.tasks.find((t) => t.number === 85)!
    expect(blockers(needs, s.chatAgents, f.NOW).map((b) => b.kind)).toEqual(['question', 'chat'])
    expect(blockers(s.tasks.find((t) => t.number === 86)!, [], f.NOW)).toEqual([
      { kind: 'wait', text: 'Hosting access' },
    ])
    expect(blockers(s.tasks.find((t) => t.number === 87)!, [], f.NOW).map((b) => b.kind)).toEqual(['snooze'])
    expect(blockers(s.tasks.find((t) => t.number === 80)!, [], f.NOW)).toEqual([])
  })
  it('names blocked agents, dependencies and gates of live workers', () => {
    const demo = demoSnapshot(f.NOW)
    const kinds = blockers(demo.tasks.find((t) => t.number === 104)!, demo.chatAgents, f.NOW).map(
      (b) => `${b.kind}:${b.text}`,
    )
    // The failed review was followed by round 2, so the bot already reacted to it.
    expect(kinds).toEqual([
      'agent:sync-merge-round-2 › sync-merge-e2e',
      'gate:Turn on offline merge for everyone after review?',
      'dependency:Migrate the notes table',
    ])
  })
  it('links straight to Orca’s item view', () => {
    expect(itemLink(f.BOT_ID, 85)).toBe(`orca://bot/${f.BOT_ID}?botItem=85`)
  })
  it('uses Orca’s own status names in English and Russian', () => {
    expect(
      ['needs_you', 'in_progress', 'waiting', 'planned', 'done', 'canceled', 'closed'].map(
        (k) => words('en')[k as 'done'],
      ),
    ).toEqual(['Needs you', 'In progress', 'Waiting', 'Planned', 'Done', 'Canceled', 'Closed'])
    expect(words('ru-RU').needs_you).toBe('Ждёт вас')
    expect(words('ru').in_progress).toBe('В работе')
  })
})

describe('board file', () => {
  it('round-trips and refuses other files', () => {
    const text = serializeBoardFile({ bot: 'Nova', botId: f.BOT_ID, host: 'studio' })
    expect(parseBoardFile(text)).toEqual({ bot: 'Nova', botId: f.BOT_ID, host: 'studio' })
    expect(
      parseBoardFile(serializeBoardFile({ bot: 'Fast Developer', botId: 'demo-fast-developer', demo: true })),
    ).toMatchObject({ demo: true })
    expect(parseBoardFile(readFileSync(new URL('../examples/Demo.botboard', import.meta.url), 'utf8'))).toEqual({
      bot: 'Fast Developer',
      botId: 'demo-fast-developer',
      demo: true,
    })
    expect(parseBoardFile('{}')).toEqual({ error: 'This file is not a Kanban for Bot file.' })
    expect(parseBoardFile('nope')).toHaveProperty('error')
  })
})
