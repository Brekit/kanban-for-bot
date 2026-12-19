// Synthetic board for demo mode, tests and screenshots. The bot is called Nova, the same bot the Agents demo shows; every
// task, chat and worker is made up: it builds a made-up notes app called Pebble. It covers every status, a question with quick
// replies, a wait, a snooze, failed and blocked workers, dependencies, a decision gate and an
// item made by another bot.
import type { Snapshot, Task, Worker, WorkspaceNode } from './model'

const H = 60 * 60 * 1000
const chats = {
  home: { id: 'demo-home', kind: 'home' as const, title: 'Home' },
  web: { id: 'demo-web', kind: 'chat' as const, title: 'Web app' },
  mobile: { id: 'demo-mobile', kind: 'chat' as const, title: 'Mobile' },
  release: { id: 'demo-release', kind: 'chat' as const, title: 'Release & infra' },
  auto: { id: 'demo-auto', kind: 'automation' as const, title: 'Nightly crash digest' },
}

function worker(ref: string, title: string, state: Worker['state'], at: number, extra: Partial<Worker> = {}): Worker {
  return {
    ref,
    title,
    state,
    agent: 'codex',
    neverStarted: false,
    startedAt: at,
    settledAt: state === 'working' ? null : at + H / 2,
    report:
      state === 'completed'
        ? { subject: 'Done: ' + title.toLowerCase(), body: 'Checked and tested; notes attached.' }
        : null,
    reason: null,
    pr: null,
    progress: null,
    workspace: null,
    orchestration: null,
    ...extra,
  }
}
const ws = (name: string, agents: WorkspaceNode['agents'] = [], children: WorkspaceNode[] = []): WorkspaceNode => ({
  id: 'ws-' + name,
  name,
  branch: 'nova/' + name,
  agents,
  children,
})

function task(
  number: number,
  title: string,
  status: Task['status'],
  chat: Task['chat'],
  at: number,
  extra: Partial<Task> = {},
): Task {
  return {
    number,
    uid: 'demo-' + number,
    version: 1,
    lastEventId: 'demo-e' + number,
    title,
    description: null,
    doneMeans: null,
    status,
    chat,
    madeBy: null,
    question: null,
    wait: null,
    closeNote: null,
    snoozedUntil: null,
    lastActivityAt: at,
    createdAt: at - 5 * H,
    closedAt: status === 'done' || status === 'canceled' ? at : null,
    workers: [],
    links: [],
    ...extra,
  }
}

export const DEMO_BOT = { id: 'demo-nova', name: 'Nova' }

export function demoSnapshot(now = Date.now()): Snapshot {
  const tasks: Task[] = [
    task(101, 'Pick the onboarding layout for Pebble', 'needs_you', chats.web, now - 3 * H, {
      description: 'Both onboarding layouts are on the preview site. They differ in how the first note gets created.',
      question: {
        eventId: 'demo-e101',
        text: 'Which onboarding layout should we keep, and should it ship this week?',
        gist: 'Which onboarding layout should we keep?',
        decisions: [
          {
            question: 'Which onboarding layout should we keep?',
            replies: [
              { label: 'Checklist', recommended: true },
              { label: 'Guided tour', detail: 'two more screens before the first note' },
            ],
          },
          { question: 'Ship it this week?', replies: [{ label: 'Yes, Thursday' }, { label: 'Next week' }] },
        ],
      },
      workers: [
        worker('demo-w-101a', 'Build the checklist layout', 'completed', now - 7 * H),
        worker('demo-w-101b', 'Build the guided tour layout', 'completed', now - 6 * H),
      ],
    }),
    task(102, 'Confirm the beta tester list for 2.4', 'needs_you', chats.home, now - 26 * H, {
      question: {
        eventId: 'demo-e102',
        text: 'The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?',
        decisions: [],
      },
    }),
    task(103, 'Publish Pebble 2.4 to the beta channel', 'waiting', chats.release, now - 5 * H, {
      wait: { text: 'Store review of build 2.4 (412)', at: now - 5 * H },
      links: [
        { kind: 'automation', ref: 'demo-automation-1', label: 'Check the review status every hour', active: true },
      ],
    }),
    task(104, 'Sync engine: merge offline edits', 'in_progress', chats.home, now - H / 3, {
      doneMeans:
        'Two devices edit the same note offline, reconnect, and both edits survive. End-to-end tests are green.',
      workers: [
        worker('demo-w-104a', 'Agree on the merge rules', 'completed', now - 30 * H),
        worker('demo-w-104b', 'Server: store edit history', 'completed', now - 20 * H),
        worker('demo-w-104c', 'Client: queue edits while offline', 'completed', now - 12 * H),
        worker('demo-w-104d', 'Independent review of the merge', 'failed', now - 4 * H, {
          reason: 'test server did not start: port 8443 already in use',
        }),
        worker('demo-w-104e', 'Round 2: fixes from the review', 'working', now - 2 * H, {
          progress: 'Fixed 3 of 5 review notes; running the end-to-end suite.',
          workspace: ws(
            'sync-merge-round-2',
            [{ state: 'working', title: 'Round 2', chatId: null, since: now - 2 * H }],
            [ws('sync-merge-e2e', [{ state: 'blocked', title: 'E2E on Safari', chatId: null, since: now - H / 2 }])],
          ),
          orchestration: {
            taskId: 'demo-task-5',
            runId: 'demo-run',
            liveness: 'live',
            activity: 'waiting on its background task',
            waitingOnHuman: false,
            parent: { id: 'demo-task-root', title: 'Offline sync' },
            deps: [
              { id: 'demo-task-3', title: 'Client: queue edits while offline', status: 'completed' },
              { id: 'demo-task-6', title: 'Migrate the notes table', status: 'dispatched' },
            ],
            gates: [{ id: 'demo-gate', question: 'Turn on offline merge for everyone after review?' }],
          },
        }),
      ],
    }),
    task(105, 'Android home screen widget', 'in_progress', chats.mobile, now - H, {
      workers: [
        worker('demo-w-105a', 'Widget layout and quick note button', 'completed', now - 5 * H),
        worker('demo-w-105b', 'Run the device tests', 'failed', now - 2 * H, {
          reason: 'emulator image download timed out',
        }),
      ],
    }),
    task(106, 'Rotate the staging certificates', 'planned', chats.release, now - 30 * H, {
      snoozedUntil: now + 20 * H,
    }),
    task(107, "Triage last night's crash reports", 'planned', chats.auto, now - 8 * H, {
      links: [{ kind: 'url', ref: 'https://example.com/pebble/crashes/latest', label: null }],
    }),
    task(108, 'Dark mode for shared notes', 'planned', chats.web, now - 40 * H),
    task(90, 'Faster search in long notebooks', 'done', chats.web, now - 2 * H, {
      closeNote: 'Search is under 100 ms for notebooks with 10,000 notes.',
      workers: [
        worker('demo-w-90a', 'Index note titles and tags', 'completed', now - 9 * H),
        worker('demo-w-90b', 'Search results page', 'completed', now - 8 * H),
        worker('demo-w-90c', 'Review and benchmarks', 'completed', now - 5 * H),
      ],
    }),
    task(89, 'Update the privacy page for 2.4', 'done', chats.release, now - 4 * H, {
      madeBy: { botId: 'demo-scout', name: 'Scout', chatId: 'demo-scout-home' },
      closeNote: 'Published with the new data retention section.',
    }),
    task(91, 'Old note export format', 'canceled', chats.mobile, now - 3 * 24 * H, {
      closeNote: 'Replaced by Markdown export.',
    }),
    task(80, 'Tag colors', 'done', chats.web, now - 10 * 24 * H),
  ]
  return {
    bot: { ...DEMO_BOT, hostKey: 'local', hostLabel: 'Demo', homePath: null },
    chats: Object.values(chats),
    tasks,
    chatAgents: [{ state: 'waiting', title: 'Mobile', chatId: chats.mobile.id, since: now - H }],
    range: 'week',
    closedTruncated: false,
    fetchedAt: now,
    warnings: [],
    demo: true,
  }
}
