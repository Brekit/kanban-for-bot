// Invented data for the Agents page (`demo=1`): four bots, every state, every kind of question.
import { DEMO_BOT, demoSnapshot } from './demo'
import type { Snapshot, Task } from './model'
import { needQuestion } from './overview'
import type { Need, OverviewAgent, OverviewBot, OverviewContent } from './overview'

const MIN = 60_000
const HOUR = 60 * MIN

/** The demo's clock moves in steps of ten minutes, so that its content, and with it its rev, stays
 *  the same between polls and "unchanged" can answer. */
export const demoClock = (now: number) => now - (now % (10 * MIN))

export function demoOverview(now = demoClock(Date.now())): OverviewContent {
  const ago = (ms: number) => now - ms
  const board = demoSnapshot(now)
  const byNumber = (n: number) => board.tasks.find((t) => t.number === n) as Task
  const bot = (b: Partial<OverviewBot> & Pick<OverviewBot, 'id' | 'name' | 'agent'>): OverviewBot => ({
    hostKey: 'local',
    paused: false,
    ok: true,
    counts: { needs_you: 0, in_progress: 0, waiting: 0, planned: 0 },
    needs: [],
    agents: [],
    more: 0,
    earlier: 0,
    earlierFailed: 0,
    ...b,
  })
  const need = (n: Partial<Need> & Pick<Need, 'number' | 'title' | 'since'>): Need => ({
    uid: 'demo-' + n.number,
    version: 3,
    lastEventId: 'demo-e' + n.number,
    question: null,
    ...n,
  })
  const row = (r: Partial<OverviewAgent> & Pick<OverviewAgent, 'key' | 'kind' | 'title' | 'state'>): OverviewAgent => ({
    since: null,
    updatedAt: null,
    ...r,
  })
  const bots: OverviewBot[] = [
    bot({
      id: DEMO_BOT.id,
      name: DEMO_BOT.name,
      agent: 'claude',
      specialty: 'Ships the Pebble apps',
      counts: { needs_you: 2, in_progress: 2, waiting: 1, planned: 3 },
      // The same items, with the same numbers, as the demo board of this bot (`demoSnapshot`).
      needs: board.tasks
        .filter((t) => t.status === 'needs_you')
        .map((t) =>
          need({
            number: t.number,
            title: t.title,
            since: now - (board.fetchedAt - t.lastActivityAt),
            chat: { title: t.chat?.title ?? 'Home', kind: t.chat?.kind ?? 'home' },
            question: t.question ? needQuestion(t.question) : null,
          }),
        ),
      agents: [
        row({
          key: 'chat:nova-home',
          kind: 'home',
          title: 'Home',
          agent: 'claude',
          state: 'needs_you',
          since: ago(25 * MIN),
          updatedAt: ago(25 * MIN),
          item: { number: 102, title: byNumber(102).title },
          asked: 'The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?',
        }),
        row({
          key: 'worker:nova-w1',
          kind: 'worker',
          parent: 'chat:nova-home',
          title: 'Round 2: fixes from the review',
          agent: 'codex',
          state: 'working',
          since: ago(2 * HOUR),
          updatedAt: ago(6 * MIN),
          item: { number: 104, title: byNumber(104).title },
          tool: { name: 'Edit', input: 'src/sync/merge.ts' },
        }),
      ],
      earlier: 2,
    }),
    bot({
      id: 'demo-tern',
      name: 'Tern',
      agent: 'codex',
      counts: { needs_you: 1, in_progress: 1, waiting: 0, planned: 2 },
      needs: [
        need({
          number: 19,
          title: 'Pick the wording for the share dialog',
          since: ago(HOUR),
          chat: { title: 'Web app', kind: 'chat' },
          question: {
            eventId: 'demo-q19',
            text: 'What should the share dialog say when a note is shared with someone outside the team? Write the sentence you want and I will use it as it is.',
            decisions: [],
          },
        }),
      ],
      agents: [
        row({
          key: 'chat:tern-web',
          kind: 'chat',
          title: 'Web app',
          agent: 'codex',
          state: 'needs_you',
          since: ago(HOUR),
          updatedAt: ago(HOUR),
          item: { number: 19, title: 'Pick the wording for the share dialog' },
          tool: { name: 'Bash', input: 'pnpm vitest run ui/theme --reporter=dot' },
          children: 2,
          prompt: true,
        }),
        row({
          key: 'worker:tern-w1',
          kind: 'worker',
          parent: 'chat:tern-web',
          title: 'Contrast audit of the note editor',
          agent: 'codex',
          state: 'failed',
          since: ago(50 * MIN),
          updatedAt: ago(22 * MIN),
          item: { number: 17, title: 'Audit contrast' },
          reason: 'Browser download timed out',
        }),
      ],
      earlier: 4,
      earlierFailed: 2,
      cut: true,
    }),
    bot({
      id: 'demo-marlow',
      name: 'Marlow',
      agent: 'claude',
      counts: { needs_you: 1, in_progress: 0, waiting: 1, planned: 0 },
      live: { ok: false, lastOkAt: ago(8 * MIN) },
      needs: [
        need({
          number: 9,
          title: 'Choose how long backups are kept',
          since: ago(40 * MIN),
          chat: { title: 'Backups', kind: 'chat' },
          question: {
            eventId: 'demo-q9',
            gist: 'How long should backups be kept?',
            text: 'Daily backups use 40 GB a month. How long should they be kept?',
            decisions: [
              {
                question: 'How long should backups be kept?',
                multi: true,
                replies: [{ label: '30 days' }, { label: 'One snapshot a month for a year' }, { label: 'Forever' }],
              },
            ],
            images: 2,
          },
        }),
      ],
      agents: [
        row({
          key: 'chat:marlow-backups',
          kind: 'chat',
          title: 'Backups',
          agent: 'claude',
          state: 'needs_you',
          since: ago(40 * MIN),
          updatedAt: ago(40 * MIN),
          item: { number: 9, title: 'Choose how long backups are kept' },
          asked: 'How long should daily backups be kept?',
        }),
        row({
          key: 'chat:marlow-home',
          kind: 'home',
          title: 'Home',
          agent: 'claude',
          state: 'waiting',
          since: ago(2 * HOUR),
          updatedAt: ago(2 * HOUR),
          item: { number: 8, title: 'Move the DNS records' },
          waitsOn: 'The DNS change to reach every name server',
        }),
      ],
    }),
    bot({
      id: 'demo-quill',
      name: 'Quill',
      agent: 'codex',
      counts: { needs_you: 0, in_progress: 1, waiting: 0, planned: 0 },
      agents: [
        row({
          key: 'chat:quill-home',
          kind: 'home',
          title: 'Home',
          agent: 'codex',
          state: 'needs_orca',
          since: ago(2 * MIN),
          updatedAt: ago(2 * MIN),
          item: { number: 3, title: 'Publish the 1.8 release branch' },
          tool: { name: 'Bash', input: 'git push origin release/1.8' },
        }),
        row({
          key: 'worker:quill-w1',
          kind: 'worker',
          parent: 'chat:quill-home',
          title: 'widget-snapshot-tests',
          agent: 'codex',
          state: 'watching',
          since: ago(HOUR),
          updatedAt: ago(40 * MIN),
          said: 'CI run 2291 is still going. I will report when it ends.',
        }),
        row({
          key: 'chat:quill-weekly',
          kind: 'chat',
          title: 'Weekly report',
          state: 'idle',
          since: ago(3 * HOUR),
          updatedAt: ago(3 * HOUR),
          said: 'The Android widget is merged. Nothing else is open on my side.',
        }),
      ],
    }),
  ]
  return { bots, others: 3 }
}

/** The demo board of a demo bot: Nova's is the full one; another bot gets a board made of what its
 *  Agents rows show, so every item number on the overview exists here and "Agent now" finds it. */
export function demoBoard(id: string, name: string, now = Date.now()): Snapshot {
  const full = demoSnapshot(now)
  if (id === DEMO_BOT.id) return full
  const mine = demoOverview(demoClock(now)).bots.find((b) => b.id === id)
  if (!mine) return { ...full, bot: { ...full.bot, id, name } }
  const home = { id: 'demo-home', kind: 'home' as const, title: 'Home' }
  const tasks = new Map<number, Task>()
  const make = (number: number, title: string, status: Task['status'], at: number, chat = home): Task => ({
    ...(full.tasks.find((t) => t.status === 'planned') as Task),
    number,
    uid: 'demo-' + number,
    title,
    status,
    chat,
    question: null,
    wait: null,
    workers: [],
    links: [],
    lastActivityAt: at,
    createdAt: at - 5 * 3_600_000,
    closedAt: null,
  })
  for (const a of mine.agents) {
    if (!a.item || tasks.has(a.item.number)) continue
    const status = a.state === 'waiting' ? 'waiting' : a.state === 'needs_you' ? 'needs_you' : 'in_progress'
    const t = make(a.item.number, a.item.title, status, a.updatedAt ?? now)
    if (status === 'waiting') t.wait = { text: a.waitsOn ?? 'Something outside', at: a.since ?? now }
    tasks.set(t.number, t)
  }
  for (const n of mine.needs) {
    const t = tasks.get(n.number) ?? make(n.number, n.title, 'needs_you', n.since)
    t.status = 'needs_you'
    t.question = n.question
    tasks.set(t.number, t)
  }
  return {
    ...full,
    bot: { ...full.bot, id: mine.id, name: mine.name },
    chats: [home],
    tasks: [...tasks.values()],
    chatAgents: [],
  }
}
