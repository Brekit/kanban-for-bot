// Synthetic CLI answers in the shapes `orca … --json` returns (checked against a live Orca
// 1.4.288), with made-up content.
export const BOT_ID = '11111111-2222-4333-8444-555555555555'
const H = 3600_000
export const NOW = Date.parse('2026-12-04T12:00:00')

export const dispatch = (ref: string, state: string, startedAt: number, extra: Record<string, unknown> = {}) => ({
  kind: 'dispatch',
  ref,
  latest: null,
  title: 'Worker ' + ref,
  state,
  host: null,
  startedAt,
  settledAt: state === 'working' ? null : startedAt + H / 2,
  report: state === 'completed' ? { subject: 'Done ' + ref, body: 'Body ' + ref } : null,
  reason: null,
  pr: null,
  ...extra,
})

export function item(number: number, status: string, extra: Record<string, unknown> = {}) {
  return {
    uid: 'uid-' + number,
    number,
    owner: { botId: BOT_ID, name: 'Nova' },
    title: 'Task ' + number,
    description: null,
    doneMeans: null,
    status,
    chat: { id: 'chat-home', kind: 'home', title: 'Home' },
    madeBy: null,
    question: null,
    closeNote: null,
    wait: null,
    links: [],
    version: 1,
    lastEventId: 'e1',
    othersLastEventId: 'e1',
    snoozedUntil: null,
    lastActivityAt: NOW - H,
    createdAt: NOW - 10 * H,
    updatedAt: NOW - H,
    closedAt: status === 'done' || status === 'canceled' ? NOW - H : null,
    ...extra,
  }
}

export const openItems = {
  botId: BOT_ID,
  botName: 'Nova',
  items: [
    item(84, 'in_progress', {
      links: [
        // A follow-up chain: dsp_a was continued by dsp_b, so both read as one worker.
        dispatch('dsp_a', 'working', NOW - 2 * H, { latest: 'dsp_b' }),
        dispatch('dsp_c', 'completed', NOW - 5 * H),
        dispatch('dsp_b', 'working', NOW - 2 * H),
        dispatch('dsp_d', 'failed', NOW - 4 * H, { reason: 'port busy' }),
        { kind: 'url', ref: 'https://example.com/notes/2' },
        { kind: 'url', ref: 'https://example.com/notes/2' },
        { kind: 'automation', ref: 'auto-1', name: 'Hourly check', active: true },
      ],
    }),
    item(85, 'needs_you', {
      chat: { id: 'chat-front', kind: 'chat', title: 'Web app' },
      question: {
        eventId: 'e9',
        text: 'Which buttons?\nA or B',
        gist: 'Which buttons?',
        decisions: [
          {
            question: 'Which buttons?',
            replies: [
              { label: 'A', recommended: true },
              { label: 'B', detail: 'heavier' },
            ],
          },
        ],
      },
    }),
    item(86, 'waiting', {
      chat: { id: 'chat-back', kind: 'chat', title: 'Backend' },
      wait: { text: 'Hosting access', at: NOW - 3 * H },
    }),
    item(87, 'planned', {
      chat: { id: 'chat-auto', kind: 'automation', title: 'Nightly digest' },
      snoozedUntil: NOW + 5 * H,
    }),
  ],
  counts: { in_progress: 1, needs_you: 1, waiting: 1, planned: 1 },
}

export const closedItems = {
  botId: BOT_ID,
  botName: 'Nova',
  items: [
    item(80, 'done', { closedAt: NOW - 2 * H, updatedAt: NOW - 2 * H, lastActivityAt: NOW - 2 * H }),
    item(70, 'canceled', { closedAt: NOW - 3 * 24 * H, updatedAt: NOW - 3 * 24 * H, lastActivityAt: NOW - 3 * 24 * H }),
    item(60, 'done', { closedAt: NOW - 20 * 24 * H, updatedAt: NOW - 20 * 24 * H, lastActivityAt: NOW - 20 * 24 * H }),
  ],
  counts: {},
}

export const roster = {
  bots: [
    { id: BOT_ID, name: 'Nova', agent: 'claude', paused: false, linked: [], chats: { count: 3, home: true } },
    { id: 'other', name: 'Mirror', server: { name: 'Studio', on: 'env-1' } },
  ],
  unreachable: [],
}

export const chats = {
  bot: 'Nova',
  chats: [
    { id: 'chat-home', title: 'Home', home: true, closed: false },
    { id: 'chat-front', title: 'Web app', home: false, closed: false },
    { id: 'chat-back', title: 'Backend', home: false, closed: false },
  ],
}

export const work = {
  botName: 'Nova',
  items: [
    {
      id: 'w1',
      title: 'Worker dsp_b',
      agent: 'codex',
      state: 'working',
      dispatchId: 'dsp_b',
      workspace: 'sync-round',
      progressNote: 'Half way',
    },
  ],
  workspaces: [],
}

export const worktrees = {
  worktrees: [
    {
      worktreeId: 'folder:home',
      bot: 'Nova',
      botHome: true,
      path: '/Users/me/.orca/bots/nova',
      displayName: 'Nova',
      hostId: 'local',
      agents: [{ orcaSessionId: 'chat-front', state: 'waiting', conversationName: 'Nova', stateStartedAt: NOW - H }],
      childWorktreeIds: [],
    },
    {
      worktreeId: 'repo::/w/sync-round',
      bot: 'Nova',
      path: '/w/sync-round',
      displayName: 'sync-round',
      branch: 'refs/heads/me/sync-round',
      agents: [{ state: 'working', conversationName: 'Round' }],
      childWorktreeIds: ['repo::/w/sync-round-e2e'],
    },
    {
      worktreeId: 'repo::/w/sync-round-e2e',
      bot: 'Nova',
      path: '/w/sync-round-e2e',
      displayName: 'sync-round-e2e',
      agents: [{ state: 'blocked', conversationName: 'E2E' }],
      childWorktreeIds: [],
    },
  ],
}

export const workerShow = {
  dispatchId: 'dsp_b',
  taskId: 'task_2',
  runId: 'run_1',
  liveness: 'live',
  activity: 'waiting on background task',
  progress: 'Live progress',
  workspace: 'repo::/w/sync-round',
  waitingOnHuman: 'unknown',
}
export const taskList = {
  tasks: [
    { id: 'task_1', status: 'dispatched', task_title: 'Migrate DB', parent_id: null, deps: '[]' },
    { id: 'task_2', status: 'dispatched', task_title: 'Round 3', parent_id: 'task_0', deps: '["task_1"]' },
    { id: 'task_0', status: 'pending', task_title: 'Root', parent_id: null, deps: '[]' },
  ],
}
export const gateList = {
  gates: [{ id: 'gate_1', task_id: 'task_2', question: 'Ship to prod?', status: 'pending' }],
  runId: 'run_1',
}
