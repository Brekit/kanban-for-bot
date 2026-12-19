// Built by scripts/build-editor.mjs from src/. Do not edit; run pnpm build.
"use strict";

// src/server/main.ts
var import_node_path4 = require("node:path");

// src/core/parse.ts
function obj(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected an object");
  return value;
}
var rows = (value) => Array.isArray(value) ? value.filter((v) => !!v && typeof v === "object" && !Array.isArray(v)) : [];
var opt = (v) => typeof v === "string" && v.trim() ? v : null;
var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
var time = (v) => num(v) ?? (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);
var nested = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
function str(row, key) {
  const v = row[key];
  if (typeof v !== "string") throw Error("Missing string: " + key);
  return v;
}

// src/core/web.ts
var LIVE_SECONDS = { default: 5, min: 2, max: 60 };
var liveSeconds = (value) => Math.min(LIVE_SECONDS.max, Math.max(LIVE_SECONDS.min, Math.round(Number(value)) || LIVE_SECONDS.default));
var PORT_TRIES = 20;
var REPLY_OPEN = "KFB[";
var REPLY_CLOSE = "]BFK";

// src/server/ensure.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto4 = require("node:crypto");
var import_node_fs3 = require("node:fs");
var import_node_http2 = require("node:http");

// src/worker/cli.ts
var import_node_child_process = require("node:child_process");
var import_node_path2 = require("node:path");
var import_node_util = require("node:util");

// src/worker/find-orca.ts
var import_node_fs = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_os = require("node:os");
var import_node_path = require("node:path");
function searchDirs(env) {
  const home = env.HOME || (0, import_node_os.homedir)();
  const config = env.XDG_CONFIG_HOME || (0, import_node_path.join)(home, ".config");
  const dirs = [
    ...(env.PATH ?? "").split(import_node_path.delimiter),
    env.ORCA_CLI_BIN_DIR ?? "",
    "/Applications/Orca.app/Contents/Resources/bin",
    (0, import_node_path.join)(home, "Applications/Orca.app/Contents/Resources/bin"),
    env.ORCA_USER_DATA_PATH ? (0, import_node_path.join)(env.ORCA_USER_DATA_PATH, "cli/bin") : "",
    (0, import_node_path.join)(config, "orca/cli/bin"),
    (0, import_node_path.join)(config, "orca/linux-orca-cli-shim"),
    "/opt/homebrew/bin",
    "/usr/local/bin"
  ];
  return [...new Set(dirs.filter((dir) => (0, import_node_path.isAbsolute)(dir)))];
}
async function isExecutable(path) {
  try {
    if (!(await (0, import_promises.stat)(path)).isFile()) return false;
    await (0, import_promises.access)(path, import_node_fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
var isPath = (wanted) => (0, import_node_path.isAbsolute)(wanted) || wanted.includes("/");
function orcaNames(wanted) {
  return [...new Set(wanted ? [(0, import_node_path.basename)(wanted), "orca"] : ["orca", "orca-ide"])];
}
async function orcaCandidates(wanted, dirs, last = "") {
  const paths2 = [
    ...(0, import_node_path.isAbsolute)(wanted) ? [wanted] : [],
    ...orcaNames(wanted).flatMap((name) => dirs.map((dir) => (0, import_node_path.join)(dir, name))),
    ...(0, import_node_path.isAbsolute)(last) ? [last] : []
  ];
  const found = [];
  for (const path of new Set(paths2)) if (await isExecutable(path)) found.push(path);
  return found;
}

// src/worker/cli.ts
var execute = (0, import_node_util.promisify)(import_node_child_process.execFile);
var timeoutMs = 45e3;
var sessionKeys = ["ORCA_AGENT_SESSION_ID", "ORCA_AGENT_SESSION_SPAWN_TOKEN", "ORCA_BOT_TOOLS_TOKEN"];
var CliError = class extends Error {
  constructor(message, command, code = null) {
    super(message);
    this.command = command;
    this.code = code;
  }
};
var resolved = null;
async function orcaPath(configured) {
  if (resolved && resolved.configured === configured && await isExecutable(resolved.path)) return resolved.path;
  const dirs = searchDirs(process.env);
  const candidates = isPath(configured) ? [configured] : dirs.map((dir) => (0, import_node_path2.join)(dir, configured || "orca"));
  for (const path of candidates) {
    if (!await isExecutable(path)) continue;
    resolved = { configured, path };
    return path;
  }
  throw new CliError(
    `Cannot find the orca command line tool (looked in ${isPath(configured) ? configured : dirs.join(", ")}). Set its full path in the plugin settings (Orca executable path), for example /Applications/Orca.app/Contents/Resources/bin/orca`,
    "orca"
  );
}
var UNAVAILABLE = "orca_unavailable";
async function workingOrca(wanted, env, last = "", budgetMs = 2e4) {
  const dirs = searchDirs(env);
  const until = Date.now() + budgetMs;
  const failed = [];
  for (const path of await orcaCandidates(wanted, dirs, last)) {
    const left = until - Date.now();
    if (left <= 0) break;
    try {
      await invoke(path, ["bot", "list"], { env, timeout: Math.min(1e4, left) });
      return path;
    } catch (error) {
      failed.push(`${path}: ${(error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, "")}`);
    }
  }
  const detail = failed.length ? failed.join("; ") : `looked for ${orcaNames(wanted).join(" and ")} in ${dirs.join(", ")}`;
  throw new CliError(
    `The orca command line tool does not work on the bot\u2019s computer. In Orca there, open a terminal, check that "orca bot list" runs, then press the Kanban button again (${detail})`,
    "orca",
    UNAVAILABLE
  );
}
function serverOrca(env = process.env) {
  let known = null;
  return async (configured) => {
    if (known && known.configured === configured && await isExecutable(known.path)) return known.path;
    const path = await workingOrca(configured, env);
    known = { configured, path };
    return path;
  };
}
var label = (args) => ["orca", ...args.filter((a) => !a.startsWith("-")).slice(0, 3)].join(" ");
function runner(configured, log = () => void 0, resolve = orcaPath) {
  let reported = "";
  return async (args) => {
    const command = label(args);
    if (sessionKeys.some((key) => key in process.env))
      throw new CliError("The board runs inside a bot session. Open it from the Orca app as yourself.", command);
    let path;
    try {
      path = await resolve(configured());
    } catch (error) {
      log(`cli: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    if (path !== reported) {
      reported = path;
      log(`cli: using ${path}`);
    }
    try {
      return await invoke(path, args, { timeout: timeoutMs });
    } catch (error) {
      log(`cli: ${command} failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  };
}
async function invoke(path, args, options) {
  const command = label(args);
  let stdout;
  try {
    ;
    ({ stdout } = await execute(path, [...args, "--json"], { ...options, maxBuffer: 64 * 1024 * 1024 }));
  } catch (error) {
    const out = error && typeof error === "object" && "stdout" in error ? String(error.stdout) : "";
    const envelope = parse(out);
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    const killed = !!error && typeof error === "object" && "killed" in error && error.killed === true;
    const message = envelopeError(envelope)?.message ?? (killed ? "Timed out" : code === "ENOENT" || code === "EACCES" ? "Could not start" : "Command failed");
    throw new CliError(message, command, envelopeError(envelope)?.code ?? null);
  }
  const json = parse(stdout);
  if (json && typeof json === "object" && "ok" in json && json.ok === true && "result" in json) return json.result;
  throw new CliError(envelopeError(json)?.message ?? "Invalid Orca response", command, envelopeError(json)?.code);
}
function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    const first = text.split("\n").find((line) => line.trim().startsWith("{"));
    try {
      return first ? JSON.parse(first) : null;
    } catch {
      return null;
    }
  }
}
function envelopeError(json) {
  if (!json || typeof json !== "object" || !("error" in json)) return null;
  const e = json.error;
  if (!e || typeof e !== "object") return null;
  return {
    message: "message" in e && typeof e.message === "string" ? e.message : "Orca error",
    code: "code" in e && typeof e.code === "string" ? e.code : null
  };
}

// src/server/http.ts
var import_node_crypto2 = require("node:crypto");
var import_node_net = require("node:net");
var import_node_os2 = require("node:os");
var import_node_zlib = require("node:zlib");

// src/core/demo.ts
var H = 60 * 60 * 1e3;
var chats = {
  home: { id: "demo-home", kind: "home", title: "Home" },
  web: { id: "demo-web", kind: "chat", title: "Web app" },
  mobile: { id: "demo-mobile", kind: "chat", title: "Mobile" },
  release: { id: "demo-release", kind: "chat", title: "Release & infra" },
  auto: { id: "demo-auto", kind: "automation", title: "Nightly crash digest" }
};
function worker(ref, title, state, at, extra = {}) {
  return {
    ref,
    title,
    state,
    agent: "codex",
    neverStarted: false,
    startedAt: at,
    settledAt: state === "working" ? null : at + H / 2,
    report: state === "completed" ? { subject: "Done: " + title.toLowerCase(), body: "Checked and tested; notes attached." } : null,
    reason: null,
    pr: null,
    progress: null,
    workspace: null,
    orchestration: null,
    ...extra
  };
}
var ws = (name, agents = [], children = []) => ({
  id: "ws-" + name,
  name,
  branch: "nova/" + name,
  agents,
  children
});
function task(number, title, status2, chat2, at, extra = {}) {
  return {
    number,
    uid: "demo-" + number,
    version: 1,
    lastEventId: "demo-e" + number,
    title,
    description: null,
    doneMeans: null,
    status: status2,
    chat: chat2,
    madeBy: null,
    question: null,
    wait: null,
    closeNote: null,
    snoozedUntil: null,
    lastActivityAt: at,
    createdAt: at - 5 * H,
    closedAt: status2 === "done" || status2 === "canceled" ? at : null,
    workers: [],
    links: [],
    ...extra
  };
}
var DEMO_BOT = { id: "demo-nova", name: "Nova" };
function demoSnapshot(now = Date.now()) {
  const tasks = [
    task(101, "Pick the onboarding layout for Pebble", "needs_you", chats.web, now - 3 * H, {
      description: "Both onboarding layouts are on the preview site. They differ in how the first note gets created.",
      question: {
        eventId: "demo-e101",
        text: "Which onboarding layout should we keep, and should it ship this week?",
        gist: "Which onboarding layout should we keep?",
        decisions: [
          {
            question: "Which onboarding layout should we keep?",
            replies: [
              { label: "Checklist", recommended: true },
              { label: "Guided tour", detail: "two more screens before the first note" }
            ]
          },
          { question: "Ship it this week?", replies: [{ label: "Yes, Thursday" }, { label: "Next week" }] }
        ]
      },
      workers: [
        worker("demo-w-101a", "Build the checklist layout", "completed", now - 7 * H),
        worker("demo-w-101b", "Build the guided tour layout", "completed", now - 6 * H)
      ]
    }),
    task(102, "Confirm the beta tester list for 2.4", "needs_you", chats.home, now - 26 * H, {
      question: {
        eventId: "demo-e102",
        text: "The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?",
        decisions: []
      }
    }),
    task(103, "Publish Pebble 2.4 to the beta channel", "waiting", chats.release, now - 5 * H, {
      wait: { text: "Store review of build 2.4 (412)", at: now - 5 * H },
      links: [
        { kind: "automation", ref: "demo-automation-1", label: "Check the review status every hour", active: true }
      ]
    }),
    task(104, "Sync engine: merge offline edits", "in_progress", chats.home, now - H / 3, {
      doneMeans: "Two devices edit the same note offline, reconnect, and both edits survive. End-to-end tests are green.",
      workers: [
        worker("demo-w-104a", "Agree on the merge rules", "completed", now - 30 * H),
        worker("demo-w-104b", "Server: store edit history", "completed", now - 20 * H),
        worker("demo-w-104c", "Client: queue edits while offline", "completed", now - 12 * H),
        worker("demo-w-104d", "Independent review of the merge", "failed", now - 4 * H, {
          reason: "test server did not start: port 8443 already in use"
        }),
        worker("demo-w-104e", "Round 2: fixes from the review", "working", now - 2 * H, {
          progress: "Fixed 3 of 5 review notes; running the end-to-end suite.",
          workspace: ws(
            "sync-merge-round-2",
            [{ state: "working", title: "Round 2", chatId: null, since: now - 2 * H }],
            [ws("sync-merge-e2e", [{ state: "blocked", title: "E2E on Safari", chatId: null, since: now - H / 2 }])]
          ),
          orchestration: {
            taskId: "demo-task-5",
            runId: "demo-run",
            liveness: "live",
            activity: "waiting on its background task",
            waitingOnHuman: false,
            parent: { id: "demo-task-root", title: "Offline sync" },
            deps: [
              { id: "demo-task-3", title: "Client: queue edits while offline", status: "completed" },
              { id: "demo-task-6", title: "Migrate the notes table", status: "dispatched" }
            ],
            gates: [{ id: "demo-gate", question: "Turn on offline merge for everyone after review?" }]
          }
        })
      ]
    }),
    task(105, "Android home screen widget", "in_progress", chats.mobile, now - H, {
      workers: [
        worker("demo-w-105a", "Widget layout and quick note button", "completed", now - 5 * H),
        worker("demo-w-105b", "Run the device tests", "failed", now - 2 * H, {
          reason: "emulator image download timed out"
        })
      ]
    }),
    task(106, "Rotate the staging certificates", "planned", chats.release, now - 30 * H, {
      snoozedUntil: now + 20 * H
    }),
    task(107, "Triage last night's crash reports", "planned", chats.auto, now - 8 * H, {
      links: [{ kind: "url", ref: "https://example.com/pebble/crashes/latest", label: null }]
    }),
    task(108, "Dark mode for shared notes", "planned", chats.web, now - 40 * H),
    task(90, "Faster search in long notebooks", "done", chats.web, now - 2 * H, {
      closeNote: "Search is under 100 ms for notebooks with 10,000 notes.",
      workers: [
        worker("demo-w-90a", "Index note titles and tags", "completed", now - 9 * H),
        worker("demo-w-90b", "Search results page", "completed", now - 8 * H),
        worker("demo-w-90c", "Review and benchmarks", "completed", now - 5 * H)
      ]
    }),
    task(89, "Update the privacy page for 2.4", "done", chats.release, now - 4 * H, {
      madeBy: { botId: "demo-scout", name: "Scout", chatId: "demo-scout-home" },
      closeNote: "Published with the new data retention section."
    }),
    task(91, "Old note export format", "canceled", chats.mobile, now - 3 * 24 * H, {
      closeNote: "Replaced by Markdown export."
    }),
    task(80, "Tag colors", "done", chats.web, now - 10 * 24 * H)
  ];
  return {
    bot: { ...DEMO_BOT, hostKey: "local", hostLabel: "Demo", homePath: null },
    chats: Object.values(chats),
    tasks,
    chatAgents: [{ state: "waiting", title: "Mobile", chatId: chats.mobile.id, since: now - H }],
    range: "week",
    closedTruncated: false,
    fetchedAt: now,
    warnings: [],
    demo: true
  };
}

// src/core/model.ts
var isClosed = (status2) => status2 === "done" || status2 === "canceled";
var isLiveWorker = (state) => state === "working" || state === "unknown";

// src/core/board.ts
var DAY = 24 * 60 * 60 * 1e3;
function startOfDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function rangeStart(range, now) {
  if (range === "today") return startOfDay(now);
  if (range === "week") return startOfDay(now) - 6 * DAY;
  return null;
}

// src/core/ask-text.ts
var HEAD = /^\s*[─━—-]{2,}\s*From:[\s\S]*?[─━—-]{2,}\s*/;
var SUBJECT = /^Subject:\s*/;
var PAYLOAD = /\s*\[Payload:[\s\S]*$/;
var OWN = /^Answer from your owner on item #\d+\s*/;
var TAIL = /\s*This answer came through the board[\s\S]*$/;
function plainAsk(raw) {
  if (!HEAD.test(raw)) return { text: raw };
  let rest = raw.replace(HEAD, "").replace(PAYLOAD, "");
  rest = rest.replace(SUBJECT, "");
  if (OWN.test(rest)) {
    const body = rest.replace(OWN, "").replace(TAIL, "").replace(/^Your owner answered your question on item #\d+ from the Kanban for Bot board(, in their own words)?[.:]?\s*/, "");
    return { text: body.trim(), board: true };
  }
  return { text: rest.trim() };
}
function plainTitle(raw, fallback = "Chat") {
  if (!/^\s*[─━—-]{2,}\s*From:/.test(raw)) return raw;
  const body = plainAsk(raw);
  return HEAD.test(raw) && body.text ? body.text : fallback;
}

// src/core/overview-rows.ts
var MAX_ROWS = 12;
var QUIET_MS = 10 * 6e4;
var FINISHED_MS = 60 * 6e4;
var FAILED = /error|fail|crash|abort/i;
var segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : null;
function clip(text, max) {
  if (text.length <= max) return text;
  const room = max - 1;
  let end = 0;
  if (segmenter) {
    for (const { segment } of segmenter.segment(text.slice(0, room + 32))) {
      if (end + segment.length > room) break;
      end += segment.length;
    }
  } else {
    end = room;
    if (/[\uD800-\uDBFF]/.test(text[end - 1] ?? "")) end--;
  }
  return text.slice(0, end) + "\u2026";
}
function stateOf(live, needsYou, waitText, now) {
  if (needsYou) return "needs_you";
  if (live) {
    if (live.state === "blocked" || live.state === "waiting") return "needs_orca";
    if (live.interrupted || live.outcome && /cancel|interrupt/i.test(live.outcome)) return "interrupted";
    if (live.state === "working") {
      if (live.mode === "monitoring") return "watching";
      return live.updatedAt === null || now - live.updatedAt <= QUIET_MS ? "working" : "quiet";
    }
    if (live.outcome && FAILED.test(live.outcome)) return "failed";
  }
  if (waitText) return "waiting";
  return live ? "done" : "idle";
}
var priority = (s) => s === "needs_you" || s === "needs_orca" ? 0 : s === "working" ? 1 : s === "quiet" ? 2 : s === "waiting" ? 3 : s === "watching" ? 4 : s === "failed" || s === "interrupted" || s === "never_started" ? 5 : 6;
var isFailure = (s) => s === "failed" || s === "interrupted" || s === "never_started";
function liveFields(live) {
  if (!live) return {};
  return {
    ...live.agent ? { agent: live.agent } : {},
    ...live.tool ? { tool: { name: clip(live.tool.name, 40), input: clip(live.tool.input, 80) } } : {},
    ...live.said ? { said: clip(live.said, 200) } : {},
    ...live.children ? { children: live.children } : {}
  };
}
var active = (a) => a.state === "working" || a.state === "blocked" || a.state === "waiting";
function matchWorkers(workers, candidates) {
  const links = workers.filter((w) => isLiveWorker(w.state) && !w.neverStarted);
  const running = candidates.filter((a) => active(a) && !a.interrupted && !a.home);
  const matched = /* @__PURE__ */ new Map();
  for (const w of links) {
    const same = links.filter((other) => other.title === w.title);
    const active2 = same.filter((other) => other.state === "working");
    if (same.length > 1 && (active2.length !== 1 || active2[0] !== w)) continue;
    const exact = running.filter((a) => a.title === w.title);
    if (exact.length === 1) matched.set(w.ref, exact[0]);
  }
  if (links.length === 1 && running.length === 1 && !running[0].title)
    matched.set(links[0].ref, running[0]);
  return matched;
}
function workerRow(w, task3, live, parent, now) {
  let state;
  if (w.neverStarted) state = "never_started";
  else if (w.state === "failed") state = "failed";
  else if (w.state === "stopped") state = "interrupted";
  else if (w.state === "completed") state = "done";
  else if (!isLiveWorker(w.state)) state = "idle";
  else {
    state = stateOf(live, false, false, now);
    if (w.state === "working" && (state === "done" || state === "idle")) {
      const at = Math.max(live?.updatedAt ?? 0, w.startedAt ?? 0);
      state = !at || now - at <= QUIET_MS ? "working" : "quiet";
    }
  }
  const joined = isLiveWorker(w.state) ? live : null;
  const row = {
    key: `worker:${w.ref}`,
    kind: "worker",
    ...parent ? { parent } : {},
    title: clip(w.title, 120),
    state,
    since: w.startedAt ?? joined?.startedAt ?? null,
    updatedAt: joined?.updatedAt ?? w.settledAt ?? w.startedAt,
    item: { number: task3.number, title: clip(task3.title, 120) },
    ...liveFields(joined),
    ...w.agent && !joined?.agent ? { agent: w.agent } : {},
    ...w.progress && !joined?.said ? { said: clip(w.progress, 200) } : {},
    ...state === "failed" && w.reason ? { reason: clip(w.reason, 200) } : {}
  };
  return row;
}
function arrange(rows2, pinned, now) {
  const folds = (r) => r.kind !== "home" && !pinned.has(r.key) && (r.state === "done" || r.state === "idle" || isFailure(r.state) && r.updatedAt !== null) && (r.updatedAt ?? 0) < now - FINISHED_MS;
  const folded = rows2.filter(folds);
  const shown = rows2.filter((r) => !folds(r));
  const tops = shown.filter((r) => !r.parent || !shown.some((p) => p.key === r.parent));
  const kids = (r) => shown.filter((c) => c.parent === r.key);
  const rank = (r) => Math.min(priority(r.state), ...kids(r).map((c) => priority(c.state)));
  tops.sort((a, b) => rank(a) - rank(b) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const ordered = tops.flatMap((t) => [
    t,
    ...kids(t).sort((a, b) => priority(a.state) - priority(b.state) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  ]);
  const rankRow = (r) => r.kind === "home" ? -1 : priority(r.state);
  const selected = new Set([...ordered].sort((a, b) => rankRow(a) - rankRow(b)).slice(0, MAX_ROWS));
  const agents = ordered.filter((r) => selected.has(r));
  return {
    agents,
    more: ordered.length - agents.length,
    earlier: folded.length,
    earlierFailed: folded.filter((r) => isFailure(r.state)).length
  };
}

// src/core/overview.ts
function needQuestion(q) {
  return {
    eventId: q.eventId,
    ...q.gist ? { gist: clip(q.gist, 200) } : {},
    text: clip(q.text, 8e3),
    decisions: q.decisions.map((d) => ({
      question: clip(d.question, 200),
      ...d.multi ? { multi: true } : {},
      replies: d.replies.map((r) => ({
        label: clip(r.label, 120),
        ...r.detail ? { detail: clip(r.detail, 300) } : {},
        ...r.recommended ? { recommended: true } : {}
      }))
    })),
    ...q.images ? { images: q.images } : {}
  };
}
function askedFields(raw) {
  if (!raw) return {};
  const ask = plainAsk(raw);
  return ask.text ? { asked: clip(ask.text, ask.board ? 80 : 200), ...ask.board ? { askedBy: "board" } : {} } : {};
}
function buildBot(input, now) {
  const { ref } = input;
  const data = input.data ?? input.last;
  const head = {
    id: ref.id,
    hostKey: ref.hostKey,
    ...ref.hostLabel ? { host: ref.hostLabel } : {},
    name: ref.name,
    agent: ref.agent,
    paused: ref.paused,
    ...ref.specialty ? { specialty: clip(ref.specialty, 200) } : {}
  };
  if (!data)
    return {
      ...head,
      ok: false,
      error: input.error ?? "unreadable",
      ...input.lastOkAt ? { lastOkAt: input.lastOkAt } : {},
      counts: { needs_you: 0, in_progress: 0, waiting: 0, planned: 0 },
      needs: [],
      agents: [],
      more: 0,
      earlier: 0,
      earlierFailed: 0
    };
  const open = data.tasks.filter((t) => !isClosed(t.status));
  const homes = new Set(data.chats.filter((c) => c.home).map((c) => c.id));
  const count = (s) => open.filter((t) => t.status === s).length;
  const needs = open.filter((t) => t.status === "needs_you").sort((a, b) => a.lastActivityAt - b.lastActivityAt).map((t) => {
    const q = t.question;
    return {
      number: t.number,
      uid: t.uid,
      title: clip(t.title, 120),
      version: t.version,
      lastEventId: t.lastEventId,
      since: t.lastActivityAt,
      ...t.chat ? { chat: { title: clip(plainTitle(t.chat.title), 60), kind: homes.has(t.chat.id) ? "home" : t.chat.kind } } : {},
      question: q ? needQuestion(q) : null
    };
  });
  const mine = data.agents.filter((a) => a.bot === ref.name);
  const bySession = new Map(mine.filter((a) => a.sessionId).map((a) => [a.sessionId, a]));
  const used = /* @__PURE__ */ new Set();
  const rows2 = [];
  const tasksOfChat = (id) => open.filter((t) => t.chat?.id === id);
  for (const chat2 of data.chats) {
    const agent = bySession.get(chat2.id) ?? null;
    const items = tasksOfChat(chat2.id);
    if (!chat2.home && !agent && !items.length) continue;
    if (agent) used.add(agent);
    rows2.push(chatRow(chat2, agent, items, now));
  }
  if (!rows2.some((r) => r.kind === "home")) {
    const agent = mine.find((a) => a.home && !used.has(a)) ?? null;
    if (agent) used.add(agent);
    rows2.unshift(
      chatRow(
        { id: "home", title: "Home", home: true, lastActivityAt: null, lastAsked: null, lastSaid: null },
        agent,
        [],
        now,
        `home:${ref.id}`
      )
    );
  }
  const rowOf = new Set(rows2.map((r) => r.key));
  const pinned = /* @__PURE__ */ new Set();
  const settled = [];
  const workers = open.flatMap((t) => t.workers);
  const workspaceOf = (w) => data.work.get(w.ref)?.workspace;
  const liveByRef = /* @__PURE__ */ new Map();
  for (const workspace of new Set(workers.map(workspaceOf))) {
    if (!workspace) continue;
    const links = workers.filter((w) => workspaceOf(w) === workspace);
    const candidates = mine.filter((a) => a.workspaceName === workspace && !used.has(a));
    for (const [ref2, agent] of matchWorkers(links, candidates)) liveByRef.set(ref2, agent);
  }
  for (const task3 of open)
    for (const w of task3.workers) {
      const work = data.work.get(w.ref);
      const workspace = work?.workspace;
      const live = liveByRef.get(w.ref) ?? null;
      if (live) used.add(live);
      else if (workspace && !isLiveWorker(w.state)) settled.push(workspace);
      const parent = task3.chat && rowOf.has(`chat:${task3.chat.id}`) ? `chat:${task3.chat.id}` : void 0;
      const link = { ...w, agent: w.agent ?? work?.agent ?? null, progress: work?.progress ?? w.progress };
      const row = workerRow(link, task3, live, parent, now);
      if (w.state === "working") pinned.add(row.key);
      rows2.push(row);
    }
  for (const a of mine) if (!used.has(a) && a.state === "done" && settled.includes(a.workspaceName)) used.add(a);
  for (const a of mine)
    if (!used.has(a) && !a.home && a.updatedAt !== null && now - a.updatedAt <= DAY)
      rows2.push({
        key: `agent:${a.sessionId ?? a.workspaceId}`,
        kind: "worker",
        title: clip(a.title ?? a.workspaceName, 120),
        state: stateOf(a, false, false, now),
        since: a.startedAt,
        updatedAt: a.updatedAt,
        ...liveFields(a)
      });
  const { agents, more, earlier, earlierFailed } = arrange(rows2, pinned, now);
  const cut = data.truncated || data.more || data.skipped;
  const stale = input.data ? null : { error: input.error ?? "unreadable", lastOkAt: input.lastOkAt };
  return {
    ...head,
    ok: !stale,
    ...stale ? { error: stale.error, ...stale.lastOkAt ? { lastOkAt: stale.lastOkAt } : {} } : {},
    counts: {
      needs_you: data.counts?.needs_you ?? count("needs_you"),
      in_progress: data.counts?.in_progress ?? count("in_progress"),
      waiting: data.counts?.waiting ?? count("waiting"),
      planned: data.counts?.planned ?? count("planned")
    },
    needs,
    agents,
    more,
    earlier,
    earlierFailed,
    ...data.live ? { live: data.live } : {},
    ...cut ? { cut: true } : {}
  };
}
function chatRow(chat2, live, items, now, key = `chat:${chat2.id}`) {
  const item = items.find((t) => t.status === "needs_you") ?? items[0];
  const asking = items.some((t) => t.status === "needs_you");
  const state = stateOf(live, asking, !!item?.wait?.text && item.status === "waiting", now);
  return {
    key,
    kind: chat2.home ? "home" : "chat",
    title: clip(plainTitle(chat2.title), 120),
    since: live?.startedAt ?? item?.lastActivityAt ?? chat2.lastActivityAt,
    updatedAt: live?.updatedAt ?? chat2.lastActivityAt,
    ...item ? { item: { number: item.number, title: clip(item.title, 120) } } : {},
    ...liveFields(live),
    state,
    ...!live?.said && chat2.lastSaid ? { said: clip(chat2.lastSaid, 200) } : {},
    ...askedFields(chat2.lastAsked),
    ...state === "waiting" && item?.wait ? { waitsOn: clip(item.wait.text, 200) } : {},
    ...state === "needs_you" && live && (live.state === "blocked" || live.state === "waiting") ? { prompt: true } : {}
  };
}
function buildOverview(bots, others, now) {
  return { bots: bots.map((b) => buildBot(b, now)), others };
}

// src/core/demo-overview.ts
var MIN = 6e4;
var HOUR = 60 * MIN;
var demoClock = (now) => now - now % (10 * MIN);
function demoOverview(now = demoClock(Date.now())) {
  const ago = (ms) => now - ms;
  const board = demoSnapshot(now);
  const byNumber = (n) => board.tasks.find((t) => t.number === n);
  const bot = (b) => ({
    hostKey: "local",
    paused: false,
    ok: true,
    counts: { needs_you: 0, in_progress: 0, waiting: 0, planned: 0 },
    needs: [],
    agents: [],
    more: 0,
    earlier: 0,
    earlierFailed: 0,
    ...b
  });
  const need = (n) => ({
    uid: "demo-" + n.number,
    version: 3,
    lastEventId: "demo-e" + n.number,
    question: null,
    ...n
  });
  const row = (r) => ({
    since: null,
    updatedAt: null,
    ...r
  });
  const bots = [
    bot({
      id: DEMO_BOT.id,
      name: DEMO_BOT.name,
      agent: "claude",
      specialty: "Ships the Pebble apps",
      counts: { needs_you: 2, in_progress: 2, waiting: 1, planned: 3 },
      // The same items, with the same numbers, as the demo board of this bot (`demoSnapshot`).
      needs: board.tasks.filter((t) => t.status === "needs_you").map(
        (t) => need({
          number: t.number,
          title: t.title,
          since: now - (board.fetchedAt - t.lastActivityAt),
          chat: { title: t.chat?.title ?? "Home", kind: t.chat?.kind ?? "home" },
          question: t.question ? needQuestion(t.question) : null
        })
      ),
      agents: [
        row({
          key: "chat:nova-home",
          kind: "home",
          title: "Home",
          agent: "claude",
          state: "needs_you",
          since: ago(25 * MIN),
          updatedAt: ago(25 * MIN),
          item: { number: 102, title: byNumber(102).title },
          asked: "The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?"
        }),
        row({
          key: "worker:nova-w1",
          kind: "worker",
          parent: "chat:nova-home",
          title: "Round 2: fixes from the review",
          agent: "codex",
          state: "working",
          since: ago(2 * HOUR),
          updatedAt: ago(6 * MIN),
          item: { number: 104, title: byNumber(104).title },
          tool: { name: "Edit", input: "src/sync/merge.ts" }
        })
      ],
      earlier: 2
    }),
    bot({
      id: "demo-tern",
      name: "Tern",
      agent: "codex",
      counts: { needs_you: 1, in_progress: 1, waiting: 0, planned: 2 },
      needs: [
        need({
          number: 19,
          title: "Pick the wording for the share dialog",
          since: ago(HOUR),
          chat: { title: "Web app", kind: "chat" },
          question: {
            eventId: "demo-q19",
            text: "What should the share dialog say when a note is shared with someone outside the team? Write the sentence you want and I will use it as it is.",
            decisions: []
          }
        })
      ],
      agents: [
        row({
          key: "chat:tern-web",
          kind: "chat",
          title: "Web app",
          agent: "codex",
          state: "needs_you",
          since: ago(HOUR),
          updatedAt: ago(HOUR),
          item: { number: 19, title: "Pick the wording for the share dialog" },
          tool: { name: "Bash", input: "pnpm vitest run ui/theme --reporter=dot" },
          children: 2,
          prompt: true
        }),
        row({
          key: "worker:tern-w1",
          kind: "worker",
          parent: "chat:tern-web",
          title: "Contrast audit of the note editor",
          agent: "codex",
          state: "failed",
          since: ago(50 * MIN),
          updatedAt: ago(22 * MIN),
          item: { number: 17, title: "Audit contrast" },
          reason: "Browser download timed out"
        })
      ],
      earlier: 4,
      earlierFailed: 2,
      cut: true
    }),
    bot({
      id: "demo-marlow",
      name: "Marlow",
      agent: "claude",
      counts: { needs_you: 1, in_progress: 0, waiting: 1, planned: 0 },
      live: { ok: false, lastOkAt: ago(8 * MIN) },
      needs: [
        need({
          number: 9,
          title: "Choose how long backups are kept",
          since: ago(40 * MIN),
          chat: { title: "Backups", kind: "chat" },
          question: {
            eventId: "demo-q9",
            gist: "How long should backups be kept?",
            text: "Daily backups use 40 GB a month. How long should they be kept?",
            decisions: [
              {
                question: "How long should backups be kept?",
                multi: true,
                replies: [{ label: "30 days" }, { label: "One snapshot a month for a year" }, { label: "Forever" }]
              }
            ],
            images: 2
          }
        })
      ],
      agents: [
        row({
          key: "chat:marlow-backups",
          kind: "chat",
          title: "Backups",
          agent: "claude",
          state: "needs_you",
          since: ago(40 * MIN),
          updatedAt: ago(40 * MIN),
          item: { number: 9, title: "Choose how long backups are kept" },
          asked: "How long should daily backups be kept?"
        }),
        row({
          key: "chat:marlow-home",
          kind: "home",
          title: "Home",
          agent: "claude",
          state: "waiting",
          since: ago(2 * HOUR),
          updatedAt: ago(2 * HOUR),
          item: { number: 8, title: "Move the DNS records" },
          waitsOn: "The DNS change to reach every name server"
        })
      ]
    }),
    bot({
      id: "demo-quill",
      name: "Quill",
      agent: "codex",
      counts: { needs_you: 0, in_progress: 1, waiting: 0, planned: 0 },
      agents: [
        row({
          key: "chat:quill-home",
          kind: "home",
          title: "Home",
          agent: "codex",
          state: "needs_orca",
          since: ago(2 * MIN),
          updatedAt: ago(2 * MIN),
          item: { number: 3, title: "Publish the 1.8 release branch" },
          tool: { name: "Bash", input: "git push origin release/1.8" }
        }),
        row({
          key: "worker:quill-w1",
          kind: "worker",
          parent: "chat:quill-home",
          title: "widget-snapshot-tests",
          agent: "codex",
          state: "watching",
          since: ago(HOUR),
          updatedAt: ago(40 * MIN),
          said: "CI run 2291 is still going. I will report when it ends."
        }),
        row({
          key: "chat:quill-weekly",
          kind: "chat",
          title: "Weekly report",
          state: "idle",
          since: ago(3 * HOUR),
          updatedAt: ago(3 * HOUR),
          said: "The Android widget is merged. Nothing else is open on my side."
        })
      ]
    })
  ];
  return { bots, others: 3 };
}
function demoBoard(id, name, now = Date.now()) {
  const full = demoSnapshot(now);
  if (id === DEMO_BOT.id) return full;
  const mine = demoOverview(demoClock(now)).bots.find((b) => b.id === id);
  if (!mine) return { ...full, bot: { ...full.bot, id, name } };
  const home = { id: "demo-home", kind: "home", title: "Home" };
  const tasks = /* @__PURE__ */ new Map();
  const make = (number, title, status2, at, chat2 = home) => ({
    ...full.tasks.find((t) => t.status === "planned"),
    number,
    uid: "demo-" + number,
    title,
    status: status2,
    chat: chat2,
    question: null,
    wait: null,
    workers: [],
    links: [],
    lastActivityAt: at,
    createdAt: at - 5 * 36e5,
    closedAt: null
  });
  for (const a of mine.agents) {
    if (!a.item || tasks.has(a.item.number)) continue;
    const status2 = a.state === "waiting" ? "waiting" : a.state === "needs_you" ? "needs_you" : "in_progress";
    const t = make(a.item.number, a.item.title, status2, a.updatedAt ?? now);
    if (status2 === "waiting") t.wait = { text: a.waitsOn ?? "Something outside", at: a.since ?? now };
    tasks.set(t.number, t);
  }
  for (const n of mine.needs) {
    const t = tasks.get(n.number) ?? make(n.number, n.title, "needs_you", n.since);
    t.status = "needs_you";
    t.question = n.question;
    tasks.set(t.number, t);
  }
  return {
    ...full,
    bot: { ...full.bot, id: mine.id, name: mine.name },
    chats: [home],
    tasks: [...tasks.values()],
    chatAgents: []
  };
}

// src/server/activity.ts
function withoutActivityText(content) {
  return {
    ...content,
    bots: content.bots.map((bot) => ({
      ...bot,
      agents: bot.agents.map((row) => {
        const agent = { ...row };
        delete agent.tool;
        delete agent.said;
        delete agent.asked;
        return agent;
      })
    }))
  };
}

// src/worker/read-overview.ts
var import_node_crypto = require("node:crypto");

// src/core/agents.ts
function agentRows(value) {
  return rows(value).map((a) => ({
    state: opt(a.state) ?? "done",
    title: opt(a.taskTitle) ?? opt(a.conversationName) ?? opt(a.displayName),
    chatId: opt(a.orcaSessionId),
    since: time(a.stateStartedAt)
  }));
}
function trees(value, botName) {
  const all = rows(obj(value).worktrees);
  const byId = /* @__PURE__ */ new Map();
  const childIds = /* @__PURE__ */ new Map();
  let homePath = null;
  let homeAgents = [];
  for (const w of all) {
    const id = opt(w.worktreeId);
    if (!id) continue;
    if (w.botHome === true && w.bot === botName) {
      homePath = opt(w.path);
      homeAgents = agentRows(w.agents);
      continue;
    }
    byId.set(id, {
      id,
      name: opt(w.displayName) ?? id,
      branch: opt(w.branch)?.replace(/^refs\/heads\//, "") ?? null,
      agents: agentRows(w.agents),
      children: []
    });
    childIds.set(
      id,
      Array.isArray(w.childWorktreeIds) ? w.childWorktreeIds.filter((c) => typeof c === "string") : []
    );
  }
  for (const [id, kids] of childIds) {
    const node = byId.get(id);
    node.children = kids.flatMap((k) => byId.has(k) && k !== id ? [byId.get(k)] : []);
  }
  const byName = /* @__PURE__ */ new Map();
  for (const w of all) {
    const id = opt(w.worktreeId);
    const node = id ? byId.get(id) : void 0;
    if (node && (w.bot === botName || !byName.has(node.name))) byName.set(node.name, node);
  }
  return { homePath, homeAgents, byName, byId };
}
function liveAgents(value) {
  const v = obj(value);
  const agents = [];
  for (const w of rows(v.worktrees)) {
    const workspaceId = opt(w.worktreeId);
    if (!workspaceId) continue;
    for (const a of rows(w.agents)) {
      if (opt(a.parentPaneKey) && !opt(a.orcaSessionId) && !opt(a.taskTitle)) continue;
      const main2 = nested(a.mainAgent);
      const activity = nested(a.activity);
      const mode = opt(a.workingMode) ?? (opt(activity.status) === "monitoring" ? "monitoring" : null);
      agents.push({
        sessionId: opt(a.orcaSessionId),
        workspaceId,
        workspaceName: opt(w.displayName) ?? workspaceId,
        bot: opt(w.bot),
        home: w.botHome === true,
        title: opt(a.conversationName) ?? opt(a.taskTitle) ?? opt(a.displayName),
        agent: opt(a.agentType),
        state: opt(a.state) ?? "done",
        mode,
        startedAt: time(a.stateStartedAt),
        updatedAt: time(a.updatedAt),
        tool: opt(a.toolName) ? { name: opt(a.toolName), input: opt(a.toolInput) ?? "" } : null,
        said: opt(a.lastAssistantMessage),
        interrupted: a.interrupted === true || opt(activity.status) === "interrupted",
        outcome: opt(main2.outcome),
        children: Array.isArray(a.children) ? a.children.length : 0
      });
    }
  }
  return { agents, truncated: v.truncated === true };
}
function chatInfos(value) {
  return rows(obj(value).chats).flatMap((c) => {
    const id = opt(c.id);
    if (!id || c.closed === true) return [];
    return [
      {
        id,
        title: opt(c.title) ?? (c.home === true ? "Home" : "Chat"),
        home: c.home === true,
        lastActivityAt: time(c.lastActivityAt),
        lastAsked: opt(c.lastAsked),
        lastSaid: opt(c.lastSaid)
      }
    ];
  });
}

// src/core/normalize.ts
var statusAliases = {
  needs_you: "needs_you",
  in_progress: "in_progress",
  working: "in_progress",
  waiting: "waiting",
  planned: "planned",
  done: "done",
  canceled: "canceled",
  cancelled: "canceled"
};
function status(value) {
  const s = typeof value === "string" ? statusAliases[value] : void 0;
  if (!s) throw Error("Unknown item status: " + String(value));
  return s;
}
var chatKind = (v) => v === "home" || v === "automation" ? v : "chat";
function chat(value) {
  const c = nested(value);
  const id = opt(c.id);
  if (!id) return null;
  const kind = chatKind(c.kind);
  return { id, kind, title: opt(c.title) ?? (kind === "home" ? "Home" : "Chat") };
}
function question(value) {
  const q = nested(value);
  const text = opt(q.text) ?? "";
  const decisions = rows(q.decisions).map((d) => ({
    question: opt(d.question) ?? "",
    replies: rows(d.replies).map((r) => ({
      label: opt(r.label) ?? opt(r.text) ?? "",
      ...opt(r.detail) ? { detail: opt(r.detail) } : {},
      ...r.recommended === true ? { recommended: true } : {}
    })),
    ...d.multi === true ? { multi: true } : {}
  }));
  if (!decisions.length && Array.isArray(q.options) && q.options.length)
    decisions.push({
      question: "",
      replies: q.options.map((o) => ({ label: typeof o === "string" ? o : opt(nested(o).label) ?? "" }))
    });
  if (!text && !decisions.length && !opt(q.gist)) return null;
  const images = Array.isArray(q.images) ? q.images.length : num(q.images);
  return {
    eventId: opt(q.eventId),
    ...images ? { images } : {},
    text,
    ...opt(q.gist) ? { gist: opt(q.gist) } : {},
    decisions
  };
}
var workerStates = ["working", "completed", "failed", "stopped", "unknown", "missing"];
function prOf(value) {
  const p = nested(value);
  if (p.shown !== true || !opt(p.url)) return null;
  return { url: opt(p.url), number: num(p.number) ?? 0, state: opt(p.state) ?? "open" };
}
function workersOf(links) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const l of links) {
    if (l.kind !== "dispatch") continue;
    const ref = opt(l.latest) ?? opt(l.ref);
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    const report = nested(l.report);
    const state = workerStates.find((s) => s === l.state) ?? "unknown";
    out.push({
      ref,
      title: opt(l.title) ?? ref,
      state,
      agent: opt(l.agent),
      neverStarted: l.neverStarted === true,
      startedAt: time(l.startedAt),
      settledAt: time(l.settledAt),
      report: opt(report.subject) ? { subject: opt(report.subject), body: opt(report.body) } : null,
      reason: opt(l.reason),
      pr: prOf(l.pr),
      progress: null,
      workspace: null,
      orchestration: null
    });
  }
  return out;
}
function linksOf(links) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const l of links) {
    const kind = l.kind;
    if (kind !== "url" && kind !== "file" && kind !== "automation" && kind !== "pr") continue;
    const ref = opt(l.ref);
    if (!ref || seen.has(kind + ref)) continue;
    seen.add(kind + ref);
    out.push({
      kind,
      ref,
      label: opt(l.name) ?? opt(nested(l.issue).title) ?? opt(nested(l.pr).title),
      ...kind === "automation" ? { active: l.active === true } : {}
    });
  }
  return out;
}
function task2(value) {
  const i = obj(value);
  const number = num(i.number);
  if (number === null) throw Error("Missing number: number");
  const links = rows(i.links);
  const madeBy = nested(i.madeBy);
  const wait = nested(i.wait);
  return {
    number,
    uid: opt(i.uid) ?? String(number),
    version: num(i.version) ?? 0,
    lastEventId: opt(i.lastEventId),
    title: str(i, "title"),
    description: opt(i.description),
    doneMeans: opt(i.doneMeans),
    status: status(i.status),
    chat: chat(i.chat),
    madeBy: opt(madeBy.botId) ? { botId: opt(madeBy.botId), name: opt(madeBy.name), chatId: opt(madeBy.chatId) ?? "" } : null,
    question: question(i.question),
    wait: opt(wait.text) ? { text: opt(wait.text), at: time(wait.at) } : null,
    closeNote: opt(i.closeNote),
    snoozedUntil: time(i.snoozedUntil),
    lastActivityAt: time(i.lastActivityAt) ?? time(i.updatedAt) ?? 0,
    createdAt: time(i.createdAt) ?? 0,
    closedAt: time(i.closedAt),
    workers: workersOf(links),
    links: linksOf(links)
  };
}
function itemsPage(value, skip) {
  const v = obj(value);
  const tasks = rows(v.items).flatMap((i) => {
    if (!skip) return [task2(i)];
    try {
      return [task2(i)];
    } catch (error) {
      skip(error);
      return [];
    }
  });
  const given = Object.entries(nested(v.counts)).filter(([, n]) => typeof n === "number" && Number.isFinite(n));
  return {
    tasks,
    next: opt(v.nextCursor),
    counts: given.length ? Object.fromEntries(given) : null
  };
}
function mirrorOf(server) {
  const on = opt(server.on) ?? opt(server.name) ?? "";
  return { on, name: opt(server.name) ?? on };
}
function roster(value) {
  return rows(obj(value).bots).map((b) => ({
    id: str(b, "id"),
    name: str(b, "name"),
    agent: opt(b.agent),
    paused: b.paused === true,
    specialty: opt(b.specialty),
    server: b.server ? mirrorOf(nested(b.server)) : null
  }));
}
function chats2(value) {
  return rows(obj(value).chats).flatMap((c) => {
    const id = opt(c.id);
    if (!id || c.closed === true) return [];
    const kind = c.home === true ? "home" : opt(c.kind) === "automation" ? "automation" : "chat";
    return [{ id, kind, title: opt(c.title) ?? (kind === "home" ? "Home" : "Chat") }];
  });
}
function workList(value) {
  const out = /* @__PURE__ */ new Map();
  for (const w of rows(obj(value).items)) {
    const id = opt(w.dispatchId);
    if (id) out.set(id, { workspace: opt(w.workspace), progress: opt(w.progressNote), agent: opt(w.agent) });
  }
  return out;
}
function workerShow(value) {
  const v = obj(value);
  const human = v.waitingOnHuman;
  return {
    taskId: opt(v.taskId),
    runId: opt(v.runId),
    liveness: opt(v.liveness),
    activity: opt(v.activity),
    progress: opt(v.progress),
    workspace: opt(v.workspace),
    waitingOnHuman: human === true || human === "yes" || human === "true"
  };
}
function runTasks(value) {
  const out = /* @__PURE__ */ new Map();
  for (const t of rows(obj(value).tasks)) {
    const id = opt(t.id);
    if (!id) continue;
    let deps = t.deps;
    if (typeof deps === "string") {
      try {
        deps = JSON.parse(deps);
      } catch {
        deps = [];
      }
    }
    out.set(id, {
      id,
      title: opt(t.task_title) ?? opt(t.display_name) ?? opt(t.title) ?? id,
      status: opt(t.status) ?? "pending",
      parent: opt(t.parent_id) ?? opt(t.parentId),
      deps: Array.isArray(deps) ? deps.filter((d) => typeof d === "string") : []
    });
  }
  return out;
}
function gates(value) {
  return rows(obj(value).gates).map((g) => ({
    id: opt(g.id) ?? "",
    taskId: opt(g.task_id) ?? opt(g.taskId),
    question: opt(g.question) ?? opt(g.title) ?? "",
    status: opt(g.status) ?? "pending"
  }));
}
function orchestrationOf(show, tasks, pending) {
  const task3 = show.taskId ? tasks?.get(show.taskId) : void 0;
  const parent = task3?.parent ? tasks?.get(task3.parent) : void 0;
  return {
    taskId: show.taskId,
    runId: show.runId,
    liveness: show.liveness,
    activity: show.activity,
    waitingOnHuman: show.waitingOnHuman,
    parent: task3?.parent ? { id: task3.parent, title: parent?.title ?? task3.parent } : null,
    deps: (task3?.deps ?? []).map((id) => {
      const dep = tasks?.get(id);
      return { id, title: dep?.title ?? id, status: dep?.status ?? "unknown" };
    }),
    gates: pending.filter((g) => g.taskId === show.taskId && g.status === "pending").map((g) => ({ id: g.id, question: g.question }))
  };
}

// src/worker/read-bot.ts
var MAX_OPEN_PAGES = 10;
var MAX_CLOSED_PAGES = 20;
var MAX_LIVE_WORKERS = 16;
var MAX_CONCURRENT = 4;
function limited(run, max = MAX_CONCURRENT) {
  let active2 = 0;
  const queue = [];
  const release = () => {
    active2--;
    queue.shift()?.();
  };
  return async (args) => {
    if (active2 >= max) await new Promise((resolve) => queue.push(resolve));
    active2++;
    try {
      return await run(args);
    } finally {
      release();
    }
  };
}
function memo(unlimited, run = limited(unlimited)) {
  const hits = /* @__PURE__ */ new Map();
  const read = (args, ttl) => {
    const key = JSON.stringify(args);
    const hit = hits.get(key);
    if (hit && (hit.settledAt === null || Date.now() - hit.settledAt < ttl)) return hit.value;
    const value = run(args);
    const entry = { settledAt: null, value };
    hits.set(key, entry);
    value.then(
      () => entry.settledAt = Date.now(),
      () => {
        if (hits.get(key) === entry) hits.delete(key);
      }
    );
    if (hits.size > 400) {
      for (const [k, v] of hits) if (v.settledAt !== null && Date.now() - v.settledAt > 6e4) hits.delete(k);
    }
    return value;
  };
  const drop = (botId) => {
    for (const key of hits.keys()) if (key.includes(botId)) hits.delete(key);
  };
  return Object.assign(read, { drop });
}
async function pages(read, base, max, stop, ttl = 0, skip) {
  const out = [];
  let cursor = null;
  let counts = null;
  const seen = /* @__PURE__ */ new Set();
  for (let page = 0; page < max; page++) {
    const result = itemsPage(await read([...base, ...cursor ? [`--cursor=${cursor}`] : []], ttl), skip);
    if (page === 0) counts = result.counts;
    out.push(...result.tasks);
    cursor = result.next;
    if (!cursor || seen.has(cursor) || stop(result.tasks))
      return { tasks: out, more: !!cursor && stop(result.tasks), counts };
    seen.add(cursor);
  }
  return { tasks: out, more: !!cursor, counts };
}
async function readBot(read, found, range, warn) {
  const { host, bot } = found;
  const at = host.args;
  const name = [`--bot=${bot.name}`, ...at];
  const warnings = [];
  const soft = (p, fallback, what) => p.catch((error) => {
    warnings.push(`${what} could not be read`);
    warn(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    return fallback;
  });
  const start = rangeStart(range, Date.now());
  const [open, closed, chatList, work, treeData] = await Promise.all([
    pages(read, ["bot", "item", "list", ...name, "--limit=100"], MAX_OPEN_PAGES, () => false),
    pages(
      read,
      ["bot", "item", "list", ...name, "--status=done,canceled", "--limit=100"],
      MAX_CLOSED_PAGES,
      (t) => (
        // Newest change first: once a page reaches before the range, later pages hold nothing newer.
        start !== null && t.some((x) => x.lastActivityAt < start)
      )
    ),
    soft(read(["bot", "chats", ...name], 6e4).then(chats2), [], "orca bot chats"),
    soft(read(["bot", "work", "list", ...name], 0).then(workList), /* @__PURE__ */ new Map(), "orca bot work list"),
    soft(
      read(["worktree", "ps", ...at], 15e3).then((v) => trees(v, bot.name)),
      null,
      "orca worktree ps"
    )
  ]);
  const byNumber = /* @__PURE__ */ new Map();
  for (const t of [...open.tasks, ...closed.tasks]) if (!byNumber.has(t.number)) byNumber.set(t.number, t);
  const tasks = [...byNumber.values()];
  for (const t of tasks)
    for (const w of t.workers) {
      const row = work.get(w.ref);
      if (row?.agent && !w.agent) w.agent = row.agent;
      w.progress = row?.progress ?? null;
      if (row?.workspace && treeData) w.workspace = treeData.byName.get(row.workspace) ?? null;
    }
  const live = tasks.filter((t) => !isClosed(t.status)).flatMap((t) => t.workers.filter((w) => isLiveWorker(w.state))).slice(0, MAX_LIVE_WORKERS);
  const shows = await Promise.all(
    live.map(
      (w) => read(["orchestration", "worker-show", `--dispatch=${w.ref}`, ...at], 3e4).then(workerShow).catch(() => null)
    )
  );
  const runs = [...new Set(shows.flatMap((s) => s?.runId ? [s.runId] : []))].slice(0, 6);
  const runData = new Map(
    await Promise.all(
      runs.map(
        async (run) => [
          run,
          {
            tasks: await read(["orchestration", "task-list", `--run=${run}`, "--full", ...at], 6e4).then(runTasks).catch(() => void 0),
            gates: await read(["orchestration", "gate-list", `--run=${run}`, ...at], 3e4).then(gates).catch(() => [])
          }
        ]
      )
    )
  );
  live.forEach((w, index) => {
    const show = shows[index];
    if (!show) return;
    const data = show.runId ? runData.get(show.runId) : void 0;
    w.orchestration = orchestrationOf(show, data?.tasks, data?.gates ?? []);
    if (show.progress) w.progress = show.progress;
    if (!w.workspace && show.workspace && treeData) w.workspace = treeData.byId.get(show.workspace) ?? null;
  });
  return {
    bot: {
      id: bot.id,
      name: bot.name,
      hostKey: host.key,
      hostLabel: host.label,
      homePath: treeData?.homePath ?? null
    },
    chats: chatList,
    tasks,
    chatAgents: treeData?.homeAgents ?? [],
    range,
    closedTruncated: closed.more && range === "all",
    fetchedAt: Date.now(),
    warnings
  };
}

// src/worker/read-overview.ts
var AGENTS_TTL = 4e3;
var ITEMS_TTL = 1e4;
var SLOW_TTL = 3e4;
var SHARE_MS = 1e3;
var DEADLINE_MS = 6e3;
var RETRY_MS = 5e3;
var reason = (error) => error instanceof Error ? error.message : String(error);
function within(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Timed out")), ms);
    timer.unref?.();
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e instanceof Error ? e : Error(String(e))))
    );
  });
}
var COUNTS = ["needs_you", "in_progress", "waiting", "planned"];
function overviewReader(read, log, options = {}) {
  const deadline = options.deadlineMs ?? DEADLINE_MS;
  const retry = options.retryMs ?? RETRY_MS;
  const lastOk = /* @__PURE__ */ new Map();
  const lastData = /* @__PURE__ */ new Map();
  const lastPs = /* @__PURE__ */ new Map();
  const failedUntil = /* @__PURE__ */ new Map();
  let shared = null;
  const failed = (key) => (failedUntil.get(key) ?? 0) > Date.now();
  const fail = (key) => failedUntil.set(key, Date.now() + retry);
  async function compute(found) {
    const hosts = new Map(found.filter((f) => !f.offline).map((f) => [f.host.key, f.host.args]));
    const ps = /* @__PURE__ */ new Map();
    for (const [key, args] of hosts)
      ps.set(
        key,
        failed("ps " + key) ? Promise.resolve(null) : within(read(["worktree", "ps", "--since=24h", ...args], AGENTS_TTL).then(liveAgents), deadline).then(
          (value) => {
            lastPs.set(key, { at: Date.now(), value });
            return value;
          },
          (error) => {
            fail("ps " + key);
            log(`overview: worktree ps failed: ${reason(error)}`);
            return null;
          }
        )
      );
    const inputs = await Promise.all(
      found.map(async ({ host, bot, offline }) => {
        const ref = {
          id: bot.id,
          hostKey: host.key,
          hostLabel: host.label,
          name: bot.name,
          agent: bot.agent,
          paused: bot.paused,
          specialty: bot.specialty
        };
        const key = JSON.stringify([host.key, bot.id]);
        const unreadable = () => ({
          ref,
          data: null,
          ...lastData.has(key) ? { last: lastData.get(key) } : {},
          error: "unreadable",
          ...lastOk.has(key) || offline?.lastOkAt ? { lastOkAt: lastOk.get(key) ?? offline?.lastOkAt } : {}
        });
        if (offline || failed("bot " + key)) return unreadable();
        const at = host.args;
        const name = `--bot=${bot.name}`;
        let skipped = false;
        const soft = (p, fallback, what) => within(p, deadline).catch((error) => {
          log(`overview: ${what} of ${bot.name} failed: ${reason(error)}`);
          return fallback;
        });
        try {
          const [items, chats3, work, agents] = await Promise.all([
            // The items are the part that must be read: without them there is no board to show.
            within(
              pages(
                read,
                ["bot", "item", "list", name, "--limit=100", ...at],
                MAX_OPEN_PAGES,
                () => false,
                ITEMS_TTL,
                (e) => {
                  skipped = true;
                  log(`overview: an item of ${bot.name} was left out: ${reason(e)}`);
                }
              ),
              deadline
            ),
            soft(read(["bot", "chats", name, ...at], SLOW_TTL).then(chatInfos), [], "chats"),
            soft(read(["bot", "work", "list", name, ...at], SLOW_TTL).then(workList), /* @__PURE__ */ new Map(), "work list"),
            ps.get(host.key)
          ]);
          lastOk.set(key, Date.now());
          const before = lastPs.get(host.key);
          const live = agents ?? before?.value ?? { agents: [], truncated: false };
          const counts = Object.fromEntries(
            COUNTS.flatMap((k) => items.counts?.[k] !== void 0 ? [[k, items.counts[k]]] : [])
          );
          const data = {
            tasks: items.tasks,
            chats: chats3,
            work,
            agents: live.agents,
            truncated: live.truncated,
            more: items.more,
            skipped,
            counts,
            ...agents ? {} : { live: { ok: false, ...before ? { lastOkAt: before.at } : {} } }
          };
          lastData.set(key, data);
          return { ref, data };
        } catch (error) {
          fail("bot " + key);
          log(`overview: reading ${bot.name} failed: ${reason(error)}`);
          return unreadable();
        }
      })
    );
    let others = 0;
    for (const [key, p] of ps) others += (await p ?? lastPs.get(key)?.value)?.agents.filter((a) => !a.bot).length ?? 0;
    return buildOverview(inputs, others, Date.now());
  }
  return (found) => {
    const key = JSON.stringify(found.map((f) => [f.host.key, f.bot.id, !!f.offline]));
    if (shared && shared.key === key && Date.now() - shared.at < SHARE_MS) return shared.value;
    const value = compute(found);
    shared = { at: Date.now(), key, value };
    value.catch(() => shared = null);
    return value;
  };
}
function finishOverview(content, o) {
  const rev = (0, import_node_crypto.createHash)("sha1").update(JSON.stringify(content)).digest("hex");
  const base = {
    version: o.version,
    rev,
    at: o.now ?? Date.now(),
    answers: o.answers,
    ...o.poll ? { poll: o.poll } : {},
    ...o.dataAt ? { dataAt: o.dataAt } : {}
  };
  return o.since && o.since === rev ? { ...base, bots: [], others: 0, unchanged: true } : { ...base, ...content };
}

// src/server/http.ts
var PublicError = class extends Error {
};
var local = new import_node_net.BlockList();
for (const [net, bits] of [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["169.254.0.0", 16],
  // Tailscale and other carrier-grade NAT addresses.
  ["100.64.0.0", 10]
])
  local.addSubnet(net, bits, "ipv4");
local.addAddress("::1", "ipv6");
local.addSubnet("fc00::", 7, "ipv6");
local.addSubnet("fe80::", 10, "ipv6");
function isPrivateAddress(address) {
  const plain = address.replace(/^::ffff:/i, "").split("%")[0];
  const family = (0, import_node_net.isIP)(plain);
  return family !== 0 && local.check(plain, family === 4 ? "ipv4" : "ipv6");
}
function machineAddresses() {
  return Object.values((0, import_node_os2.networkInterfaces)()).flatMap((list) => list ?? []).filter((a) => !a.internal && a.family === "IPv4" && !a.address.startsWith("169.254.")).map((a) => a.address);
}
function allowedHost(header, port, extra) {
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(header ?? "");
  if (!match || Number(match[2] ?? 80) !== port) return false;
  const name = match[1].replace(/^\[|\]$/g, "").toLowerCase();
  const own = (0, import_node_os2.hostname)().toLowerCase().replace(/\.local$/, "");
  return ["localhost", "127.0.0.1", "::1", own, own + ".local", ...machineAddresses(), ...extra].map((h) => h.toLowerCase()).includes(name);
}
var proofOf = (key, nonce, instance) => (0, import_node_crypto2.createHmac)("sha256", key).update(`${nonce}.${instance}`).digest("hex");
function authorized(request2, key) {
  if (!key) return false;
  const given = Buffer.from(request2.headers.authorization ?? "");
  const wanted = Buffer.from("Bearer " + key);
  return given.length === wanted.length && (0, import_node_crypto2.timingSafeEqual)(given, wanted);
}
function scriptHash(page) {
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)];
  if (scripts.length !== 1) return null;
  return `'sha256-${(0, import_node_crypto2.createHash)("sha256").update(scripts[0][1]).digest("base64")}'`;
}
var policy = (script) => `default-src 'none'; script-src ${script ?? "'none'"}; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
function send(request2, response, status2, type, body, csp) {
  const zip = body.length > 1024 && /\bgzip\b/.test(String(request2.headers["accept-encoding"] ?? ""));
  const out = zip ? (0, import_node_zlib.gzipSync)(body) : Buffer.from(body);
  response.writeHead(status2, {
    "content-type": type,
    "content-length": out.length,
    ...zip ? { "content-encoding": "gzip" } : {},
    "cache-control": "no-store",
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer"
  });
  response.end(request2.method === "HEAD" ? void 0 : out);
}
function handler(o) {
  const csp = policy(scriptHash(o.page));
  const json = (request2, response, status2, value) => send(
    request2,
    response,
    status2,
    "application/json; charset=utf-8",
    JSON.stringify({ ...value, version: o.version }),
    csp
  );
  return async (request2, response) => {
    const refuse = (status2, error) => json(request2, response, status2, { error });
    let path = "?";
    try {
      const config = o.config();
      const { hosts, allowPublic } = config;
      if (!allowPublic && !isPrivateAddress(request2.socket.remoteAddress ?? ""))
        return refuse(403, "This board does not serve public internet addresses.");
      if (!allowedHost(request2.headers.host, o.port(), hosts)) return refuse(403, "Unknown host name.");
      const origin = request2.headers.origin;
      const reads = request2.method === "GET" || request2.method === "HEAD";
      const own = `http://${request2.headers.host}`;
      if (reads ? origin !== void 0 && origin !== own : origin !== own) return refuse(403, "Cross-origin request.");
      if (!reads) {
        response.setHeader("allow", "GET, HEAD");
        return refuse(405, "The board only reads.");
      }
      let url;
      try {
        url = new URL(request2.url ?? "/", "http://board");
      } catch {
        return refuse(400, "Bad request.");
      }
      path = url.pathname;
      if (url.pathname === "/") return send(request2, response, 200, "text/html; charset=utf-8", o.page, csp);
      const key = o.key();
      if (url.pathname === "/ping") {
        const nonce = url.searchParams.get("c") ?? "";
        if (!key || !/^[a-f0-9]{16,64}$/.test(nonce)) return refuse(400, "Bad request.");
        return json(request2, response, 200, { instance: o.instance, proof: proofOf(key, nonce, o.instance) });
      }
      if (!authorized(request2, key))
        return refuse(401, "This link has no valid key. Open the board with the Kanban button in Orca.");
      if (url.pathname === "/api/bots")
        return json(request2, response, 200, { bots: await o.data.bots() });
      if (url.pathname === "/api/session")
        return json(request2, response, 200, { scopes: ["read"], answers: { mode: "off", why: "read_only" } });
      if (url.pathname === "/api/overview") {
        const demo = url.searchParams.get("demo") === "1";
        const answers = { mode: "off", why: demo ? "demo" : "unsupported" };
        const read = demo ? demoOverview() : await o.data.overview();
        const content = allowPublic || config.activityText === false ? withoutActivityText(read) : read;
        return json(request2, response, 200, finishOverview(content, {
          version: o.version,
          answers,
          since: url.searchParams.get("since"),
          poll: liveSeconds(config.liveSeconds)
        }));
      }
      if (url.pathname === "/api/board") {
        const botId = url.searchParams.get("bot") ?? "";
        const wanted = url.searchParams.get("range");
        const range = wanted === "week" || wanted === "all" ? wanted : "today";
        let snapshot;
        if (url.searchParams.get("demo") === "1") {
          const bot = (await o.data.bots()).find((b) => b.id === botId);
          if (!bot) return refuse(404, "No such bot on this server.");
          snapshot = { ...demoBoard(bot.id, bot.name), range };
        } else snapshot = await o.data.snapshot(botId, range, url.searchParams.get("fresh") === "1");
        const rev = (0, import_node_crypto2.createHash)("sha1").update(JSON.stringify({ ...snapshot, fetchedAt: 0 })).digest("hex");
        return json(request2, response, 200, { rev, snapshot });
      }
      return refuse(404, "Not found.");
    } catch (error) {
      if (error instanceof PublicError) return refuse(502, error.message);
      const why = error instanceof Error ? error.stack ?? `${error.name}: ${error.message}` : String(error);
      o.log?.(`http: ${request2.method} ${path} failed: ${why}`);
      return refuse(502, "The board server could not read Orca. Its log on that computer says why.");
    }
  };
}

// src/server/serve.ts
var import_node_crypto3 = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_node_http = require("node:http");
var import_node_path3 = require("node:path");

// src/server/data.ts
var SNAPSHOT_TTL = 1e4;
function boardData(run, label2, log) {
  const read = memo(run);
  const overview = overviewReader(read, log);
  const snapshots = /* @__PURE__ */ new Map();
  async function own() {
    try {
      return roster(await read(["bot", "list"], 3e4)).filter((b) => !b.server);
    } catch (error) {
      if (error instanceof CliError && error.code === UNAVAILABLE) throw new PublicError(error.message, { cause: error });
      log(`data: orca bot list failed: ${error instanceof Error ? error.message : "error"}`);
      throw new PublicError(`Orca on ${label2()} did not answer. Check that Orca is running there, then refresh.`, {
        cause: error
      });
    }
  }
  return {
    async overview() {
      const here = { key: "local", label: label2(), args: [] };
      return overview((await own()).map((bot) => ({ bot, host: here })));
    },
    async bots() {
      return (await own()).map((b) => ({ id: b.id, name: b.name }));
    },
    async snapshot(botId, range, fresh) {
      const key = `${botId} ${range}`;
      const hit = snapshots.get(key);
      if (hit && !fresh && Date.now() - hit.at < SNAPSHOT_TTL) return hit.value;
      const value = (async () => {
        const bot = (await own()).find((b) => b.id === botId);
        if (!bot) throw new PublicError("This bot is no longer on this server. Pick another one at the top of the page.");
        const found = { bot, host: { key: "local", label: label2(), args: [] } };
        const snapshot = await readBot(read, found, range, log);
        return { ...snapshot, range };
      })();
      snapshots.set(key, { at: Date.now(), value });
      value.catch(() => snapshots.delete(key));
      return value;
    }
  };
}

// src/server/serve.ts
var paths = (dir) => ({
  key: (0, import_node_path3.join)(dir, "key"),
  config: (0, import_node_path3.join)(dir, "config.json"),
  state: (0, import_node_path3.join)(dir, "state.json"),
  log: (0, import_node_path3.join)(dir, "server.log"),
  lock: (0, import_node_path3.join)(dir, "lock")
});
function readJson(path) {
  try {
    return JSON.parse((0, import_node_fs2.readFileSync)(path, "utf8"));
  } catch {
    return null;
  }
}
function writeJson(path, value) {
  (0, import_node_fs2.writeFileSync)(path + ".tmp", JSON.stringify(value), { mode: 384 });
  (0, import_node_fs2.renameSync)(path + ".tmp", path);
}
function readKey(dir) {
  try {
    return (0, import_node_fs2.readFileSync)(paths(dir).key, "utf8").trim() || null;
  } catch {
    return null;
  }
}
async function serve(dir, version, instance, page) {
  const file = paths(dir);
  const config = () => readJson(file.config);
  const first = config();
  if (!first) throw Error("No config.json in " + dir);
  const log = (line) => process.stdout.write(`${(/* @__PURE__ */ new Date()).toISOString()} ${line}
`);
  const data = boardData(
    runner(() => config()?.orca ?? first.orca, log, serverOrca()),
    () => config()?.label ?? first.label,
    log
  );
  let port = 0;
  const server = (0, import_node_http.createServer)();
  const handle = handler({
    page,
    instance,
    version,
    port: () => port,
    key: () => readKey(dir),
    config: () => config() ?? first,
    data,
    log
  });
  server.on("request", (request2, response) => {
    handle(request2, response).catch((error) => {
      log(`http: a request failed: ${error instanceof Error ? error.message : String(error)}`);
      if (!response.headersSent) response.writeHead(500).end();
      else response.destroy();
    });
  });
  for (let i = 0; ; i++) {
    const candidate = first.port + i;
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(candidate, "0.0.0.0", () => {
          server.off("error", reject);
          resolve();
        });
      });
      port = candidate;
      break;
    } catch (error) {
      const code = error.code;
      if (code !== "EADDRINUSE" && code !== "EACCES" || i >= PORT_TRIES) throw error;
    }
  }
  writeJson(file.state, { port, pid: process.pid, instance, version });
  log(`Kanban for Bot ${version} listening on 0.0.0.0:${port}`);
  return server;
}
var newId = () => (0, import_node_crypto3.randomBytes)(12).toString("hex");

// src/server/ensure.ts
var START_TIMEOUT = 15e3;
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function alive(dir, state) {
  const key = readKey(dir);
  if (!key) return Promise.resolve(false);
  const nonce = (0, import_node_crypto4.randomBytes)(16).toString("hex");
  return new Promise((resolve) => {
    const asked = (0, import_node_http2.request)(
      { host: "127.0.0.1", port: state.port, path: `/ping?c=${nonce}`, timeout: 3e3 },
      (response) => {
        let body = "";
        response.on("data", (part) => body += String(part));
        response.on("end", () => {
          try {
            const reply = JSON.parse(body);
            resolve(reply.proof === proofOf(key, nonce, state.instance));
          } catch {
            resolve(false);
          }
        });
      }
    );
    asked.on("timeout", () => asked.destroy());
    asked.on("error", () => resolve(false));
    asked.end();
  });
}
function isOurServer(pid, script) {
  try {
    const line = (0, import_node_child_process2.execFileSync)("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 3e3 });
    return line.includes(script) && /\sserve\s/.test(line);
  } catch {
    return false;
  }
}
var endProcess = (pid) => {
  try {
    process.kill(pid);
  } catch {
  }
};
async function locked(dir, body) {
  const lock = paths(dir).lock;
  const until = Date.now() + START_TIMEOUT + 5e3;
  for (; ; ) {
    try {
      (0, import_node_fs3.mkdirSync)(lock);
      break;
    } catch (error) {
      if (Date.now() > until) throw Error(`Another start is stuck. Delete ${lock} and try again.`, { cause: error });
      try {
        if (Date.now() - (0, import_node_fs3.statSync)(lock).mtimeMs > START_TIMEOUT * 2) (0, import_node_fs3.rmSync)(lock, { recursive: true, force: true });
      } catch {
      }
      await sleep(200);
    }
  }
  try {
    return await body();
  } finally {
    (0, import_node_fs3.rmSync)(lock, { recursive: true, force: true });
  }
}
function serverEnv(env) {
  const drop = /^ORCA_(AGENT|BOT|TERMINAL|PANE|TAB|WORKTREE|WORKSPACE|PROJECT|STRUCTURED|ENVIRONMENT|PAIRING|REMOTE|CLI_COMMAND)/;
  return Object.fromEntries(Object.entries(env).filter(([name]) => !drop.test(name)));
}
function createFile(file) {
  try {
    (0, import_node_fs3.writeFileSync)(file.path, file.content, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST")
      throw Error(`Could not create ${file.path}: ${error.message}`, { cause: error });
  }
}
function seal(publicKey, secret) {
  const key = (0, import_node_crypto4.createPublicKey)({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  const sealed = (0, import_node_crypto4.publicEncrypt)({ key, padding: import_node_crypto4.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, secret);
  return sealed.toString("base64");
}
async function ensure(req, ctx) {
  if (req.file) createFile(req.file);
  if (req.action === "file") return { ok: true };
  const { dir } = ctx;
  const file = paths(dir);
  (0, import_node_fs3.mkdirSync)(dir, { recursive: true, mode: 448 });
  (0, import_node_fs3.chmodSync)(dir, 448);
  return locked(dir, async () => {
    const state = readJson(file.state);
    if (req.action === "serve") {
      if (!readKey(dir)) (0, import_node_fs3.writeFileSync)(file.key, (0, import_node_crypto4.randomBytes)(32).toString("base64url") + "\n", { mode: 384 });
      (0, import_node_fs3.chmodSync)(file.key, 384);
    }
    const running = state !== null && await alive(dir, state);
    const leftover = state !== null && !running && isOurServer(state.pid, ctx.script);
    if (req.action === "stop") {
      if (running || leftover) endProcess(state.pid);
      (0, import_node_fs3.rmSync)(file.state, { force: true });
      return { ok: true };
    }
    const before = readJson(file.config);
    const env = { ...serverEnv(ctx.env), ELECTRON_RUN_AS_NODE: "1" };
    let orca;
    try {
      orca = await workingOrca(ctx.env.ORCA_CLI_COMMAND ?? "", env, before?.orca);
    } catch (error) {
      return { ok: false, error: error.message };
    }
    writeJson(file.config, {
      orca,
      // The port that worked last time keeps old bookmarks working.
      port: state?.port ?? req.port,
      label: req.label,
      // Replaced at each start: a name the owner no longer uses must not stay allowed.
      hosts: [...new Set(req.hosts)].slice(0, 10),
      allowPublic: req.allowPublic,
      liveSeconds: req.liveSeconds,
      activityText: req.activityText
    });
    let current = state;
    let started = false;
    if (!running || state.version !== req.version) {
      if (running || leftover) {
        endProcess(state.pid);
        await sleep(300);
      }
      const instance = newId();
      const log = (0, import_node_fs3.openSync)(file.log, "w", 384);
      const child = (0, import_node_child_process2.spawn)(ctx.execPath, [ctx.script, "serve", dir, req.version, instance], {
        detached: true,
        stdio: ["ignore", log, log],
        env,
        cwd: dir
      });
      child.unref();
      (0, import_node_fs3.closeSync)(log);
      const until = Date.now() + (ctx.startTimeoutMs ?? START_TIMEOUT);
      current = null;
      while (Date.now() < until && child.exitCode === null) {
        const next = readJson(file.state);
        if (next?.instance === instance && await alive(dir, next)) {
          current = next;
          break;
        }
        await sleep(150);
      }
      if (!current) {
        if (child.pid) endProcess(child.pid);
        if (readJson(file.state)?.instance === instance) (0, import_node_fs3.rmSync)(file.state, { force: true });
        const tail = (0, import_node_fs3.readFileSync)(file.log, "utf8").trim().split("\n").slice(-3).join(" | ").slice(-600);
        return { ok: false, error: `The board server did not start. ${tail || "It wrote nothing to " + file.log}` };
      }
      started = true;
    }
    return {
      ok: true,
      server: {
        port: current.port,
        instance: current.instance,
        sealedKey: seal(req.publicKey, readKey(dir)),
        addresses: machineAddresses(),
        started
      }
    };
  });
}

// src/server/main.ts
async function main(argv) {
  const [command, ...args] = argv;
  if (command === "serve") {
    await serve(args[0], args[1], args[2], '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Kanban for Bot</title>\n<!-- Built by scripts/build-editor.mjs from ui/. Do not edit; run pnpm build. -->\n<link rel="icon" href="data:,">\n<style>\n@font-face {\nfont-family: \'Geist\';\nsrc: url(data:font/woff2;base64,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) format(\'woff2\');\nfont-weight: 100 900;\nfont-display: swap;\n}\n[hidden] {\ndisplay: none !important;\n}\n:root {\ncolor-scheme: dark;\n--bg: var(--orca-background, #0e1013);\n--lane: #14171b;\n--card: var(--orca-card, #1b1f25);\n--card-hover: #222730;\n--raise: #262c35;\n--line: var(--orca-border, #2a303a);\n--fg: var(--orca-foreground, #e7eaee);\n--dim: var(--orca-muted-foreground, #9aa3af);\n--faint: #6b7480;\n--accent: #8b8cf8;\n--needs: #f2b34b;\n--run: #55c2a2;\n--wait: #8f9bf0;\n--plan: #9aa3af;\n--done: #55c2a2;\n--bad: #ef7d6d;\n--needs-soft: #f2b34b1f;\n--run-soft: #55c2a21f;\n--wait-soft: #8f9bf01f;\n--bad-soft: #ef7d6d1c;\n--shadow: 0 18px 50px #000000a6;\n--sans: \'Geist\', var(--orca-font-sans, system-ui), -apple-system, \'Segoe UI\', sans-serif;\n--mono: var(--orca-font-mono, ui-monospace), \'SF Mono\', Menlo, monospace;\n--r: 8px;\n}\nhtml.light {\ncolor-scheme: light;\n--bg: var(--orca-background, #f3f4f6);\n--lane: #e9ebee;\n--card: var(--orca-card, #fff);\n--card-hover: #fff;\n--raise: #f3f4f6;\n--line: var(--orca-border, #d6dae0);\n--fg: var(--orca-foreground, #171a1f);\n--dim: var(--orca-muted-foreground, #555e6b);\n--faint: #7d8693;\n--accent: #4f50c4;\n--needs: #a66a00;\n--run: #107a5c;\n--wait: #4350c4;\n--plan: #555e6b;\n--done: #107a5c;\n--bad: #c0392b;\n--needs-soft: #a66a001c;\n--run-soft: #107a5c1c;\n--wait-soft: #4350c41c;\n--bad-soft: #c0392b14;\n--shadow: 0 18px 50px #1b20302e;\n}\n* {\nbox-sizing: border-box;\n}\nhtml,\nbody {\nmargin: 0;\nheight: 100%;\nbackground: var(--bg);\ncolor: var(--fg);\nfont: 13px/1.4 var(--sans);\n}\nbutton {\nfont: inherit;\ncolor: inherit;\ncursor: pointer;\n}\n.icon {\nwidth: 14px;\nheight: 14px;\nflex: none;\nfill: none;\nstroke: currentColor;\nstroke-width: 2;\nstroke-linecap: round;\nstroke-linejoin: round;\n}\n.icon.small {\nwidth: 12px;\nheight: 12px;\n}\n.muted {\ncolor: var(--dim);\n}\n#app,\n.app {\nheight: 100%;\n}\n.app {\ndisplay: flex;\nflex-direction: column;\nposition: relative;\noverflow: hidden;\n}\n.top {\npadding: 10px 14px 8px;\nborder-bottom: 1px solid var(--line);\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.top-row {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\nflex-wrap: wrap;\nmin-width: 0;\n}\n.bot {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmin-width: 0;\n}\n.avatar {\nwidth: 24px;\nheight: 24px;\nborder-radius: 6px;\ndisplay: grid;\nplace-items: center;\nbackground: linear-gradient(135deg, var(--accent), var(--run));\ncolor: #fff;\nfont-weight: 700;\nfont-size: 12px;\n}\n.bot-name {\nfont-weight: 650;\nfont-size: 15px;\n}\n.host {\ncolor: var(--dim);\nfont-size: 12px;\npadding: 1px 6px;\nborder: 1px solid var(--line);\nborder-radius: 999px;\n}\n.demo-tag {\nfont-size: 11px;\ncolor: var(--wait);\nbackground: var(--wait-soft);\nborder-radius: 999px;\npadding: 2px 8px;\n}\n.spacer {\nflex: 1;\n}\n.needs-banner {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid color-mix(in srgb, var(--needs) 50%, transparent);\nbackground: var(--needs-soft);\ncolor: var(--needs);\nborder-radius: 999px;\npadding: 3px 10px;\nfont-weight: 600;\n}\n.segmented {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\nbackground: var(--lane);\nborder: 1px solid var(--line);\nborder-radius: 8px;\npadding: 2px;\n}\n.seg-label {\ncolor: var(--dim);\nfont-size: 12px;\npadding: 0 6px;\n}\n.seg {\nborder: 0;\nbackground: transparent;\nborder-radius: 6px;\npadding: 3px 8px;\ncolor: var(--dim);\n}\n.seg[aria-pressed=\'true\'] {\nbackground: var(--card);\ncolor: var(--fg);\nbox-shadow: 0 1px 2px #0003;\n}\n.icon-btn {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: transparent;\nborder-radius: 8px;\npadding: 4px 7px;\ncolor: var(--dim);\n}\n.icon-btn:hover {\ncolor: var(--fg);\nbackground: var(--raise);\n}\n.fetched {\nfont-size: 12px;\n}\n.chips {\ndisplay: flex;\ngap: 6px;\noverflow-x: auto;\npadding-bottom: 2px;\nscrollbar-width: thin;\n}\n.chip {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: var(--card);\nborder-radius: 999px;\npadding: 4px 10px;\nwhite-space: nowrap;\ncolor: var(--dim);\nmax-width: 280px;\n}\n.chip:hover {\ncolor: var(--fg);\n}\n.chip[aria-pressed=\'true\'] {\ncolor: var(--fg);\nborder-color: var(--accent);\nbackground: color-mix(in srgb, var(--accent) 14%, var(--card));\n}\n.chip-title {\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.chip-count {\nfont-variant-numeric: tabular-nums;\ncolor: var(--faint);\n}\n.chip-needs {\nbackground: var(--needs);\ncolor: #14171b;\nborder-radius: 999px;\nfont-size: 11px;\nfont-weight: 700;\npadding: 0 6px;\n}\n.warning {\ndisplay: flex;\ngap: 6px;\nalign-items: center;\ncolor: var(--needs);\nfont-size: 12px;\n}\n.board {\nflex: 1;\ndisplay: grid;\ngrid-auto-flow: column;\ngrid-auto-columns: minmax(260px, 1fr);\ngap: 10px;\npadding: 10px 14px 14px;\noverflow-x: auto;\nmin-height: 0;\n}\n.column {\ndisplay: flex;\nflex-direction: column;\nmin-height: 0;\nbackground: var(--lane);\nborder-radius: 10px;\nborder: 1px solid color-mix(in srgb, var(--line) 60%, transparent);\n}\n.col-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding: 10px 12px 6px;\nfont-weight: 600;\n}\n.col-head .dot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: var(--plan);\n}\n.col-needs_you .dot {\nbackground: var(--needs);\nbox-shadow: 0 0 0 3px var(--needs-soft);\n}\n.col-in_progress .dot {\nbackground: var(--run);\n}\n.col-waiting .dot {\nbackground: var(--wait);\n}\n.col-closed .dot {\nbackground: var(--faint);\n}\n.col-count {\ncolor: var(--faint);\nfont-variant-numeric: tabular-nums;\nfont-weight: 500;\n}\n.col-body {\nflex: 1;\noverflow-y: auto;\npadding: 4px 8px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.empty {\ncolor: var(--faint);\ntext-align: center;\npadding: 18px 0;\nfont-size: 12px;\n}\n.more-closed {\nborder: 1px dashed var(--line);\nbackground: transparent;\ncolor: var(--dim);\nborder-radius: 8px;\npadding: 6px;\n}\n.card {\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-radius: var(--r);\npadding: 9px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\ncursor: pointer;\ntransition:\nborder-color 0.12s,\nbackground 0.12s;\n}\n.card:hover {\nbackground: var(--card-hover);\nborder-color: color-mix(in srgb, var(--accent) 35%, var(--line));\n}\n.card:focus-visible,\n.card.is-selected {\noutline: 2px solid var(--accent);\noutline-offset: -1px;\n}\n.card.status-needs_you {\nborder-left: 3px solid var(--needs);\n}\n.card.is-blocked {\nborder-left: 3px solid var(--bad);\n}\n.card.is-snoozed {\nopacity: 0.6;\n}\n.col-closed .card {\nopacity: 0.85;\n}\n.card-top {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-size: 12px;\ncolor: var(--dim);\nmin-width: 0;\n}\n.num {\nfont-family: var(--mono);\ncolor: var(--faint);\n}\n.chat-chip {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nmin-width: 0;\ncolor: var(--dim);\n}\n.chat-chip span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nmax-width: 150px;\n}\n.age {\nmargin-left: auto;\nwhite-space: nowrap;\ncolor: var(--faint);\n}\n.card-title {\nfont-weight: 560;\nline-height: 1.35;\ndisplay: -webkit-box;\n-webkit-line-clamp: 3;\n-webkit-box-orient: vertical;\noverflow: hidden;\n}\n.blocked-tag {\ndisplay: inline-flex;\nalign-self: flex-start;\nalign-items: center;\ngap: 4px;\ncolor: var(--bad);\nbackground: var(--bad-soft);\nborder-radius: 4px;\npadding: 1px 6px;\nfont-size: 11px;\nfont-weight: 650;\ntext-transform: uppercase;\nletter-spacing: 0.03em;\n}\n.blockers {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\n}\n.blocker {\ndisplay: flex;\ngap: 6px;\nalign-items: flex-start;\nfont-size: 12px;\ncolor: var(--dim);\n}\n.blocker .icon {\nmargin-top: 2px;\n}\n.blocker span {\noverflow: hidden;\ndisplay: -webkit-box;\n-webkit-line-clamp: 2;\n-webkit-box-orient: vertical;\n}\n.blocker-worker,\n.blocker-agent,\n.blocker-chat,\n.blocker-human,\n.blocker-gate {\ncolor: var(--bad);\n}\n.blocker-wait,\n.blocker-dependency {\ncolor: var(--wait);\n}\n.blocker-snooze {\ncolor: var(--faint);\n}\n.blocker.more {\ncolor: var(--faint);\npadding-left: 20px;\n}\n.question {\nbackground: var(--needs-soft);\nborder: 1px solid color-mix(in srgb, var(--needs) 35%, transparent);\nborder-radius: 6px;\npadding: 8px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.question-text {\nwhite-space: pre-wrap;\n}\n.clamp-4 {\ndisplay: -webkit-box;\n-webkit-line-clamp: 4;\n-webkit-box-orient: vertical;\noverflow: hidden;\n}\n.decision-q {\nfont-size: 12px;\ncolor: var(--dim);\nmargin-bottom: 3px;\n}\n.replies {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 4px;\n}\n.reply {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nborder: 1px solid color-mix(in srgb, var(--needs) 45%, var(--line));\nbackground: var(--card);\nborder-radius: 999px;\npadding: 2px 9px;\nfont-size: 12px;\n}\n.reply.recommended {\nborder-color: var(--needs);\nfont-weight: 600;\n}\n.reply .icon {\nwidth: 11px;\nheight: 11px;\ncolor: var(--needs);\n}\n.answer {\ndisplay: inline-flex;\nalign-self: flex-start;\nalign-items: center;\ngap: 6px;\nborder: 0;\nborder-radius: 6px;\npadding: 5px 10px;\nbackground: var(--needs);\ncolor: #14171b;\nfont-weight: 650;\n}\n.answer:hover {\nfilter: brightness(1.08);\n}\n.card-foot {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmin-height: 18px;\n}\n.card-foot:empty {\ndisplay: none;\n}\n.progress {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nborder: 1px solid var(--line);\nbackground: transparent;\nborder-radius: 999px;\npadding: 1px 8px 1px 5px;\nfont-size: 12px;\ncolor: var(--dim);\nfont-variant-numeric: tabular-nums;\n}\n.progress:hover {\ncolor: var(--fg);\nborder-color: var(--accent);\n}\n.progress-bad {\ncolor: var(--bad);\n}\n.progress-live {\ncolor: var(--run);\n}\n.made-by,\n.closed-tag {\ndisplay: inline-flex;\ngap: 4px;\nalign-items: center;\nfont-size: 12px;\ncolor: var(--faint);\n}\n.closed-tag.canceled {\ncolor: var(--faint);\ntext-decoration: line-through;\n}\n.glyph {\nwidth: 14px;\nheight: 14px;\nflex: none;\n}\n.glyph .ring {\nfill: none;\nstroke: var(--faint);\nstroke-width: 1.6;\n}\n.glyph .fill {\nfill: var(--faint);\n}\n.glyph .mark {\nfill: none;\nstroke: var(--card);\nstroke-width: 1.8;\nstroke-linecap: round;\nstroke-linejoin: round;\n}\n.glyph-working .ring {\nstroke: var(--run);\n}\n.glyph-working .fill {\nfill: var(--run);\n}\n.glyph-done .ring {\nstroke: var(--done);\n}\n.glyph-done .fill {\nfill: var(--done);\n}\n.glyph-failed .ring,\n.glyph-stopped .ring {\nstroke: var(--bad);\n}\n.glyph-failed .fill,\n.glyph-stopped .fill {\nfill: var(--bad);\n}\n.glyph-canceled .fill {\nfill: var(--faint);\n}\n.glyph-missing .ring,\n.glyph-unknown .ring {\nstroke-dasharray: 2 2;\n}\n.subissues {\ndisplay: flex;\nflex-direction: column;\nborder-top: 1px solid var(--line);\nmargin-top: 2px;\npadding-top: 4px;\n}\n.sub {\ndisplay: flex;\nalign-items: center;\ngap: 7px;\nborder: 0;\nbackground: transparent;\ntext-align: left;\npadding: 4px 2px;\nborder-radius: 5px;\nmin-width: 0;\n}\n.sub:hover {\nbackground: var(--raise);\n}\n.sub-title {\nflex: 1;\nmin-width: 0;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nfont-size: 12.5px;\n}\n.sub-kids {\ndisplay: inline-flex;\ngap: 2px;\nalign-items: center;\ncolor: var(--faint);\nfont-size: 11px;\n}\n.sub-age {\ncolor: var(--faint);\nfont-size: 11px;\nwhite-space: nowrap;\n}\n.sub-empty {\ncolor: var(--faint);\nfont-size: 12px;\npadding: 4px;\n}\n.ws {\npadding-left: calc(var(--depth) * 14px);\n}\n.ws-row {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-size: 12.5px;\npadding: 2px 0;\n}\n.ws-name {\nfont-family: var(--mono);\nfont-size: 12px;\n}\n.agent-dot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: var(--faint);\n}\n.agent-working {\nbackground: var(--run);\n}\n.agent-blocked,\n.agent-waiting {\nbackground: var(--bad);\nbox-shadow: 0 0 0 3px var(--bad-soft);\n}\n.drawer {\nposition: absolute;\ntop: 0;\nright: 0;\nbottom: 0;\nwidth: min(460px, 92vw);\nbackground: var(--card);\nborder-left: 1px solid var(--line);\nbox-shadow: var(--shadow);\noverflow-y: auto;\npadding: 12px 16px 24px;\ndisplay: flex;\nflex-direction: column;\ngap: 10px;\nz-index: 5;\n}\n.d-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\n}\n.crumbs {\nflex: 1;\ndisplay: flex;\ngap: 6px;\nalign-items: center;\ncolor: var(--dim);\nfont-size: 12px;\nmin-width: 0;\noverflow: hidden;\nwhite-space: nowrap;\n}\n.crumbs .sep {\ncolor: var(--faint);\n}\n.d-parent {\ndisplay: flex;\nalign-items: center;\ngap: 4px;\nfont-size: 12px;\n}\n.parent-link {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: var(--raise);\nborder-radius: 6px;\npadding: 3px 8px;\nmin-width: 0;\nmax-width: 100%;\n}\n.parent-link span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.d-title-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\n}\n.d-title {\nmargin: 0;\nfont-size: 17px;\nline-height: 1.3;\n}\n.d-actions {\ndisplay: flex;\ngap: 8px;\n}\n.pill {\nfont-size: 11px;\nfont-weight: 650;\nborder-radius: 999px;\npadding: 2px 8px;\nbackground: var(--raise);\ncolor: var(--dim);\n}\n.pill.status-needs_you {\nbackground: var(--needs-soft);\ncolor: var(--needs);\n}\n.pill.status-in_progress,\n.pill.worker-working {\nbackground: var(--run-soft);\ncolor: var(--run);\n}\n.pill.status-waiting {\nbackground: var(--wait-soft);\ncolor: var(--wait);\n}\n.pill.status-done,\n.pill.worker-done {\nbackground: var(--run-soft);\ncolor: var(--done);\n}\n.pill.worker-failed,\n.pill.worker-stopped {\nbackground: var(--bad-soft);\ncolor: var(--bad);\n}\n.d-section h3 {\nmargin: 6px 0 6px;\nfont-size: 11px;\ntext-transform: uppercase;\nletter-spacing: 0.05em;\ncolor: var(--faint);\n}\n.d-text {\nmargin: 0;\nwhite-space: pre-wrap;\ncolor: var(--fg);\noverflow-wrap: anywhere;\n}\n.d-strong {\nmargin: 0 0 4px;\nfont-weight: 600;\n}\n.d-meta {\ncolor: var(--faint);\nfont-size: 11px;\nmargin-top: auto;\nfont-family: var(--mono);\noverflow-wrap: anywhere;\n}\n.bar {\nheight: 4px;\nbackground: var(--raise);\nborder-radius: 4px;\noverflow: hidden;\nmargin-bottom: 6px;\n}\n.bar span {\ndisplay: block;\nheight: 100%;\nbackground: var(--done);\n}\n.links {\nlist-style: none;\nmargin: 0;\npadding: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\n}\n.links li {\ndisplay: flex;\ngap: 6px;\nalign-items: center;\nfont-size: 12.5px;\noverflow-wrap: anywhere;\n}\n.message {\nheight: 100%;\ndisplay: grid;\nplace-content: center;\ntext-align: center;\ngap: 10px;\ncolor: var(--dim);\npadding: 24px;\n}\n.message.failure {\nmax-width: 640px;\nmargin: 0 auto;\njustify-items: center;\n}\n.message.failure strong {\ncolor: var(--bad);\nfont-size: 15px;\n}\n.message.failure p {\ncolor: var(--fg);\noverflow-wrap: anywhere;\n}\n.message.failure .hint {\ncolor: var(--dim);\nfont-family: var(--mono);\nfont-size: 12px;\n}\n.toast {\nposition: fixed;\nbottom: 14px;\nleft: 50%;\ntransform: translateX(-50%);\nbackground: var(--raise);\ncolor: var(--fg);\nborder: 1px solid var(--line);\nborder-radius: 8px;\npadding: 8px 12px;\nbox-shadow: var(--shadow);\nz-index: 10;\nmax-width: 90vw;\n}\n@media (max-width: 720px) {\n.board {\ngrid-auto-flow: row;\ngrid-auto-columns: auto;\noverflow-y: auto;\n}\n.column {\nmin-height: auto;\n}\n.col-body {\noverflow: visible;\n}\n}\n.bot-picker {\nfont: 650 15px var(--sans);\ncolor: var(--fg);\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-radius: var(--r);\npadding: 3px 8px;\nmax-width: 60vw;\n}\n.offline {\nposition: fixed;\nleft: 50%;\nbottom: 16px;\ntransform: translateX(-50%);\nwidth: max-content;\nmax-width: calc(100vw - 32px);\nbackground: var(--card);\nborder: 1px solid var(--bad);\ncolor: var(--fg);\nborder-radius: var(--r);\npadding: 10px 14px;\nbox-shadow: var(--shadow);\nz-index: 30;\n}\n.viewbar {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\npadding: 10px 16px;\nborder-bottom: 1px solid var(--line);\nflex-wrap: wrap;\n}\n.spacer {\nflex: 1;\nmin-width: 4px;\n}\n.vtabs {\ndisplay: inline-flex;\ngap: 2px;\npadding: 3px;\nbackground: var(--lane);\nborder: 1px solid var(--line);\nborder-radius: 10px;\n}\n.vtab {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 0;\nbackground: transparent;\ncolor: var(--dim);\npadding: 5px 12px;\nborder-radius: 7px;\nfont-weight: 600;\nmin-height: 30px;\n}\n.vtab[aria-selected=\'true\'] {\nbackground: var(--raise);\ncolor: var(--fg);\n}\n.vtab-count {\nbackground: var(--needs);\ncolor: #14171b;\nborder-radius: 999px;\nfont-size: 11px;\nfont-weight: 700;\npadding: 0 6px;\n}\n.live {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\ncolor: var(--dim);\nfont-size: 12px;\n}\n.cdot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: var(--run);\nflex: none;\n}\n.live.bad .cdot {\nbackground: var(--bad);\n}\n.cdot-needs {\nbackground: var(--needs);\n}\n.banner {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\nflex-wrap: wrap;\nmargin: 10px 16px 0;\npadding: 8px 12px;\nborder: 1px solid var(--bad);\nbackground: var(--bad-soft);\nborder-radius: var(--r);\n}\n.view-board {\nposition: relative;\nflex: 1;\nmin-height: 0;\n}\n#app {\ndisplay: flex;\nflex-direction: column;\nheight: 100%;\n}\n.view-agents {\nflex: 1;\nmin-height: 0;\noverflow-y: auto;\n}\n.agents-page {\npadding: 10px 16px 24px;\n}\n.agents-page .chips {\nmargin-bottom: 12px;\n}\n.cols {\ndisplay: grid;\ngrid-template-columns: minmax(0, 1fr) 400px;\ngap: 18px;\nalign-items: start;\n}\n.agents-page.no-needs .cols {\ngrid-template-columns: minmax(0, 1fr);\n}\n.agents-page.no-needs .col-needs {\ndisplay: none;\n}\n.agents-page .ap-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding: 4px 2px 8px;\n}\n.agents-page .ap-note {\ncolor: var(--dim);\nfont-size: 12px;\n}\n.agents-page .count {\ncolor: var(--dim);\n}\n.blocks,\n.cards {\ndisplay: flex;\nflex-direction: column;\ngap: 12px;\n}\n.agent-bot {\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-radius: 10px;\noverflow: hidden;\n}\n.ab-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding: 8px 12px;\nflex-wrap: wrap;\n}\n.ab-name {\nfont-size: 14px;\n}\n.ab-counts {\ncolor: var(--dim);\n}\n.ab-counts.has-needs {\ncolor: var(--needs);\n}\n.avatar {\nbackground: hsl(var(--hue, 250) 55% 50%);\n}\n.tag {\nborder: 1px solid var(--line);\nborder-radius: 5px;\npadding: 0 6px;\nfont: 12px var(--mono);\ncolor: var(--dim);\nbackground: var(--lane);\n}\n.ab-paused {\ncolor: var(--needs);\nborder-color: var(--needs);\n}\n.ab-error {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\npadding: 8px 12px;\ncolor: var(--bad);\nborder-top: 1px solid var(--line);\n}\n.arow {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\npadding: 8px 12px;\nborder-top: 1px solid var(--line);\nborder-left: 3px solid transparent;\n}\n.arow.indent {\npadding-left: 32px;\n}\n.arow.s-needs_you,\n.arow.s-needs_orca {\nborder-left-color: var(--needs);\n}\n.arow.s-failed,\n.arow.s-interrupted,\n.arow.s-never_started {\nborder-left-color: var(--bad);\n}\n.l1,\n.l2 {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmin-width: 0;\n}\n.l2 {\npadding-left: 22px;\ncolor: var(--dim);\n}\n.l1 .icon,\n.l1 .glyph {\nwidth: 14px;\nheight: 14px;\nflex: none;\n}\n.kind {\ncolor: var(--dim);\n}\n.a-title {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nmin-width: 0;\n}\n.a-word {\nfont-weight: 650;\nwhite-space: nowrap;\n}\n.a-when {\ncolor: var(--dim);\nwhite-space: nowrap;\n}\n.s-needs_you .a-word,\n.s-needs_orca .a-word,\n.g-needs {\ncolor: var(--needs);\n}\n.s-working .a-word {\ncolor: var(--run);\n}\n.s-watching .a-word,\n.s-waiting .a-word,\n.g-wait {\ncolor: var(--wait);\n}\n.s-failed .a-word,\n.s-interrupted .a-word,\n.s-never_started .a-word,\n.g-bad {\ncolor: var(--bad);\n}\n.a-num {\nfont-variant-numeric: tabular-nums;\ncolor: var(--faint);\n}\n.a-detail {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nmin-width: 0;\n}\n.tool {\nfont: 12px var(--mono);\nbackground: var(--lane);\nborder: 1px solid var(--line);\nborder-radius: 4px;\npadding: 0 5px;\n}\n.tool-input {\nfont: 12px var(--mono);\n}\n.earlier,\n.more,\n.others {\nmargin: 0;\npadding: 8px 12px;\ncolor: var(--dim);\nborder-top: 1px solid var(--line);\n}\n.others {\nborder: 0;\n}\n.ghost,\n.ans-pill,\n.link {\nfont: inherit;\ncursor: pointer;\n}\n.ghost {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nbackground: transparent;\nborder: 1px solid var(--line);\nborder-radius: 7px;\npadding: 4px 10px;\ncolor: var(--fg);\nmin-height: 30px;\n}\n.ghost:hover {\nbackground: var(--raise);\n}\n.ans-pill {\nborder: 1px solid var(--needs);\ncolor: var(--needs);\nbackground: transparent;\nborder-radius: 999px;\npadding: 1px 12px;\nfont-weight: 650;\n}\n.link {\nbackground: none;\nborder: 0;\npadding: 0;\ncolor: var(--accent);\ntext-decoration: underline;\n}\n.need {\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-left: 3px solid var(--needs);\nborder-radius: 10px;\npadding: 10px 12px;\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\nscroll-margin: 12px;\n}\n.need:focus {\noutline: 2px solid var(--accent);\noutline-offset: 2px;\n}\n.need-top {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nflex-wrap: wrap;\n}\n.need-top .avatar {\nwidth: 22px;\nheight: 22px;\n}\n.need-num,\n.need-chat {\ncolor: var(--dim);\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\n}\n.need-wait {\nmargin-left: auto;\ncolor: var(--dim);\n}\n.need-title {\nmargin: 0;\nfont-size: 15px;\noverflow-wrap: anywhere;\n}\n.need-bot,\n.need-chat,\n.ab-name {\noverflow-wrap: anywhere;\nmin-width: 0;\n}\n.need-gist {\ndisplay: none;\nmargin: 0;\ncolor: var(--dim);\noverflow-wrap: anywhere;\n}\n.q-box {\nborder: 1px solid var(--line);\nbackground: var(--needs-soft);\nborder-radius: 8px;\npadding: 10px 12px;\ndisplay: flex;\nflex-direction: column;\ngap: 10px;\n}\n.q-box p {\nmargin: 0;\noverflow-wrap: anywhere;\n}\n.q-head {\nfont-size: 14px;\noverflow-wrap: anywhere;\n}\n.q-full summary {\ncursor: pointer;\ncolor: var(--dim);\nmin-height: 24px;\n}\n.q-text {\nmargin: 6px 0 0;\nwhite-space: pre-wrap;\noverflow-wrap: anywhere;\nfont: 12px/1.5 var(--sans);\nmax-height: 320px;\noverflow: auto;\n}\n.options {\nlist-style: none;\nmargin: 6px 0 0;\npadding: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.option {\ndisplay: flex;\ngap: 10px;\nalign-items: flex-start;\nborder-left: 2px solid var(--line);\npadding: 2px 0 2px 10px;\n}\n.option.recommended {\nborder-left-color: var(--needs);\n}\n.q-readonly {\ncolor: var(--dim);\nfont-size: 12px;\n}\n.opt-body {\ndisplay: flex;\nflex-direction: column;\nmin-width: 0;\nflex: 1;\n}\n.opt-label {\nfont-weight: 650;\noverflow-wrap: anywhere;\n}\n.opt-detail {\ncolor: var(--dim);\noverflow-wrap: anywhere;\n}\n.opt-rec {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\ncolor: var(--needs);\nfont-weight: 650;\nfont-size: 12px;\nwhite-space: nowrap;\n}\n.need-foot {\ndisplay: flex;\ngap: 8px;\nalign-items: center;\n}\n.need-toggle {\ndisplay: none;\n}\n.need .answer.primary {\npadding: 7px 14px;\n}\n.orca-only-list {\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.only-orca {\nmargin: 14px 2px 6px;\ncolor: var(--dim);\nfont-weight: 500;\n}\n.orca-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-left: 3px solid var(--needs);\nborder-radius: 10px;\npadding: 8px 12px;\n}\n.orca-text {\nflex: 1;\nmin-width: 0;\n}\n.orca-l1 {\noverflow-wrap: anywhere;\n}\n.orca-l2 {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.orca-l2 {\nfont: 12px var(--mono);\ncolor: var(--dim);\n}\n.empty-needs {\ncolor: var(--dim);\nmargin: 6px 2px;\n}\n.scrim {\ndisplay: none;\n}\n.agent-now {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\nborder: 1px solid var(--line);\nborder-radius: 8px;\npadding: 8px 10px;\n}\n.agent-now p {\nmargin: 0;\noverflow-wrap: anywhere;\n}\n@media (max-width: 1099px) {\n.cols {\ngrid-template-columns: minmax(0, 1fr);\n}\n.col-needs {\norder: -1;\n}\n}\n@media (max-width: 760px) {\n.agents-page {\npadding: 8px 10px 20px;\n}\n.need:not(.open) .need-answer,\n.need .q-box,\n.need .need-foot .answer {\ndisplay: none;\n}\n.need.open .q-box {\ndisplay: flex;\n}\n.need.open .need-foot .answer {\ndisplay: inline-flex;\n}\n.need:not(.open) .need-gist {\ndisplay: block;\n}\n.need.open .need-gist {\ndisplay: none;\n}\n.need-toggle .icon {\nmargin-left: 6px;\n}\n.need.open .need-toggle .icon {\ntransform: rotate(180deg);\n}\n.need-toggle {\ndisplay: inline-flex;\nmargin-left: auto;\nalign-items: center;\nborder: 1px solid var(--line);\nbackground: transparent;\nborder-radius: 7px;\npadding: 5px 12px;\nmin-height: 34px;\n}\n.need.open .need-toggle {\nmargin-left: 0;\n}\n.with-drawer .scrim {\ndisplay: block;\nposition: fixed;\ninset: 0;\nbackground: #000a;\nz-index: 4;\n}\n.drawer {\nposition: fixed;\ninset: 0 0 0 auto;\nwidth: 88%;\nz-index: 6;\n}\n}\n@media (max-width: 430px) {\n.viewbar {\npadding: 8px 10px;\n}\n.vtab,\n.ghost,\n.ans-pill,\n.need-toggle,\n.need .answer,\n.icon-btn,\n.q-full summary,\n.chip {\nmin-height: 44px;\n}\n.ans-pill {\npadding: 0 14px;\n}\n.bot-picker,\ninput,\ntextarea,\nselect {\nfont-size: 16px;\n}\n.link {\nmin-height: 44px;\ndisplay: inline-flex;\nalign-items: center;\n}\n.icon-btn {\nmin-width: 44px;\n}\n.viewbar .spacer {\nflex-basis: 100%;\nheight: 0;\n}\n.agents-page .chips {\noverflow-x: auto;\nflex-wrap: nowrap;\n}\n.l1 {\nflex-wrap: wrap;\n}\n.a-title {\nwhite-space: normal;\n}\n.a-detail {\nwhite-space: normal;\n}\n.orca-row {\nflex-wrap: wrap;\n}\n}\n@media (max-width: 340px) {\n.need-top,\n.ab-head {\ngap: 6px;\n}\n.opt-rec {\nwhite-space: normal;\n}\n}\n.opt-pick {\nall: unset;\nbox-sizing: border-box;\ndisplay: flex;\ngap: 10px;\nalign-items: flex-start;\nwidth: 100%;\ncursor: pointer;\nborder-radius: 6px;\npadding: 2px 6px;\nmargin: -2px -6px;\n}\n.opt-pick:hover:not(:disabled) {\nbackground: var(--raise);\n}\n.opt-pick:focus-visible {\noutline: 2px solid var(--accent);\noutline-offset: 1px;\n}\n.opt-pick::before {\ncontent: \'\';\nflex: none;\nwidth: 14px;\nheight: 14px;\nmargin-top: 3px;\nborder: 1.5px solid var(--faint);\nborder-radius: 50%;\n}\n.opt-pick[role=\'checkbox\']::before {\nborder-radius: 3px;\n}\n.opt-pick[aria-checked=\'true\']::before {\nborder-color: var(--accent);\nbackground: radial-gradient(circle, var(--accent) 0 38%, transparent 42%);\n}\n.opt-pick[role=\'checkbox\'][aria-checked=\'true\']::before {\nbackground: var(--accent);\n}\n.opt-pick:disabled {\ncursor: default;\nopacity: 0.6;\n}\n.option.picked {\nborder-left-color: var(--accent);\n}\n.need-answer {\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.need-answer [hidden] {\ndisplay: none;\n}\n.ans-why,\n.ans-hint,\n.ans-count,\n.ans-goes {\nmargin: 0;\ncolor: var(--dim);\nfont-size: 12px;\n}\n.ans-count {\ntext-align: right;\n}\n.ans-own {\nalign-self: flex-start;\n}\n.ans-label {\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\nfont-weight: 650;\n}\n.ans-label textarea {\nfont: 13px/1.5 var(--sans);\ncolor: var(--fg);\nbackground: var(--bg);\nborder: 1px solid var(--line);\nborder-radius: 6px;\npadding: 6px 8px;\nresize: vertical;\nwidth: 100%;\nbox-sizing: border-box;\n}\n.ans-strip {\nborder: 1px solid var(--accent);\nborder-radius: 8px;\npadding: 10px 12px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\nbackground: var(--raise);\n}\n.ans-strip p {\nmargin: 0;\noverflow-wrap: anywhere;\n}\n.ans-yours {\nwhite-space: pre-wrap;\nfont-weight: 650;\n}\n.ans-actions {\ndisplay: flex;\ngap: 8px;\nalign-items: center;\nmargin-top: 4px;\n}\n.ans-send {\nmargin-left: 24px;\n}\n.ans-send:disabled {\nopacity: 0.5;\ncursor: default;\n}\n.ans-result {\nmargin: 0;\nfont-size: 13px;\n}\n.ans-result.bad {\ncolor: var(--bad);\n}\n.ans-result-actions {\ndisplay: flex;\ngap: 8px;\nflex-wrap: wrap;\n}\n.need.frozen {\nborder-left-color: var(--accent);\n}\n.answers-on {\ndisplay: flex;\ngap: 10px;\nalign-items: center;\njustify-content: space-between;\nborder: 1px solid var(--accent);\nborder-radius: 8px;\npadding: 6px 12px;\nmargin-bottom: 8px;\nfont-weight: 650;\n}\n.answers-on[hidden] {\ndisplay: none;\n}\n@media (max-width: 760px) {\n.need .ans-label textarea {\nfont-size: 16px;\n}\n.need .ans-own,\n.need .ans-actions button {\nmin-height: 44px;\n}\n}\n</style>\n</head>\n<body>\n<div id="app"></div>\n<script>"use strict";\n(() => {\n  // src/core/model.ts\n  var openStatuses = ["needs_you", "in_progress", "waiting", "planned"];\n  var isClosed = (status) => status === "done" || status === "canceled";\n  var isLiveWorker = (state) => state === "working" || state === "unknown";\n\n  // src/core/board.ts\n  var DAY = 24 * 60 * 60 * 1e3;\n  function startOfDay(now) {\n    const d = new Date(now);\n    d.setHours(0, 0, 0, 0);\n    return d.getTime();\n  }\n  function rangeStart(range, now) {\n    if (range === "today") return startOfDay(now);\n    if (range === "week") return startOfDay(now) - 6 * DAY;\n    return null;\n  }\n  var matchesChat = (task2, filter) => filter === "all" || (filter === "automations" ? task2.chat?.kind === "automation" : task2.chat?.id === filter);\n  function chips(snapshot) {\n    const open = snapshot.tasks.filter((t) => !isClosed(t.status));\n    const count = (f) => {\n      const list2 = open.filter((t) => matchesChat(t, f));\n      return { open: list2.length, needsYou: list2.filter((t) => t.status === "needs_you").length };\n    };\n    const known = new Map(snapshot.chats.map((c) => [c.id, c]));\n    for (const t of snapshot.tasks) if (t.chat && !known.has(t.chat.id)) known.set(t.chat.id, t.chat);\n    const list = [...known.values()];\n    const order = { home: 0, chat: 1, automation: 2 };\n    list.sort((a, b) => order[a.kind] - order[b.kind]);\n    const out = [{ id: "all", title: "All", kind: "all", ...count("all") }];\n    for (const c of list)\n      if (c.kind !== "automation") out.push({ id: c.id, title: c.title, kind: c.kind, ...count(c.id) });\n    if (list.some((c) => c.kind === "automation"))\n      out.push({ id: "automations", title: "Automations", kind: "automations", ...count("automations") });\n    return out;\n  }\n  function columns(snapshot, filter, range, now) {\n    const tasks = snapshot.tasks.filter((t) => matchesChat(t, filter));\n    const out = openStatuses.map((status) => {\n      const list = tasks.filter((t) => t.status === status);\n      list.sort(\n        (a, b) => snoozed(a, now) !== snoozed(b, now) ? Number(snoozed(a, now)) - Number(snoozed(b, now)) : status === "needs_you" ? a.lastActivityAt - b.lastActivityAt : b.lastActivityAt - a.lastActivityAt\n      );\n      return { status, tasks: list, hidden: 0 };\n    });\n    const start2 = rangeStart(range, now);\n    const closed = tasks.filter((t) => isClosed(t.status));\n    const shown = closed.filter((t) => start2 === null || (t.closedAt ?? t.lastActivityAt) >= start2);\n    shown.sort((a, b) => (b.closedAt ?? b.lastActivityAt) - (a.closedAt ?? a.lastActivityAt));\n    out.push({ status: "closed", tasks: shown, hidden: closed.length - shown.length });\n    return out;\n  }\n  var snoozed = (task2, now) => !isClosed(task2.status) && task2.snoozedUntil !== null && task2.snoozedUntil > now;\n  function progress(task2) {\n    const total = task2.workers.length;\n    const done = task2.workers.filter((w2) => w2.state === "completed").length;\n    const failed2 = task2.workers.filter((w2) => w2.state === "failed" || w2.state === "stopped" || w2.neverStarted).length;\n    const live = task2.workers.filter((w2) => isLiveWorker(w2.state)).length;\n    return { total, done, failed: failed2, live };\n  }\n  var waitsForPerson = (a) => a.state === "blocked" || a.state === "waiting";\n  function blockedAgents(node, path = []) {\n    if (!node) return [];\n    const here = [...path, node.name];\n    return [\n      ...node.agents.filter(waitsForPerson).map((agent) => ({ where: here.join(" \\u203A "), agent })),\n      ...node.children.flatMap((c) => blockedAgents(c, here))\n    ];\n  }\n  function unanswered(w2, all) {\n    const ended = w2.settledAt ?? w2.startedAt ?? 0;\n    return !all.some(\n      (o) => o !== w2 && (o.title === w2.title && (o.startedAt ?? 0) >= (w2.startedAt ?? 0) || (o.startedAt ?? 0) > ended)\n    );\n  }\n  function blockers(task2, chatAgents, now) {\n    if (isClosed(task2.status)) return [];\n    const out = [];\n    if (task2.status === "needs_you")\n      out.push({ kind: "question", text: task2.question?.gist ?? task2.question?.text ?? "Waiting for your answer" });\n    if (task2.wait) out.push({ kind: "wait", text: task2.wait.text });\n    else if (task2.status === "waiting") out.push({ kind: "wait", text: "Waiting on something outside the bot" });\n    if (snoozed(task2, now)) out.push({ kind: "snooze", text: new Date(task2.snoozedUntil).toISOString() });\n    const chatAgent = task2.chat && chatAgents.find((a) => a.chatId === task2.chat.id && waitsForPerson(a));\n    if (chatAgent) out.push({ kind: "chat", text: task2.chat.title });\n    for (const w2 of task2.workers) {\n      if ((w2.state === "failed" || w2.state === "stopped" || w2.neverStarted) && unanswered(w2, task2.workers))\n        out.push({\n          kind: "worker",\n          text: `${w2.title}${w2.reason ? " \\u2014 " + w2.reason : w2.neverStarted ? " \\u2014 never started" : ""}`,\n          worker: w2.ref\n        });\n      if (!isLiveWorker(w2.state)) continue;\n      for (const { where } of blockedAgents(w2.workspace)) out.push({ kind: "agent", text: where, worker: w2.ref });\n      const o = w2.orchestration;\n      if (!o) continue;\n      if (o.waitingOnHuman) out.push({ kind: "human", text: w2.title, worker: w2.ref });\n      for (const g of o.gates) out.push({ kind: "gate", text: g.question, worker: w2.ref });\n      for (const d of o.deps)\n        if (d.status !== "completed" && d.status !== "done")\n          out.push({ kind: "dependency", text: d.title, worker: w2.ref });\n    }\n    return out;\n  }\n  function needsYou(snapshot) {\n    return snapshot.tasks.filter((t) => t.status === "needs_you");\n  }\n  function itemLink(botId2, number) {\n    return `orca://bot/${encodeURIComponent(botId2)}?botItem=${number}`;\n  }\n\n  // src/core/boardfile.ts\n  var BOARD_KIND = "orca-bot-task-board";\n  function serializeBoardFile(file) {\n    return JSON.stringify(\n      {\n        kind: BOARD_KIND,\n        version: 1,\n        bot: file.bot,\n        botId: file.botId,\n        ...file.host ? { host: file.host } : {},\n        ...file.demo ? { demo: true } : {},\n        note: "Opens the Kanban for Bot plugin view of this bot. Read-only; safe to delete."\n      },\n      null,\n      2\n    ) + "\\n";\n  }\n  function parseBoardFile(text) {\n    let value;\n    try {\n      value = JSON.parse(text);\n    } catch {\n      return { error: "This file is not a board file (invalid JSON)." };\n    }\n    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "This file is not a board file." };\n    const v = value;\n    if (v.kind !== BOARD_KIND) return { error: "This file is not a Kanban for Bot file." };\n    if (typeof v.botId !== "string" || !v.botId || typeof v.bot !== "string")\n      return { error: "The board file names no bot." };\n    return {\n      bot: v.bot,\n      botId: v.botId,\n      ...typeof v.host === "string" ? { host: v.host } : {},\n      ...v.demo === true ? { demo: true } : {},\n      ...v.demo === true && v.view && typeof v.view === "object" && !Array.isArray(v.view) ? { view: v.view } : {}\n    };\n  }\n\n  // src/core/demo.ts\n  var H = 60 * 60 * 1e3;\n  var chats = {\n    home: { id: "demo-home", kind: "home", title: "Home" },\n    web: { id: "demo-web", kind: "chat", title: "Web app" },\n    mobile: { id: "demo-mobile", kind: "chat", title: "Mobile" },\n    release: { id: "demo-release", kind: "chat", title: "Release & infra" },\n    auto: { id: "demo-auto", kind: "automation", title: "Nightly crash digest" }\n  };\n  function worker(ref, title, state, at, extra = {}) {\n    return {\n      ref,\n      title,\n      state,\n      agent: "codex",\n      neverStarted: false,\n      startedAt: at,\n      settledAt: state === "working" ? null : at + H / 2,\n      report: state === "completed" ? { subject: "Done: " + title.toLowerCase(), body: "Checked and tested; notes attached." } : null,\n      reason: null,\n      pr: null,\n      progress: null,\n      workspace: null,\n      orchestration: null,\n      ...extra\n    };\n  }\n  var ws = (name, agents = [], children = []) => ({\n    id: "ws-" + name,\n    name,\n    branch: "nova/" + name,\n    agents,\n    children\n  });\n  function task(number, title, status, chat, at, extra = {}) {\n    return {\n      number,\n      uid: "demo-" + number,\n      version: 1,\n      lastEventId: "demo-e" + number,\n      title,\n      description: null,\n      doneMeans: null,\n      status,\n      chat,\n      madeBy: null,\n      question: null,\n      wait: null,\n      closeNote: null,\n      snoozedUntil: null,\n      lastActivityAt: at,\n      createdAt: at - 5 * H,\n      closedAt: status === "done" || status === "canceled" ? at : null,\n      workers: [],\n      links: [],\n      ...extra\n    };\n  }\n  var DEMO_BOT = { id: "demo-nova", name: "Nova" };\n  function demoSnapshot(now = Date.now()) {\n    const tasks = [\n      task(101, "Pick the onboarding layout for Pebble", "needs_you", chats.web, now - 3 * H, {\n        description: "Both onboarding layouts are on the preview site. They differ in how the first note gets created.",\n        question: {\n          eventId: "demo-e101",\n          text: "Which onboarding layout should we keep, and should it ship this week?",\n          gist: "Which onboarding layout should we keep?",\n          decisions: [\n            {\n              question: "Which onboarding layout should we keep?",\n              replies: [\n                { label: "Checklist", recommended: true },\n                { label: "Guided tour", detail: "two more screens before the first note" }\n              ]\n            },\n            { question: "Ship it this week?", replies: [{ label: "Yes, Thursday" }, { label: "Next week" }] }\n          ]\n        },\n        workers: [\n          worker("demo-w-101a", "Build the checklist layout", "completed", now - 7 * H),\n          worker("demo-w-101b", "Build the guided tour layout", "completed", now - 6 * H)\n        ]\n      }),\n      task(102, "Confirm the beta tester list for 2.4", "needs_you", chats.home, now - 26 * H, {\n        question: {\n          eventId: "demo-e102",\n          text: "The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?",\n          decisions: []\n        }\n      }),\n      task(103, "Publish Pebble 2.4 to the beta channel", "waiting", chats.release, now - 5 * H, {\n        wait: { text: "Store review of build 2.4 (412)", at: now - 5 * H },\n        links: [\n          { kind: "automation", ref: "demo-automation-1", label: "Check the review status every hour", active: true }\n        ]\n      }),\n      task(104, "Sync engine: merge offline edits", "in_progress", chats.home, now - H / 3, {\n        doneMeans: "Two devices edit the same note offline, reconnect, and both edits survive. End-to-end tests are green.",\n        workers: [\n          worker("demo-w-104a", "Agree on the merge rules", "completed", now - 30 * H),\n          worker("demo-w-104b", "Server: store edit history", "completed", now - 20 * H),\n          worker("demo-w-104c", "Client: queue edits while offline", "completed", now - 12 * H),\n          worker("demo-w-104d", "Independent review of the merge", "failed", now - 4 * H, {\n            reason: "test server did not start: port 8443 already in use"\n          }),\n          worker("demo-w-104e", "Round 2: fixes from the review", "working", now - 2 * H, {\n            progress: "Fixed 3 of 5 review notes; running the end-to-end suite.",\n            workspace: ws(\n              "sync-merge-round-2",\n              [{ state: "working", title: "Round 2", chatId: null, since: now - 2 * H }],\n              [ws("sync-merge-e2e", [{ state: "blocked", title: "E2E on Safari", chatId: null, since: now - H / 2 }])]\n            ),\n            orchestration: {\n              taskId: "demo-task-5",\n              runId: "demo-run",\n              liveness: "live",\n              activity: "waiting on its background task",\n              waitingOnHuman: false,\n              parent: { id: "demo-task-root", title: "Offline sync" },\n              deps: [\n                { id: "demo-task-3", title: "Client: queue edits while offline", status: "completed" },\n                { id: "demo-task-6", title: "Migrate the notes table", status: "dispatched" }\n              ],\n              gates: [{ id: "demo-gate", question: "Turn on offline merge for everyone after review?" }]\n            }\n          })\n        ]\n      }),\n      task(105, "Android home screen widget", "in_progress", chats.mobile, now - H, {\n        workers: [\n          worker("demo-w-105a", "Widget layout and quick note button", "completed", now - 5 * H),\n          worker("demo-w-105b", "Run the device tests", "failed", now - 2 * H, {\n            reason: "emulator image download timed out"\n          })\n        ]\n      }),\n      task(106, "Rotate the staging certificates", "planned", chats.release, now - 30 * H, {\n        snoozedUntil: now + 20 * H\n      }),\n      task(107, "Triage last night\'s crash reports", "planned", chats.auto, now - 8 * H, {\n        links: [{ kind: "url", ref: "https://example.com/pebble/crashes/latest", label: null }]\n      }),\n      task(108, "Dark mode for shared notes", "planned", chats.web, now - 40 * H),\n      task(90, "Faster search in long notebooks", "done", chats.web, now - 2 * H, {\n        closeNote: "Search is under 100 ms for notebooks with 10,000 notes.",\n        workers: [\n          worker("demo-w-90a", "Index note titles and tags", "completed", now - 9 * H),\n          worker("demo-w-90b", "Search results page", "completed", now - 8 * H),\n          worker("demo-w-90c", "Review and benchmarks", "completed", now - 5 * H)\n        ]\n      }),\n      task(89, "Update the privacy page for 2.4", "done", chats.release, now - 4 * H, {\n        madeBy: { botId: "demo-scout", name: "Scout", chatId: "demo-scout-home" },\n        closeNote: "Published with the new data retention section."\n      }),\n      task(91, "Old note export format", "canceled", chats.mobile, now - 3 * 24 * H, {\n        closeNote: "Replaced by Markdown export."\n      }),\n      task(80, "Tag colors", "done", chats.web, now - 10 * 24 * H)\n    ];\n    return {\n      bot: { ...DEMO_BOT, hostKey: "local", hostLabel: "Demo", homePath: null },\n      chats: Object.values(chats),\n      tasks,\n      chatAgents: [{ state: "waiting", title: "Mobile", chatId: chats.mobile.id, since: now - H }],\n      range: "week",\n      closedTruncated: false,\n      fetchedAt: now,\n      warnings: [],\n      demo: true\n    };\n  }\n\n  // src/core/overview-rows.ts\n  var QUIET_MS = 10 * 6e4;\n  var FINISHED_MS = 60 * 6e4;\n  var segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : null;\n  function clip(text, max) {\n    if (text.length <= max) return text;\n    const room = max - 1;\n    let end = 0;\n    if (segmenter) {\n      for (const { segment } of segmenter.segment(text.slice(0, room + 32))) {\n        if (end + segment.length > room) break;\n        end += segment.length;\n      }\n    } else {\n      end = room;\n      if (/[\\uD800-\\uDBFF]/.test(text[end - 1] ?? "")) end--;\n    }\n    return text.slice(0, end) + "\\u2026";\n  }\n\n  // src/core/overview.ts\n  var counterOf = (state) => state === "needs_you" || state === "needs_orca" ? "needs" : state === "working" || state === "quiet" ? "working" : state === "watching" || state === "waiting" ? "waiting" : state === "failed" || state === "interrupted" || state === "never_started" ? "failed" : "idle";\n  function needQuestion(q) {\n    return {\n      eventId: q.eventId,\n      ...q.gist ? { gist: clip(q.gist, 200) } : {},\n      text: clip(q.text, 8e3),\n      decisions: q.decisions.map((d) => ({\n        question: clip(d.question, 200),\n        ...d.multi ? { multi: true } : {},\n        replies: d.replies.map((r) => ({\n          label: clip(r.label, 120),\n          ...r.detail ? { detail: clip(r.detail, 300) } : {},\n          ...r.recommended ? { recommended: true } : {}\n        }))\n      })),\n      ...q.images ? { images: q.images } : {}\n    };\n  }\n\n  // src/core/demo-overview.ts\n  var MIN = 6e4;\n  var HOUR = 60 * MIN;\n  var demoClock = (now) => now - now % (10 * MIN);\n  function demoOverview(now = demoClock(Date.now())) {\n    const ago2 = (ms) => now - ms;\n    const board = demoSnapshot(now);\n    const byNumber = (n) => board.tasks.find((t) => t.number === n);\n    const bot = (b) => ({\n      hostKey: "local",\n      paused: false,\n      ok: true,\n      counts: { needs_you: 0, in_progress: 0, waiting: 0, planned: 0 },\n      needs: [],\n      agents: [],\n      more: 0,\n      earlier: 0,\n      earlierFailed: 0,\n      ...b\n    });\n    const need = (n) => ({\n      uid: "demo-" + n.number,\n      version: 3,\n      lastEventId: "demo-e" + n.number,\n      question: null,\n      ...n\n    });\n    const row = (r) => ({\n      since: null,\n      updatedAt: null,\n      ...r\n    });\n    const bots2 = [\n      bot({\n        id: DEMO_BOT.id,\n        name: DEMO_BOT.name,\n        agent: "claude",\n        specialty: "Ships the Pebble apps",\n        counts: { needs_you: 2, in_progress: 2, waiting: 1, planned: 3 },\n        // The same items, with the same numbers, as the demo board of this bot (`demoSnapshot`).\n        needs: board.tasks.filter((t) => t.status === "needs_you").map(\n          (t) => need({\n            number: t.number,\n            title: t.title,\n            since: now - (board.fetchedAt - t.lastActivityAt),\n            chat: { title: t.chat?.title ?? "Home", kind: t.chat?.kind ?? "home" },\n            question: t.question ? needQuestion(t.question) : null\n          })\n        ),\n        agents: [\n          row({\n            key: "chat:nova-home",\n            kind: "home",\n            title: "Home",\n            agent: "claude",\n            state: "needs_you",\n            since: ago2(25 * MIN),\n            updatedAt: ago2(25 * MIN),\n            item: { number: 102, title: byNumber(102).title },\n            asked: "The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?"\n          }),\n          row({\n            key: "worker:nova-w1",\n            kind: "worker",\n            parent: "chat:nova-home",\n            title: "Round 2: fixes from the review",\n            agent: "codex",\n            state: "working",\n            since: ago2(2 * HOUR),\n            updatedAt: ago2(6 * MIN),\n            item: { number: 104, title: byNumber(104).title },\n            tool: { name: "Edit", input: "src/sync/merge.ts" }\n          })\n        ],\n        earlier: 2\n      }),\n      bot({\n        id: "demo-tern",\n        name: "Tern",\n        agent: "codex",\n        counts: { needs_you: 1, in_progress: 1, waiting: 0, planned: 2 },\n        needs: [\n          need({\n            number: 19,\n            title: "Pick the wording for the share dialog",\n            since: ago2(HOUR),\n            chat: { title: "Web app", kind: "chat" },\n            question: {\n              eventId: "demo-q19",\n              text: "What should the share dialog say when a note is shared with someone outside the team? Write the sentence you want and I will use it as it is.",\n              decisions: []\n            }\n          })\n        ],\n        agents: [\n          row({\n            key: "chat:tern-web",\n            kind: "chat",\n            title: "Web app",\n            agent: "codex",\n            state: "needs_you",\n            since: ago2(HOUR),\n            updatedAt: ago2(HOUR),\n            item: { number: 19, title: "Pick the wording for the share dialog" },\n            tool: { name: "Bash", input: "pnpm vitest run ui/theme --reporter=dot" },\n            children: 2,\n            prompt: true\n          }),\n          row({\n            key: "worker:tern-w1",\n            kind: "worker",\n            parent: "chat:tern-web",\n            title: "Contrast audit of the note editor",\n            agent: "codex",\n            state: "failed",\n            since: ago2(50 * MIN),\n            updatedAt: ago2(22 * MIN),\n            item: { number: 17, title: "Audit contrast" },\n            reason: "Browser download timed out"\n          })\n        ],\n        earlier: 4,\n        earlierFailed: 2,\n        cut: true\n      }),\n      bot({\n        id: "demo-marlow",\n        name: "Marlow",\n        agent: "claude",\n        counts: { needs_you: 1, in_progress: 0, waiting: 1, planned: 0 },\n        live: { ok: false, lastOkAt: ago2(8 * MIN) },\n        needs: [\n          need({\n            number: 9,\n            title: "Choose how long backups are kept",\n            since: ago2(40 * MIN),\n            chat: { title: "Backups", kind: "chat" },\n            question: {\n              eventId: "demo-q9",\n              gist: "How long should backups be kept?",\n              text: "Daily backups use 40 GB a month. How long should they be kept?",\n              decisions: [\n                {\n                  question: "How long should backups be kept?",\n                  multi: true,\n                  replies: [{ label: "30 days" }, { label: "One snapshot a month for a year" }, { label: "Forever" }]\n                }\n              ],\n              images: 2\n            }\n          })\n        ],\n        agents: [\n          row({\n            key: "chat:marlow-backups",\n            kind: "chat",\n            title: "Backups",\n            agent: "claude",\n            state: "needs_you",\n            since: ago2(40 * MIN),\n            updatedAt: ago2(40 * MIN),\n            item: { number: 9, title: "Choose how long backups are kept" },\n            asked: "How long should daily backups be kept?"\n          }),\n          row({\n            key: "chat:marlow-home",\n            kind: "home",\n            title: "Home",\n            agent: "claude",\n            state: "waiting",\n            since: ago2(2 * HOUR),\n            updatedAt: ago2(2 * HOUR),\n            item: { number: 8, title: "Move the DNS records" },\n            waitsOn: "The DNS change to reach every name server"\n          })\n        ]\n      }),\n      bot({\n        id: "demo-quill",\n        name: "Quill",\n        agent: "codex",\n        counts: { needs_you: 0, in_progress: 1, waiting: 0, planned: 0 },\n        agents: [\n          row({\n            key: "chat:quill-home",\n            kind: "home",\n            title: "Home",\n            agent: "codex",\n            state: "needs_orca",\n            since: ago2(2 * MIN),\n            updatedAt: ago2(2 * MIN),\n            item: { number: 3, title: "Publish the 1.8 release branch" },\n            tool: { name: "Bash", input: "git push origin release/1.8" }\n          }),\n          row({\n            key: "worker:quill-w1",\n            kind: "worker",\n            parent: "chat:quill-home",\n            title: "widget-snapshot-tests",\n            agent: "codex",\n            state: "watching",\n            since: ago2(HOUR),\n            updatedAt: ago2(40 * MIN),\n            said: "CI run 2291 is still going. I will report when it ends."\n          }),\n          row({\n            key: "chat:quill-weekly",\n            kind: "chat",\n            title: "Weekly report",\n            state: "idle",\n            since: ago2(3 * HOUR),\n            updatedAt: ago2(3 * HOUR),\n            said: "The Android widget is merged. Nothing else is open on my side."\n          })\n        ]\n      })\n    ];\n    return { bots: bots2, others: 3 };\n  }\n  function demoBoard(id, name, now = Date.now()) {\n    const full = demoSnapshot(now);\n    if (id === DEMO_BOT.id) return full;\n    const mine = demoOverview(demoClock(now)).bots.find((b) => b.id === id);\n    if (!mine) return { ...full, bot: { ...full.bot, id, name } };\n    const home = { id: "demo-home", kind: "home", title: "Home" };\n    const tasks = /* @__PURE__ */ new Map();\n    const make = (number, title, status, at, chat = home) => ({\n      ...full.tasks.find((t) => t.status === "planned"),\n      number,\n      uid: "demo-" + number,\n      title,\n      status,\n      chat,\n      question: null,\n      wait: null,\n      workers: [],\n      links: [],\n      lastActivityAt: at,\n      createdAt: at - 5 * 36e5,\n      closedAt: null\n    });\n    for (const a of mine.agents) {\n      if (!a.item || tasks.has(a.item.number)) continue;\n      const status = a.state === "waiting" ? "waiting" : a.state === "needs_you" ? "needs_you" : "in_progress";\n      const t = make(a.item.number, a.item.title, status, a.updatedAt ?? now);\n      if (status === "waiting") t.wait = { text: a.waitsOn ?? "Something outside", at: a.since ?? now };\n      tasks.set(t.number, t);\n    }\n    for (const n of mine.needs) {\n      const t = tasks.get(n.number) ?? make(n.number, n.title, "needs_you", n.since);\n      t.status = "needs_you";\n      t.question = n.question;\n      tasks.set(t.number, t);\n    }\n    return {\n      ...full,\n      bot: { ...full.bot, id: mine.id, name: mine.name },\n      chats: [home],\n      tasks: [...tasks.values()],\n      chatAgents: []\n    };\n  }\n\n  // src/core/labels.ts\n  var en = {\n    needs_you: "Needs you",\n    in_progress: "In progress",\n    waiting: "Waiting",\n    planned: "Planned",\n    done: "Done",\n    canceled: "Canceled",\n    closed: "Closed",\n    all: "All",\n    automations: "Automations",\n    today: "Today",\n    week: "7 days",\n    allTime: "All",\n    answer: "Answer in Orca",\n    open: "Open in Orca",\n    workers: "Workers",\n    parent: "Parent",\n    blocked: "Blocked",\n    question: "Waiting for your answer",\n    waitsOn: "Waits on",\n    snoozed: "Snoozed until",\n    failed: "Worker failed",\n    agent: "Agent needs a person in",\n    chat: "Chat waits for permission",\n    dependency: "Waits for task",\n    gate: "Decision needed",\n    human: "Worker waits for a person",\n    empty: "Nothing here",\n    refresh: "Refresh",\n    doneMeans: "Done means",\n    report: "Report",\n    madeBy: "Made by",\n    links: "Links",\n    workspaces: "Workspaces",\n    progress: "Progress",\n    closedHidden: "more closed outside this range",\n    noWorkers: "No workers yet",\n    replies: "Replies",\n    demo: "Demo data",\n    chatLabel: "Chat",\n    started: "started",\n    settled: "ended",\n    loading: "Reading the board\\u2026",\n    pickBot: "Bot",\n    noKey: "This link has no valid key. Open the board with the Kanban button in Orca.",\n    serverGone: "The board server is not answering. Press the Kanban button in Orca again: it starts the server anew.",\n    updated: "The board was updated",\n    missingBot: "This bot is unavailable. Reopen its board when it is back.",\n    partial: "Some data is unavailable or out of date. Retrying\\u2026",\n    noBots: "There are no bots on this server.",\n    opening: "Opening Orca\\u2026 If nothing happens, allow your browser to open Orca.",\n    openedByPlugin: "Opening it in Orca\\u2026",\n    demoNoOpen: "Demo data: there is nothing to open in Orca.",\n    demoChanged: "Live data hidden. Reopen Kanban for the demo. To see live data, turn Demo data off and open Kanban again.",\n    webHint: "Press the Kanban button in Orca to try again. Server log: ~/.orca/kanban-for-bot/server.log",\n    answerShort: "Answer",\n    vAgents: "Agents",\n    vBoard: "Board",\n    allBots: "All bots",\n    fAll: "All",\n    fNeeds: "Needs you",\n    fWorking: "Working",\n    fWaiting: "Waiting",\n    fFailed: "Failed",\n    fIdle: "Idle or done",\n    sNeedsYou: "Needs you",\n    sNeedsOrca: "Needs you in Orca",\n    sWorking: "Working",\n    sQuiet: "Working, quiet {n}",\n    sWatching: "Watching",\n    sWaiting: "Waiting",\n    sFailed: "Failed",\n    sInterrupted: "Interrupted",\n    sNeverStarted: "Never started",\n    sIdle: "Idle",\n    sDone: "Done",\n    paused: "Paused",\n    said: "Said:",\n    asked: "Asked you:",\n    boardAnswered: "You answered from the board:",\n    waitsOnLine: "Waits on:",\n    reasonLine: "Reason:",\n    home: "Home",\n    workerKind: "Worker",\n    earlier: "Finished earlier: {n}",\n    earlierFailed: "{n} finished earlier, {f} of them failed",\n    moreRows: "More agents: {n}",\n    othersLine: "Agents in workspaces that have no bot: {n}",\n    botsLine: "Bots: {n}",\n    inWork: "In progress: {n}",\n    planned2: "Planned: {n}",\n    waits2: "Waiting: {n}",\n    needs2: "Need you: {n}",\n    readOnly: "Read-only",\n    readOnlyNote: "This page only reads. Answer in Orca with the button below.",\n    filterLabel: "Filter",\n    staleLive: "No answer for {n} s",\n    keyLive: "Not connected",\n    floatButton: "Floating window",\n    floatTitle: "Show this page in the floating window (macOS, Kanban Float)",\n    backToWindow: "Open the board from Orca: press \\u201CFloating window\\u201D on the Kanban page, or run the command \\u201COpen Kanban for Bot in the floating window\\u201D.",\n    olderServer: "The board server on {host} is an older version. Press Kanban in Orca to update it.",\n    liveDown: "Live state unavailable since {t}",\n    cutShort: "List is cut short",\n    live: "Live \\xB7 {n} s",\n    offlineRetry: "No connection \\xB7 retrying in {n} s",\n    fullText: "Full question text",\n    chooseOne: "one of these",\n    chooseMany: "any of these",\n    recommended: "recommended",\n    imagesAttached: "Images attached to the question: {n}.",\n    answeredInOrca: "Answered in Orca only",\n    noOptions: "This question has no options. Answer it in Orca.",\n    noOptionsWords: "This question has no options. Answer it in your own words below.",\n    agentNow: "Agent now",\n    lastNews: "last news {t}",\n    noDataSince: "No data since {t}",\n    noDataFrom: "No data from {c} since {t}",\n    thisComputer: "this computer",\n    retry: "Retry",\n    serverSilent: "The board server is not answering. Showing the picture from {t}. Press the Kanban button in Orca: it starts the server again.",\n    orcaSilent: "Orca on the board\\u2019s computer is not answering. Check that Orca is running there.",\n    noKeyPage: "This link has no valid key. Open the board with the Kanban button in Orca.",\n    nothingWaits: "Nothing is waiting for you. Agents working: {n}.",\n    waitsFor: "waits {t}",\n    needsYouHead: "Needs you",\n    oldestFirst: "oldest first",\n    toBoard: "Board",\n    noAgents: "No agents to show.",\n    closeSheet: "Close",\n    ago: "{t} ago",\n    loadFailed: "The board could not be loaded",\n    logsHint: "Details: orca plugin logs brekit.kanban-for-bot (installed from a folder: local.kanban-for-bot)"\n  };\n  var ru = {\n    needs_you: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441",\n    in_progress: "\\u0412 \\u0440\\u0430\\u0431\\u043E\\u0442\\u0435",\n    waiting: "\\u041E\\u0436\\u0438\\u0434\\u0430\\u0435\\u0442",\n    planned: "\\u0417\\u0430\\u043F\\u043B\\u0430\\u043D\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u043E",\n    done: "\\u0413\\u043E\\u0442\\u043E\\u0432\\u043E",\n    canceled: "\\u041E\\u0442\\u043C\\u0435\\u043D\\u0435\\u043D\\u043E",\n    closed: "\\u0417\\u0430\\u043A\\u0440\\u044B\\u0442\\u044B\\u0435",\n    all: "\\u0412\\u0441\\u0435",\n    automations: "\\u0410\\u0432\\u0442\\u043E\\u043C\\u0430\\u0442\\u0438\\u0437\\u0430\\u0446\\u0438\\u0438",\n    today: "\\u0421\\u0435\\u0433\\u043E\\u0434\\u043D\\u044F",\n    week: "7 \\u0434\\u043D\\u0435\\u0439",\n    allTime: "\\u0412\\u0441\\u0435",\n    answer: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u0438\\u0442\\u044C \\u0432 Orca",\n    open: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044C \\u0432 Orca",\n    workers: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440\\u044B",\n    parent: "\\u0420\\u043E\\u0434\\u0438\\u0442\\u0435\\u043B\\u044C",\n    blocked: "\\u0417\\u0430\\u0431\\u043B\\u043E\\u043A\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u043E",\n    question: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0448\\u0435\\u0433\\u043E \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430",\n    waitsOn: "\\u0416\\u0434\\u0451\\u0442",\n    snoozed: "\\u041E\\u0442\\u043B\\u043E\\u0436\\u0435\\u043D\\u043E \\u0434\\u043E",\n    failed: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440 \\u0443\\u043F\\u0430\\u043B",\n    agent: "\\u0410\\u0433\\u0435\\u043D\\u0442\\u0443 \\u043D\\u0443\\u0436\\u0435\\u043D \\u0447\\u0435\\u043B\\u043E\\u0432\\u0435\\u043A \\u0432",\n    chat: "\\u0427\\u0430\\u0442 \\u0436\\u0434\\u0451\\u0442 \\u0440\\u0430\\u0437\\u0440\\u0435\\u0448\\u0435\\u043D\\u0438\\u044F",\n    dependency: "\\u0416\\u0434\\u0451\\u0442 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443",\n    gate: "\\u041D\\u0443\\u0436\\u043D\\u043E \\u0440\\u0435\\u0448\\u0435\\u043D\\u0438\\u0435",\n    human: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440 \\u0436\\u0434\\u0451\\u0442 \\u0447\\u0435\\u043B\\u043E\\u0432\\u0435\\u043A\\u0430",\n    empty: "\\u041F\\u0443\\u0441\\u0442\\u043E",\n    refresh: "\\u041E\\u0431\\u043D\\u043E\\u0432\\u0438\\u0442\\u044C",\n    doneMeans: "\\u041A\\u0440\\u0438\\u0442\\u0435\\u0440\\u0438\\u0439 \\u0433\\u043E\\u0442\\u043E\\u0432\\u043D\\u043E\\u0441\\u0442\\u0438",\n    report: "\\u041E\\u0442\\u0447\\u0451\\u0442",\n    madeBy: "\\u0421\\u043E\\u0437\\u0434\\u0430\\u043B",\n    links: "\\u0421\\u0441\\u044B\\u043B\\u043A\\u0438",\n    workspaces: "\\u0420\\u0430\\u0431\\u043E\\u0447\\u0438\\u0435 \\u043F\\u0440\\u043E\\u0441\\u0442\\u0440\\u0430\\u043D\\u0441\\u0442\\u0432\\u0430",\n    progress: "\\u041F\\u0440\\u043E\\u0433\\u0440\\u0435\\u0441\\u0441",\n    closedHidden: "\\u0437\\u0430\\u043A\\u0440\\u044B\\u0442\\u044B\\u0445 \\u0432\\u043D\\u0435 \\u0434\\u0438\\u0430\\u043F\\u0430\\u0437\\u043E\\u043D\\u0430",\n    noWorkers: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440\\u043E\\u0432 \\u043F\\u043E\\u043A\\u0430 \\u043D\\u0435\\u0442",\n    replies: "\\u0412\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u044B \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430",\n    demo: "\\u0414\\u0435\\u043C\\u043E-\\u0434\\u0430\\u043D\\u043D\\u044B\\u0435",\n    chatLabel: "\\u0427\\u0430\\u0442",\n    started: "\\u043D\\u0430\\u0447\\u0430\\u0442",\n    settled: "\\u0437\\u0430\\u0432\\u0435\\u0440\\u0448\\u0451\\u043D",\n    loading: "\\u0427\\u0438\\u0442\\u0430\\u044E \\u0434\\u043E\\u0441\\u043A\\u0443\\u2026",\n    pickBot: "\\u0411\\u043E\\u0442",\n    noKey: "\\u0412 \\u044D\\u0442\\u043E\\u0439 \\u0441\\u0441\\u044B\\u043B\\u043A\\u0435 \\u043D\\u0435\\u0442 \\u0434\\u0435\\u0439\\u0441\\u0442\\u0432\\u0443\\u044E\\u0449\\u0435\\u0433\\u043E \\u043A\\u043B\\u044E\\u0447\\u0430. \\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0434\\u043E\\u0441\\u043A\\u0443 \\u043A\\u043D\\u043E\\u043F\\u043A\\u043E\\u0439 Kanban \\u0432 Orca.",\n    serverGone: "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442. \\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0443 Kanban \\u0432 Orca \\u0435\\u0449\\u0451 \\u0440\\u0430\\u0437: \\u043E\\u043D\\u0430 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442 \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0437\\u0430\\u043D\\u043E\\u0432\\u043E.",\n    updated: "\\u0414\\u043E\\u0441\\u043A\\u0430 \\u043E\\u0431\\u043D\\u043E\\u0432\\u0438\\u043B\\u0430\\u0441\\u044C",\n    missingBot: "\\u042D\\u0442\\u043E\\u0442 \\u0431\\u043E\\u0442 \\u043D\\u0435\\u0434\\u043E\\u0441\\u0442\\u0443\\u043F\\u0435\\u043D. \\u041A\\u043E\\u0433\\u0434\\u0430 \\u043E\\u043D \\u0432\\u0435\\u0440\\u043D\\u0451\\u0442\\u0441\\u044F, \\u043E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0435\\u0433\\u043E \\u0434\\u043E\\u0441\\u043A\\u0443 \\u0435\\u0449\\u0451 \\u0440\\u0430\\u0437.",\n    partial: "\\u0427\\u0430\\u0441\\u0442\\u044C \\u0434\\u0430\\u043D\\u043D\\u044B\\u0445 \\u043D\\u0435\\u0434\\u043E\\u0441\\u0442\\u0443\\u043F\\u043D\\u0430 \\u0438\\u043B\\u0438 \\u0443\\u0441\\u0442\\u0430\\u0440\\u0435\\u043B\\u0430. \\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u044F\\u0435\\u043C \\u0437\\u0430\\u043F\\u0440\\u043E\\u0441\\u2026",\n    noBots: "\\u041D\\u0430 \\u044D\\u0442\\u043E\\u043C \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440\\u0435 \\u043D\\u0435\\u0442 \\u0431\\u043E\\u0442\\u043E\\u0432.",\n    opening: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0432\\u0430\\u044E Orca\\u2026 \\u0415\\u0441\\u043B\\u0438 \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043F\\u0440\\u043E\\u0438\\u0441\\u0445\\u043E\\u0434\\u0438\\u0442, \\u0440\\u0430\\u0437\\u0440\\u0435\\u0448\\u0438\\u0442\\u0435 \\u0431\\u0440\\u0430\\u0443\\u0437\\u0435\\u0440\\u0443 \\u043E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044C Orca.",\n    openedByPlugin: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0432\\u0430\\u044E \\u0432 Orca\\u2026",\n    demoNoOpen: "\\u0414\\u0435\\u043C\\u043E-\\u0434\\u0430\\u043D\\u043D\\u044B\\u0435: \\u043E\\u0442\\u043A\\u0440\\u044B\\u0432\\u0430\\u0442\\u044C \\u0432 Orca \\u043D\\u0435\\u0447\\u0435\\u0433\\u043E.",\n    demoChanged: "\\u0414\\u0430\\u043D\\u043D\\u044B\\u0435 \\u0441\\u043A\\u0440\\u044B\\u0442\\u044B. \\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 Kanban \\u0437\\u0430\\u043D\\u043E\\u0432\\u043E \\u0434\\u043B\\u044F \\u043F\\u043E\\u043A\\u0430\\u0437\\u0430 \\u043F\\u0440\\u0438\\u043C\\u0435\\u0440\\u0430. \\u0414\\u043B\\u044F \\u0440\\u0430\\u0431\\u043E\\u0442\\u044B \\u0432\\u044B\\u043A\\u043B\\u044E\\u0447\\u0438\\u0442\\u0435 Demo data \\u0438 \\u0437\\u0430\\u043D\\u043E\\u0432\\u043E \\u043E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 Kanban.",\n    webHint: "\\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0443 Kanban \\u0432 Orca, \\u0447\\u0442\\u043E\\u0431\\u044B \\u043F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C. \\u0416\\u0443\\u0440\\u043D\\u0430\\u043B \\u043D\\u0430 \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440\\u0435: ~/.orca/kanban-for-bot/server.log",\n    answerShort: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u0438\\u0442\\u044C",\n    vAgents: "\\u0410\\u0433\\u0435\\u043D\\u0442\\u044B",\n    vBoard: "\\u0414\\u043E\\u0441\\u043A\\u0430",\n    allBots: "\\u0412\\u0441\\u0435 \\u0431\\u043E\\u0442\\u044B",\n    fAll: "\\u0412\\u0441\\u0435",\n    fNeeds: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441",\n    fWorking: "\\u0420\\u0430\\u0431\\u043E\\u0442\\u0430\\u044E\\u0442",\n    fWaiting: "\\u041E\\u0436\\u0438\\u0434\\u0430\\u044E\\u0442",\n    fFailed: "\\u0421\\u0431\\u043E\\u0439",\n    fIdle: "\\u0421\\u0432\\u043E\\u0431\\u043E\\u0434\\u043D\\u044B \\u0438\\u043B\\u0438 \\u0437\\u0430\\u043A\\u043E\\u043D\\u0447\\u0438\\u043B\\u0438",\n    sNeedsYou: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441",\n    sNeedsOrca: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441 \\u0432 Orca",\n    sWorking: "\\u0420\\u0430\\u0431\\u043E\\u0442\\u0430\\u0435\\u0442",\n    sQuiet: "\\u0420\\u0430\\u0431\\u043E\\u0442\\u0430\\u0435\\u0442, \\u0442\\u0438\\u0445\\u043E {n}",\n    sWatching: "\\u041D\\u0430\\u0431\\u043B\\u044E\\u0434\\u0430\\u0435\\u0442",\n    sWaiting: "\\u041E\\u0436\\u0438\\u0434\\u0430\\u0435\\u0442",\n    sFailed: "\\u0421\\u0431\\u043E\\u0439",\n    sInterrupted: "\\u041F\\u0440\\u0435\\u0440\\u0432\\u0430\\u043D",\n    sNeverStarted: "\\u041D\\u0435 \\u0437\\u0430\\u043F\\u0443\\u0449\\u0435\\u043D",\n    sIdle: "\\u0421\\u0432\\u043E\\u0431\\u043E\\u0434\\u0435\\u043D",\n    sDone: "\\u0413\\u043E\\u0442\\u043E\\u0432\\u043E",\n    paused: "\\u041F\\u0430\\u0443\\u0437\\u0430",\n    said: "\\u0421\\u043A\\u0430\\u0437\\u0430\\u043B:",\n    asked: "\\u0421\\u043F\\u0440\\u043E\\u0441\\u0438\\u043B:",\n    boardAnswered: "\\u0412\\u044B \\u043E\\u0442\\u0432\\u0435\\u0442\\u0438\\u043B\\u0438 \\u0441 \\u0434\\u043E\\u0441\\u043A\\u0438:",\n    waitsOnLine: "\\u0416\\u0434\\u0451\\u0442:",\n    reasonLine: "\\u041F\\u0440\\u0438\\u0447\\u0438\\u043D\\u0430:",\n    home: "Home",\n    workerKind: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440",\n    earlier: "\\u0417\\u0430\\u043A\\u043E\\u043D\\u0447\\u0438\\u043B\\u0438 \\u0440\\u0430\\u043D\\u044C\\u0448\\u0435: {n}",\n    earlierFailed: "\\u0417\\u0430\\u043A\\u043E\\u043D\\u0447\\u0438\\u043B\\u0438 \\u0440\\u0430\\u043D\\u044C\\u0448\\u0435: {n}, \\u0438\\u0437 \\u043D\\u0438\\u0445 \\u0441\\u043E \\u0441\\u0431\\u043E\\u0435\\u043C: {f}",\n    moreRows: "\\u0415\\u0449\\u0451 \\u0430\\u0433\\u0435\\u043D\\u0442\\u043E\\u0432: {n}",\n    othersLine: "\\u0410\\u0433\\u0435\\u043D\\u0442\\u043E\\u0432 \\u0432 \\u0440\\u0430\\u0431\\u043E\\u0447\\u0438\\u0445 \\u043E\\u0431\\u043B\\u0430\\u0441\\u0442\\u044F\\u0445 \\u0431\\u0435\\u0437 \\u0431\\u043E\\u0442\\u0430: {n}",\n    botsLine: "\\u0431\\u043E\\u0442\\u043E\\u0432: {n}",\n    inWork: "\\u0412 \\u0440\\u0430\\u0431\\u043E\\u0442\\u0435: {n}",\n    planned2: "\\u0417\\u0430\\u043F\\u043B\\u0430\\u043D\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u043E: {n}",\n    waits2: "\\u041E\\u0436\\u0438\\u0434\\u0430\\u044E\\u0442: {n}",\n    needs2: "\\u0416\\u0434\\u0443\\u0442 \\u0432\\u0430\\u0441: {n}",\n    readOnly: "\\u0422\\u043E\\u043B\\u044C\\u043A\\u043E \\u0447\\u0442\\u0435\\u043D\\u0438\\u0435",\n    readOnlyNote: "\\u042D\\u0442\\u0430 \\u0441\\u0442\\u0440\\u0430\\u043D\\u0438\\u0446\\u0430 \\u0442\\u043E\\u043B\\u044C\\u043A\\u043E \\u0447\\u0438\\u0442\\u0430\\u0435\\u0442. \\u041E\\u0442\\u0432\\u0435\\u0442\\u044C\\u0442\\u0435 \\u0432 Orca \\u043A\\u043D\\u043E\\u043F\\u043A\\u043E\\u0439 \\u043D\\u0438\\u0436\\u0435.",\n    filterLabel: "\\u0424\\u0438\\u043B\\u044C\\u0442\\u0440",\n    staleLive: "\\u041D\\u0435\\u0442 \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430 {n} \\u0441",\n    keyLive: "\\u041D\\u0435\\u0442 \\u043F\\u043E\\u0434\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u0438\\u044F",\n    floatButton: "\\u041F\\u043B\\u0430\\u0432\\u0430\\u044E\\u0449\\u0435\\u0435 \\u043E\\u043A\\u043D\\u043E",\n    floatTitle: "\\u041F\\u043E\\u043A\\u0430\\u0437\\u0430\\u0442\\u044C \\u044D\\u0442\\u0443 \\u0441\\u0442\\u0440\\u0430\\u043D\\u0438\\u0446\\u0443 \\u0432 \\u043F\\u043B\\u0430\\u0432\\u0430\\u044E\\u0449\\u0435\\u043C \\u043E\\u043A\\u043D\\u0435 (macOS, Kanban Float)",\n    backToWindow: "\\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0434\\u043E\\u0441\\u043A\\u0443 \\u0438\\u0437 Orca: \\u043D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\xAB\\u041F\\u043B\\u0430\\u0432\\u0430\\u044E\\u0449\\u0435\\u0435 \\u043E\\u043A\\u043D\\u043E\\xBB \\u043D\\u0430 \\u0441\\u0442\\u0440\\u0430\\u043D\\u0438\\u0446\\u0435 Kanban \\u0438\\u043B\\u0438 \\u0432\\u044B\\u043F\\u043E\\u043B\\u043D\\u0438\\u0442\\u0435 \\u043A\\u043E\\u043C\\u0430\\u043D\\u0434\\u0443 \\xABOpen Kanban for Bot in the floating window\\xBB.",\n    olderServer: "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0430 {host} \\u0441\\u0442\\u0430\\u0440\\u043E\\u0439 \\u0432\\u0435\\u0440\\u0441\\u0438\\u0438. \\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 Kanban \\u0432 Orca, \\u0447\\u0442\\u043E\\u0431\\u044B \\u043E\\u0431\\u043D\\u043E\\u0432\\u0438\\u0442\\u044C \\u0435\\u0433\\u043E.",\n    liveDown: "\\u0416\\u0438\\u0432\\u043E\\u0435 \\u0441\\u043E\\u0441\\u0442\\u043E\\u044F\\u043D\\u0438\\u0435 \\u043D\\u0435\\u0434\\u043E\\u0441\\u0442\\u0443\\u043F\\u043D\\u043E \\u0441 {t}",\n    cutShort: "\\u0421\\u043F\\u0438\\u0441\\u043E\\u043A \\u043E\\u0431\\u0440\\u0435\\u0437\\u0430\\u043D",\n    live: "\\u041D\\u0430 \\u0441\\u0432\\u044F\\u0437\\u0438 \\xB7 {n} \\u0441",\n    offlineRetry: "\\u041D\\u0435\\u0442 \\u0441\\u0432\\u044F\\u0437\\u0438 \\xB7 \\u043F\\u043E\\u0432\\u0442\\u043E\\u0440 \\u0447\\u0435\\u0440\\u0435\\u0437 {n} \\u0441",\n    fullText: "\\u041F\\u043E\\u043B\\u043D\\u044B\\u0439 \\u0442\\u0435\\u043A\\u0441\\u0442 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441\\u0430",\n    chooseOne: "\\u043E\\u0434\\u0438\\u043D \\u0438\\u0437 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432",\n    chooseMany: "\\u043B\\u044E\\u0431\\u044B\\u0435 \\u0438\\u0437 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432",\n    recommended: "\\u0440\\u0435\\u043A\\u043E\\u043C\\u0435\\u043D\\u0434\\u0443\\u0435\\u0442\\u0441\\u044F",\n    imagesAttached: "\\u041A \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441\\u0443 \\u043F\\u0440\\u0438\\u043B\\u043E\\u0436\\u0435\\u043D\\u043E \\u0438\\u0437\\u043E\\u0431\\u0440\\u0430\\u0436\\u0435\\u043D\\u0438\\u0439: {n}.",\n    answeredInOrca: "\\u041E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442\\u0441\\u044F \\u0442\\u043E\\u043B\\u044C\\u043A\\u043E \\u0432 Orca",\n    noOptions: "\\u0423 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441\\u0430 \\u043D\\u0435\\u0442 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432. \\u041E\\u0442\\u0432\\u0435\\u0442\\u044C\\u0442\\u0435 \\u043D\\u0430 \\u043D\\u0435\\u0433\\u043E \\u0432 Orca.",\n    noOptionsWords: "\\u0423 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441\\u0430 \\u043D\\u0435\\u0442 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432. \\u041E\\u0442\\u0432\\u0435\\u0442\\u044C\\u0442\\u0435 \\u043D\\u0430 \\u043D\\u0435\\u0433\\u043E \\u0441\\u0432\\u043E\\u0438\\u043C\\u0438 \\u0441\\u043B\\u043E\\u0432\\u0430\\u043C\\u0438 \\u043D\\u0438\\u0436\\u0435.",\n    agentNow: "\\u0410\\u0433\\u0435\\u043D\\u0442 \\u0441\\u0435\\u0439\\u0447\\u0430\\u0441",\n    lastNews: "\\u043F\\u043E\\u0441\\u043B\\u0435\\u0434\\u043D\\u044F\\u044F \\u043D\\u043E\\u0432\\u043E\\u0441\\u0442\\u044C {t}",\n    noDataSince: "\\u041D\\u0435\\u0442 \\u0434\\u0430\\u043D\\u043D\\u044B\\u0445 \\u0441 {t}",\n    noDataFrom: "\\u041D\\u0435\\u0442 \\u0434\\u0430\\u043D\\u043D\\u044B\\u0445 \\u043E\\u0442 {c} \\u0441 {t}",\n    thisComputer: "\\u044D\\u0442\\u043E\\u0433\\u043E \\u043A\\u043E\\u043C\\u043F\\u044C\\u044E\\u0442\\u0435\\u0440\\u0430",\n    retry: "\\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C",\n    serverSilent: "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442. \\u041F\\u043E\\u043A\\u0430\\u0437\\u0430\\u043D\\u0430 \\u043A\\u0430\\u0440\\u0442\\u0438\\u043D\\u0430 \\u043D\\u0430 {t}. \\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0443 Kanban \\u0432 Orca: \\u043E\\u043D\\u0430 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442 \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0437\\u0430\\u043D\\u043E\\u0432\\u043E.",\n    orcaSilent: "Orca \\u043D\\u0430 \\u043A\\u043E\\u043C\\u043F\\u044C\\u044E\\u0442\\u0435\\u0440\\u0435 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442. \\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435, \\u0447\\u0442\\u043E Orca \\u0442\\u0430\\u043C \\u0437\\u0430\\u043F\\u0443\\u0449\\u0435\\u043D\\u0430.",\n    noKeyPage: "\\u0412 \\u044D\\u0442\\u043E\\u0439 \\u0441\\u0441\\u044B\\u043B\\u043A\\u0435 \\u043D\\u0435\\u0442 \\u0434\\u0435\\u0439\\u0441\\u0442\\u0432\\u0443\\u044E\\u0449\\u0435\\u0433\\u043E \\u043A\\u043B\\u044E\\u0447\\u0430. \\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0434\\u043E\\u0441\\u043A\\u0443 \\u043A\\u043D\\u043E\\u043F\\u043A\\u043E\\u0439 Kanban \\u0432 Orca.",\n    nothingWaits: "\\u0412\\u0430\\u0441 \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u0436\\u0434\\u0451\\u0442. \\u0420\\u0430\\u0431\\u043E\\u0442\\u0430\\u044E\\u0442 \\u0430\\u0433\\u0435\\u043D\\u0442\\u043E\\u0432: {n}.",\n    waitsFor: "\\u0436\\u0434\\u0451\\u0442 {t}",\n    needsYouHead: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441",\n    oldestFirst: "\\u0441\\u043D\\u0430\\u0447\\u0430\\u043B\\u0430 \\u0441\\u0430\\u043C\\u044B\\u0435 \\u0434\\u0430\\u0432\\u043D\\u0438\\u0435",\n    toBoard: "\\u0414\\u043E\\u0441\\u043A\\u0430",\n    noAgents: "\\u041F\\u043E\\u043A\\u0430\\u0437\\u044B\\u0432\\u0430\\u0442\\u044C \\u043D\\u0435\\u0447\\u0435\\u0433\\u043E.",\n    closeSheet: "\\u0417\\u0430\\u043A\\u0440\\u044B\\u0442\\u044C",\n    ago: "{t} \\u043D\\u0430\\u0437\\u0430\\u0434",\n    loadFailed: "\\u041D\\u0435 \\u0443\\u0434\\u0430\\u043B\\u043E\\u0441\\u044C \\u0437\\u0430\\u0433\\u0440\\u0443\\u0437\\u0438\\u0442\\u044C \\u0434\\u043E\\u0441\\u043A\\u0443",\n    logsHint: "\\u041F\\u043E\\u0434\\u0440\\u043E\\u0431\\u043D\\u043E\\u0441\\u0442\\u0438: orca plugin logs brekit.kanban-for-bot (\\u0443\\u0441\\u0442\\u0430\\u043D\\u043E\\u0432\\u043B\\u0435\\u043D \\u0438\\u0437 \\u043F\\u0430\\u043F\\u043A\\u0438: local.kanban-for-bot)"\n  };\n  var workerStates = {\n    en: {\n      working: "working",\n      completed: "completed",\n      failed: "failed",\n      stopped: "stopped",\n      unknown: "unknown",\n      missing: "missing"\n    },\n    ru: {\n      working: "\\u0432 \\u0440\\u0430\\u0431\\u043E\\u0442\\u0435",\n      completed: "\\u0437\\u0430\\u0432\\u0435\\u0440\\u0448\\u0451\\u043D",\n      failed: "\\u0443\\u043F\\u0430\\u043B",\n      stopped: "\\u043E\\u0441\\u0442\\u0430\\u043D\\u043E\\u0432\\u043B\\u0435\\u043D",\n      unknown: "\\u043D\\u0435\\u0438\\u0437\\u0432\\u0435\\u0441\\u0442\\u043D\\u043E",\n      missing: "\\u043D\\u0435 \\u043D\\u0430\\u0439\\u0434\\u0435\\u043D"\n    }\n  };\n  var workerStateWord = (w2, state) => workerStates[w2 === ru ? "ru" : "en"][state];\n  var inWindow = false;\n  var setInWindow = (value) => void (inWindow = value);\n  var runsInWindow = () => inWindow;\n  var windowed = /* @__PURE__ */ new Map();\n  function words(locale) {\n    const base = locale?.toLowerCase().startsWith("ru") ? ru : en;\n    if (!inWindow) return base;\n    let swapped = windowed.get(base);\n    if (!swapped) {\n      const back = base.backToWindow;\n      const ruBase = base === ru;\n      windowed.set(\n        base,\n        swapped = {\n          ...base,\n          noKey: back,\n          noKeyPage: back,\n          serverGone: `${ruBase ? "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442." : "The board server is not answering."} ${back}`,\n          serverSilent: `${ruBase ? "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442. \\u041F\\u043E\\u043A\\u0430\\u0437\\u0430\\u043D\\u0430 \\u043A\\u0430\\u0440\\u0442\\u0438\\u043D\\u0430 \\u043D\\u0430 {t}." : "The board server is not answering. Showing the picture from {t}."} ${back}`\n        }\n      );\n    }\n    return swapped;\n  }\n  var statusWord = (w2, s) => w2[s];\n  var fill = (text, values) => text.replace(/\\{(\\w+)\\}/g, (_, name) => String(values[name] ?? ""));\n\n  // ui/dom.ts\n  function h(tag, attrs = null, ...children) {\n    const [name, ...classes] = tag.split(".");\n    const node = document.createElement(name || "div");\n    if (classes.length) node.className = classes.join(" ");\n    for (const [key2, value] of Object.entries(attrs ?? {})) {\n      if (value === null || value === void 0 || value === false) continue;\n      if (typeof value === "function") node.addEventListener(key2.replace(/^on/, "").toLowerCase(), value);\n      else if (key2 === "class") node.className = [node.className, String(value)].filter(Boolean).join(" ");\n      else node.setAttribute(key2, value === true ? "" : String(value));\n    }\n    append(node, children);\n    return node;\n  }\n  function append(node, children) {\n    for (const child of children) {\n      if (child === null || child === void 0 || child === false) continue;\n      if (Array.isArray(child)) append(node, child);\n      else node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));\n    }\n  }\n  var paths = {\n    home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",\n    chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",\n    bolt: "M13 2 3 14h9l-1 8 10-12h-9z",\n    refresh: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",\n    external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",\n    chevron: "m9 18 6-6-6-6",\n    down: "m6 9 6 6 6-6",\n    close: "M18 6 6 18M6 6l12 12",\n    block: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2",\n    clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",\n    moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z",\n    branch: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",\n    link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",\n    question: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",\n    user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",\n    layers: "m12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5",\n    lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",\n    check: "M20 6 9 17l-5-5",\n    star: "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"\n  };\n  function icon(name, cls = "") {\n    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");\n    svg.setAttribute("viewBox", "0 0 24 24");\n    svg.setAttribute("class", "icon " + cls);\n    svg.setAttribute("aria-hidden", "true");\n    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");\n    path.setAttribute("d", paths[name] ?? paths.question);\n    svg.appendChild(path);\n    return svg;\n  }\n  function statusGlyph(kind, fraction = 0) {\n    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");\n    svg.setAttribute("viewBox", "0 0 16 16");\n    svg.setAttribute("class", "glyph glyph-" + kind);\n    svg.setAttribute("aria-hidden", "true");\n    const ns = "http://www.w3.org/2000/svg";\n    const ring = document.createElementNS(ns, "circle");\n    ring.setAttribute("cx", "8");\n    ring.setAttribute("cy", "8");\n    ring.setAttribute("r", "6");\n    ring.setAttribute("class", "ring");\n    svg.appendChild(ring);\n    if (fraction > 0 && fraction < 1) {\n      const pie = document.createElementNS(ns, "path");\n      const a = fraction * 2 * Math.PI;\n      const x = 8 + 3.5 * Math.sin(a);\n      const y = 8 - 3.5 * Math.cos(a);\n      pie.setAttribute("d", `M8 8V4.5A3.5 3.5 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`);\n      pie.setAttribute("class", "fill");\n      svg.appendChild(pie);\n    }\n    if (fraction >= 1) {\n      const dot = document.createElementNS(ns, "circle");\n      dot.setAttribute("cx", "8");\n      dot.setAttribute("cy", "8");\n      dot.setAttribute("r", "6");\n      dot.setAttribute("class", "fill");\n      svg.appendChild(dot);\n      const mark = document.createElementNS(ns, "path");\n      mark.setAttribute(\n        "d",\n        kind === "failed" || kind === "canceled" || kind === "stopped" ? "M5.5 5.5l5 5M10.5 5.5l-5 5" : "M5 8.2l2 2 4-4.2"\n      );\n      mark.setAttribute("class", "mark");\n      svg.appendChild(mark);\n    }\n    return svg;\n  }\n  function ago(at, now, locale) {\n    if (!at) return "";\n    const s = Math.round((now - at) / 1e3);\n    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });\n    const abs = Math.abs(s);\n    if (abs < 60) return rtf.format(-Math.sign(s) * 0, "second");\n    if (abs < 3600) return rtf.format(-Math.round(s / 60), "minute");\n    if (abs < 86400) return rtf.format(-Math.round(s / 3600), "hour");\n    return rtf.format(-Math.round(s / 86400), "day");\n  }\n  var when = (at, locale) => new Date(at).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });\n  var plain = (text) => text.replace(/\\[([^\\]]+)\\]\\([^)]+\\)/g, "$1").replace(/(\\*\\*|__)(.+?)\\1/g, "$2").replace(/`([^`]+)`/g, "$1").replace(/^#{1,6}\\s+/gm, "");\n\n  // ui/demo-change.ts\n  var retired = new AbortController();\n  function hideLive(locale) {\n    if (retired.signal.aborted) return;\n    retired.abort();\n    document.title = "Kanban for Bot";\n    document.body.replaceChildren(h("div.message", { role: "status" }, words(locale).demoChanged));\n  }\n\n  // ui/web-view.ts\n  var WINDOW_VIEW_KEY = "kanban-for-bot:window-view";\n  var windowView = null;\n  function restoreWindowView() {\n    windowView = sessionStorage.getItem(WINDOW_VIEW_KEY);\n  }\n  function selectBoard() {\n    windowView = "board";\n    sessionStorage.setItem(WINDOW_VIEW_KEY, windowView);\n  }\n  function picker(bots2, botId2, params2) {\n    const select = h(\n      "select.bot-picker",\n      {\n        "aria-label": words(navigator.language).pickBot,\n        onchange: (event) => {\n          params2.set("bot", event.target.value);\n          history.replaceState(null, "", location.pathname + location.search + "#" + params2.toString());\n          location.reload();\n        }\n      },\n      bots2.map((b) => h("option", { value: b.id }, b.hostLabel ? `${b.name} \\xB7 ${b.hostLabel}` : b.name))\n    );\n    select.value = botId2;\n    return select;\n  }\n  var stored = (name) => "kanban-for-bot:" + name;\n  var viewStorage = (awaitingRoster2) => ({\n    async get(name) {\n      if (name === "view-mode" && awaitingRoster2()) return "agents";\n      if (name === "view-mode" && windowView) return windowView;\n      try {\n        return JSON.parse(localStorage.getItem(stored(name)) ?? "null");\n      } catch {\n        return null;\n      }\n    },\n    async set(name, value) {\n      try {\n        if (name === "view-mode" && runsInWindow() && (value === "board" || value === "agents")) {\n          windowView = value;\n          sessionStorage.setItem(WINDOW_VIEW_KEY, value);\n        }\n        localStorage.setItem(stored(name), JSON.stringify(value));\n      } catch {\n      }\n    }\n  });\n\n  // ui/web-shim.ts\n  var POLL_MS = 3e4;\n  var REQUEST_MS = 15e3;\n  var SESSION_KEY = "kanban-for-bot:key";\n  var DOOR_KEY = "kanban-for-bot:door";\n  var WINDOW_KEY = "kanban-for-bot:window";\n  var DEMO_KEY = "kanban-for-bot:demo";\n  var FLOAT_KEY = "kanban-for-bot:float";\n  var params = new URLSearchParams(location.hash.slice(1));\n  async function endSession(token) {\n    await fetch("/api/session/end", {\n      method: "POST",\n      headers: { "content-type": "application/json", authorization: "Bearer " + token },\n      body: "{}",\n      cache: "no-store"\n    }).catch(() => void 0);\n  }\n  var floatMac = false;\n  function takeSecrets() {\n    let key2 = params.get("k") ?? "";\n    const ticket = params.get("t") ?? "";\n    let door2 = false;\n    try {\n      if (ticket) {\n        const old = sessionStorage.getItem(SESSION_KEY);\n        if (old && sessionStorage.getItem(DOOR_KEY) === "1") void endSession(old);\n        for (const name of [SESSION_KEY, DOOR_KEY, WINDOW_KEY, WINDOW_VIEW_KEY, DEMO_KEY, FLOAT_KEY]) {\n          sessionStorage.removeItem(name);\n        }\n        key2 = "";\n      } else if (key2) sessionStorage.setItem(SESSION_KEY, key2);\n      else key2 = sessionStorage.getItem(SESSION_KEY) ?? "";\n      door2 = !ticket && sessionStorage.getItem(DOOR_KEY) === "1";\n      setInWindow(!ticket && sessionStorage.getItem(WINDOW_KEY) === "1");\n      if (runsInWindow()) restoreWindowView();\n      if (!ticket && sessionStorage.getItem(DEMO_KEY) === "1") params.set("demo", "1");\n      floatMac = !ticket && sessionStorage.getItem(FLOAT_KEY) === "1";\n    } catch {\n    }\n    params.delete("k");\n    params.delete("t");\n    history.replaceState(null, "", location.pathname + location.search + (params.size ? "#" + params.toString() : ""));\n    return { key: key2, ticket, door: door2 };\n  }\n  var taken = takeSecrets();\n  var key = taken.key;\n  var door = taken.door;\n  var tradeError = null;\n  var ready = taken.ticket ? trade(taken.ticket) : Promise.resolve();\n  async function trade(ticket) {\n    try {\n      const response = await fetch("/api/session", {\n        method: "POST",\n        headers: { "content-type": "application/json" },\n        body: JSON.stringify({ ticket }),\n        cache: "no-store"\n      });\n      const body = await response.json().catch(() => ({}));\n      if (!response.ok || !body.token) throw failed(body.error ?? `HTTP ${response.status}`, "key");\n      key = body.token;\n      door = true;\n      setInWindow(body.window === true);\n      if (body.demo === true) {\n        demo = true;\n        forgetBot();\n      } else if (body.window && body.bot) {\n        botId = body.bot;\n        params.set("bot", botId);\n        history.replaceState(null, "", location.pathname + location.search + "#" + params.toString());\n      }\n      floatMac = body.float === true;\n      try {\n        sessionStorage.setItem(SESSION_KEY, key);\n        sessionStorage.setItem(DOOR_KEY, "1");\n        if (body.window === true) sessionStorage.setItem(WINDOW_KEY, "1");\n        if (body.window && botId && !demo) selectBoard();\n        if (body.demo === true) sessionStorage.setItem(DEMO_KEY, "1");\n        if (body.float === true) sessionStorage.setItem(FLOAT_KEY, "1");\n      } catch {\n      }\n    } catch (error) {\n      tradeError = error instanceof Error ? error : failed(String(error), "server");\n    }\n  }\n  var demo = params.get("demo") === "1";\n  var botId = params.get("bot") ?? "";\n  var bots = [];\n  var pendingBot = null;\n  var awaitingRoster = false;\n  var w = () => words(navigator.language);\n  function forgetBot() {\n    pendingBot = null;\n    bots = [];\n    botId = "";\n    params.delete("bot");\n    params.set("demo", "1");\n    history.replaceState(null, "", location.pathname + location.search + "#" + params.toString());\n  }\n  function checkDemo(body) {\n    if (door && !demo && (body.demo === true || body.code === "demo")) {\n      demo = true;\n      hideLive(navigator.language);\n      forgetBot();\n      try {\n        sessionStorage.setItem(DEMO_KEY, "1");\n      } catch {\n      }\n      location.reload();\n    }\n    if (retired.signal.aborted) throw Error(w().demoChanged);\n  }\n  addEventListener("hashchange", () => {\n    const next = new URLSearchParams(location.hash.slice(1));\n    const given = next.get("k");\n    if (!given) return;\n    try {\n      sessionStorage.setItem(SESSION_KEY, given);\n    } catch {\n    }\n    key = given;\n    next.delete("k");\n    history.replaceState(null, "", location.pathname + location.search + (next.size ? "#" + next.toString() : ""));\n    location.reload();\n  });\n  var notice = null;\n  function offline(text) {\n    if (retired.signal.aborted) return;\n    notice?.remove();\n    const stale = text && document.querySelector(".board");\n    notice = stale ? document.body.appendChild(h("div.offline", { role: "alert" }, text)) : null;\n  }\n  var loadedVersion = "";\n  function checkVersion(version) {\n    if (typeof version !== "string" || !version) return;\n    if (!loadedVersion) loadedVersion = version;\n    else if (version !== loadedVersion) {\n      document.body.appendChild(h("div.offline", { role: "status" }, w().updated));\n      setTimeout(() => location.reload(), 800);\n    }\n  }\n  function failed(text, kind, cause) {\n    return Object.assign(Error(text, { cause }), { kind });\n  }\n  function forgetKey() {\n    key = "";\n    try {\n      sessionStorage.removeItem(SESSION_KEY);\n    } catch {\n    }\n  }\n  async function api(path) {\n    await ready;\n    if (!key) throw tradeError ?? failed(w().noKey, "key");\n    let response;\n    let body;\n    const limit = new AbortController();\n    const timer = setTimeout(() => limit.abort(), REQUEST_MS);\n    try {\n      response = await fetch(path, {\n        headers: { authorization: "Bearer " + key },\n        cache: "no-store",\n        signal: limit.signal\n      });\n      body = await response.json().catch(() => ({}));\n      if (limit.signal.aborted) throw Error("The server did not finish its answer.");\n    } catch (error) {\n      offline(w().serverGone);\n      throw failed(w().serverGone, "server", error);\n    } finally {\n      clearTimeout(timer);\n    }\n    checkDemo(body);\n    checkVersion(body.version);\n    if (path.startsWith("/api/overview") && (response.status === 404 || response.ok && !body.version)) {\n      const text = fill(w().olderServer, { host: location.hostname });\n      offline(text);\n      throw failed(text, "older");\n    }\n    if (!response.ok) {\n      if (response.status === 401) forgetKey();\n      const text = response.status === 401 ? w().noKey : body.error ?? `HTTP ${response.status}`;\n      offline(text);\n      throw failed(text, response.status === 401 ? "key" : response.status === 502 ? "orca" : "http");\n    }\n    offline(null);\n    return body;\n  }\n  async function openThroughPlugin(target, number) {\n    let response;\n    try {\n      response = await fetch("/api/open", {\n        method: "POST",\n        headers: { "content-type": "application/json", authorization: "Bearer " + key },\n        body: JSON.stringify(number === void 0 ? { botId: target } : { botId: target, number }),\n        cache: "no-store"\n      });\n    } catch (error) {\n      throw failed(w().serverGone, "server", error);\n    }\n    if (!response.ok) {\n      if (response.status === 401) forgetKey();\n      const body = await response.json().catch(() => ({}));\n      checkDemo(body);\n      throw failed(\n        response.status === 401 ? w().noKey : body.error ?? `HTTP ${response.status}`,\n        response.status === 401 ? "key" : "http"\n      );\n    }\n    return w().openedByPlugin;\n  }\n  async function postAnswer(path, body) {\n    await ready;\n    let response;\n    try {\n      response = await fetch(path, {\n        method: "POST",\n        headers: { "content-type": "application/json", authorization: "Bearer " + key },\n        body: JSON.stringify(body),\n        cache: "no-store"\n      });\n    } catch (error) {\n      throw failed(w().serverGone, "server", error);\n    }\n    if (response.status === 401) forgetKey();\n    const reply = await response.json().catch(() => ({}));\n    checkDemo({ demo: reply.demo, code: path === "/api/answer" ? void 0 : reply.code });\n    checkVersion(reply.version);\n    const retry = Number(response.headers.get("retry-after"));\n    return { status: response.status, body: retry > 0 ? { ...reply, retryAfter: retry } : reply };\n  }\n  async function request(name, input) {\n    if (retired.signal.aborted) throw Error(w().demoChanged);\n    if (name === "board.mode") return door && !demo ? api("/api/session") : { demo };\n    if (name === "answer.send") {\n      if (demo) return { status: 403, body: { outcome: "refused", code: "demo", message: w().demoNoOpen } };\n      return postAnswer("/api/answer", input);\n    }\n    if (name === "answer.block") {\n      const reply = await postAnswer("/api/session/block", {});\n      if (reply.status !== 200) throw failed(String(reply.body.error ?? `HTTP ${reply.status}`), "http");\n      return null;\n    }\n    if (name === "float.state") return await ready.then(() => ({ mac: door && floatMac }));\n    if (name === "float.open") {\n      if (demo) return { text: w().demoNoOpen };\n      const reply = await postAnswer("/api/float", input);\n      if (reply.status !== 200) throw failed(String(reply.body.error ?? `HTTP ${reply.status}`), "http");\n      return { text: String(reply.body.text ?? "") };\n    }\n    if (name === "board.get") {\n      if (demo) {\n        const range = input.range === "week" || input.range === "all" ? input.range : "today";\n        const bot = bots.find((b) => b.id === String(input.botId));\n        const base = demoBoard(bot?.id ?? String(input.botId), bot?.name ?? "Demo bot");\n        return { rev: `demo:${botId}:${range}`, snapshot: { ...base, range } };\n      }\n      const query = new URLSearchParams({\n        bot: String(input.botId),\n        range: String(input.range),\n        ...input.fresh ? { fresh: "1" } : {},\n        ...demo ? { demo: "1" } : {}\n      });\n      return api("/api/board?" + query.toString());\n    }\n    if (name === "overview.get") {\n      const query = new URLSearchParams({\n        ...typeof input.since === "string" && input.since ? { since: input.since } : {},\n        ...demo ? { demo: "1" } : {}\n      });\n      return { overview: await api("/api/overview?" + query.toString()) };\n    }\n    if (name === "board.open") {\n      if (demo) return w().demoNoOpen;\n      const number = typeof input.number === "number" ? input.number : void 0;\n      const target = typeof input.botId === "string" && input.botId ? input.botId : botId;\n      if (door) return openThroughPlugin(target, number);\n      location.assign(number === void 0 ? `orca://bot/${encodeURIComponent(target)}` : itemLink(target, number));\n      return w().opening;\n    }\n    return null;\n  }\n  var light = matchMedia("(prefers-color-scheme: light)");\n  var theme = () => document.documentElement.classList.toggle("light", light.matches);\n  light.addEventListener("change", theme);\n  theme();\n  Object.assign(globalThis, {\n    kfbPicker: () => picker(bots, botId, params),\n    kfbSelectBot: (id) => {\n      pendingBot = id;\n    },\n    orca: {\n      document: {\n        async get() {\n          const chosen = pendingBot;\n          await ready;\n          const target = chosen ?? botId;\n          if (!key) throw tradeError ?? failed(w().noKey, "key");\n          const list = demo ? { bots: demoOverview().bots.map(({ id, name }) => ({ id, name })) } : await api("/api/bots");\n          if (chosen !== pendingBot) throw Error(w().missingBot);\n          pendingBot = null;\n          const selected = list.bots.find((b) => b.id === target);\n          const found = selected ?? (!target || demo && !chosen ? list.bots[0] : void 0);\n          awaitingRoster = !found && !chosen && !!list.incomplete;\n          const bot = found ?? (awaitingRoster ? { id: target || "unavailable", name: "Kanban" } : void 0);\n          if (!bot) throw Error(target ? w().missingBot : w().noBots);\n          if (retired.signal.aborted) throw Error(w().demoChanged);\n          if (demo && !selected && target) forgetBot();\n          bots = list.bots;\n          botId = bot.id;\n          if (chosen) {\n            params.set("bot", botId);\n            history.replaceState(null, "", location.pathname + location.search + "#" + params.toString());\n          }\n          document.title = `${bot.name} \\xB7 Kanban`;\n          const text = serializeBoardFile({ bot: bot.name, botId: bot.id, ...demo ? { demo: true } : {} });\n          return { content: { kind: "text", text } };\n        },\n        onDidChange: () => () => void 0\n      },\n      storage: viewStorage(() => awaitingRoster),\n      plugin: {\n        request,\n        on(event, listener) {\n          const timer = setInterval(() => {\n            if (event === "board.changed" && !document.hidden) listener({ botId, rev: "poll" });\n          }, POLL_MS);\n          return () => clearInterval(timer);\n        }\n      }\n    }\n  });\n\n  // ui/age.ts\n  function age(at, now, locale) {\n    if (!at) return "";\n    const seconds = Math.max(0, Math.round((now - at) / 1e3));\n    const unit = (n, name) => new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short" }).format(n);\n    if (seconds < 60) return unit(seconds, "second");\n    if (seconds < 3600) return unit(Math.round(seconds / 60), "minute");\n    if (seconds < 86400) return unit(Math.round(seconds / 3600), "hour");\n    return unit(Math.round(seconds / 86400), "day");\n  }\n  var clock = (at, locale) => new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });\n\n  // ui/agents-types.ts\n  var needKey = (bot, need) => bot.hostKey === "local" ? `${bot.id}:${need.uid}` : JSON.stringify([bot.hostKey, bot.id, need.uid]);\n  var extrasOf = (bot) => bot;\n  var inOrcaOnly = (row) => row.state === "needs_orca" || row.state === "needs_you" && !!row.prompt;\n  var needsCount = (overview) => overview.bots.reduce((n, b) => n + b.needs.length + b.agents.filter((a) => a.state === "needs_orca").length, 0);\n  var incomplete = (o) => o.incomplete || o.bots.some((b) => !b.ok || b.live?.ok === false);\n  var quietMs = (overview, fallbackSeconds = 5) => Math.max(20, 3 * (overview.poll ?? fallbackSeconds)) * 1e3;\n  function quiet(overview, now) {\n    const limit = quietMs(overview);\n    const label = (b) => b.host ?? "";\n    const named = (bots2) => [...new Set(bots2.map(label).filter(Boolean))];\n    const dataAt = overview.dataAt ?? overview.at;\n    if (now - dataAt > limit) return { since: dataAt, computers: named(overview.bots) };\n    const old = overview.bots.filter((b) => !b.ok && b.lastOkAt !== void 0 && now - b.lastOkAt > limit);\n    if (!old.length) return null;\n    return { since: Math.min(...old.map((b) => b.lastOkAt)), computers: named(old) };\n  }\n\n  // src/core/answer.ts\n  var LIMITS = { text: 2e3, lines: 40, label: 200, id: 128, choices: 20, index: 99 };\n  var GUARD_MS = 800;\n  var QUIET_AFTER_MS = 5 * 6e4;\n  function cleanText(raw) {\n    const text = raw.replace(/\\r\\n?/g, "\\n").normalize("NFC").trim();\n    if (/[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\u202A-\u202E\u2066-\u2069]/.test(text)) return { ok: false };\n    if (text.length < 1 || text.length > LIMITS.text || text.split("\\n").length > LIMITS.lines) return { ok: false };\n    return { ok: true, text };\n  }\n\n  // ui/answer-state.ts\n  var blank = (eventId, signature) => ({\n    signature,\n    eventId,\n    own: false,\n    picks: {},\n    text: "",\n    stage: "edit",\n    requestId: null,\n    since: 0,\n    sentAt: null,\n    note: null,\n    wait: 0\n  });\n  var NOTES = {\n    no_session: "blocked",\n    answers_off: "off",\n    read_only_session: "blocked",\n    text_off: "textOff",\n    demo: "demo",\n    not_waiting: "notWaiting",\n    no_such_item: "notWaiting",\n    no_such_bot: "notWaiting",\n    question_changed: "changed",\n    reply_changed: "changed",\n    duplicate: "duplicate",\n    busy: "busy",\n    rate_limited: "rate",\n    not_sent: "notSent",\n    no_workspace: "noWorkspace",\n    bad_request: "bad"\n  };\n  var newId = () => {\n    const bytes = crypto.getRandomValues(new Uint8Array(16));\n    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");\n  };\n  function createAnswers(o) {\n    const drafts = /* @__PURE__ */ new Map();\n    const id = o.id ?? newId;\n    function draftOf(key2, question) {\n      let d = drafts.get(key2);\n      const eventId = question?.eventId ?? null;\n      const signature = JSON.stringify(question);\n      if (!d) drafts.set(key2, d = blank(eventId, signature));\n      else if (d.signature !== signature) {\n        const had = d.stage !== "edit" || Object.keys(d.picks).length > 0;\n        d = { ...blank(eventId, signature), text: d.text, own: d.own && d.text !== "", note: had ? "changed" : null };\n        drafts.set(key2, d);\n      }\n      return d;\n    }\n    const words2 = (d, q) => d.own || q.decisions.length === 0;\n    const complete = (d, q) => words2(d, q) ? cleanText(d.text).ok : q.decisions.length > 0 && q.decisions.every((_, i) => (d.picks[i]?.length ?? 0) > 0);\n    function settle(d, q) {\n      if (d.stage === "sending" || d.stage === "sent") return;\n      d.stage = complete(d, q) ? "confirm" : "edit";\n      d.since = o.now();\n      d.note = words2(d, q) && d.text.length && d.stage === "edit" ? "bad" : null;\n      o.changed();\n      if (d.stage === "confirm") setTimeout(o.changed, GUARD_MS + 30);\n    }\n    const busy = (d) => d.stage === "sending" || d.stage === "sent" || d.stage === "unknown";\n    function payload(bot, need, d, requestId) {\n      const q = need.question;\n      if (!q?.eventId) return null;\n      const base = {\n        requestId,\n        hostKey: bot.hostKey,\n        botId: bot.id,\n        item: { number: need.number, uid: need.uid },\n        question: { eventId: q.eventId, ...q.digest ? { digest: q.digest } : {} }\n      };\n      if (words2(d, q)) return { ...base, text: d.text };\n      return {\n        ...base,\n        choices: Object.entries(d.picks).flatMap(\n          ([decision, replies]) => replies.map((reply) => ({\n            decision: Number(decision),\n            reply,\n            label: q.decisions[Number(decision)]?.replies[reply]?.label ?? ""\n          }))\n        )\n      };\n    }\n    async function post(key2, bot, need, d, requestId) {\n      const body = payload(bot, need, d, requestId);\n      if (!body) return;\n      if (d.stage === "unknown") body.check = true;\n      const stale = () => drafts.get(key2) !== d || d.requestId !== requestId;\n      d.stage = "sending";\n      d.note = null;\n      d.requestId = requestId;\n      o.changed();\n      let reply;\n      try {\n        reply = await o.request(body);\n      } catch {\n        if (stale()) return;\n        d.stage = "unknown";\n        o.changed();\n        return;\n      }\n      if (stale()) return;\n      const out = reply.body;\n      if (out.outcome === "sent") {\n        d.stage = "sent";\n        d.sentAt = out.sentAt;\n      } else if (out.outcome === "unknown" || body.check) d.stage = "unknown";\n      else {\n        d.note = NOTES[out.code] ?? "bad";\n        d.wait = out.retryAfter ?? 0;\n        if (out.code === "question_changed" || out.code === "reply_changed") {\n          d.picks = {};\n          d.stage = "edit";\n          d.requestId = null;\n        } else d.stage = d.note === "blocked" || d.note === "notWaiting" || d.note === "duplicate" ? "edit" : complete(d, need.question) ? "confirm" : "edit";\n        d.since = o.now();\n        if (d.stage === "confirm") setTimeout(o.changed, GUARD_MS + 30);\n      }\n      o.changed();\n    }\n    return {\n      draftOf,\n      clear: () => drafts.clear(),\n      complete,\n      words: words2,\n      busy,\n      peek: (key2) => drafts.get(key2),\n      pick(key2, q, decision, reply) {\n        const d = draftOf(key2, q);\n        if (busy(d) || d.own) return;\n        const multi = q.decisions[decision]?.multi === true;\n        const now = d.picks[decision] ?? [];\n        d.picks[decision] = now.includes(reply) ? now.filter((r) => r !== reply) : multi ? [...now, reply] : [reply];\n        if (d.picks[decision].length === 0) delete d.picks[decision];\n        settle(d, q);\n      },\n      own(key2, q, on) {\n        const d = draftOf(key2, q);\n        if (busy(d)) return;\n        d.own = on;\n        d.picks = {};\n        settle(d, q);\n      },\n      type(key2, q, text) {\n        const d = draftOf(key2, q);\n        if (busy(d)) return;\n        d.text = text.slice(0, LIMITS.text * 2);\n        settle(d, q);\n      },\n      reset(key2, q) {\n        const d = draftOf(key2, q);\n        if (busy(d)) return;\n        Object.assign(d, blank(d.eventId, d.signature));\n        o.changed();\n      },\n      /** "Send answer": ignored while the guard runs, and never from a key press (it is a click handler only). */\n      send(key2, bot, need) {\n        const d = draftOf(key2, need.question);\n        if (need.answered || d.stage !== "confirm" || o.now() - d.since < GUARD_MS || !o.online()) return;\n        void post(key2, bot, need, d, id());\n      },\n      /** "Check delivery" and "Try again" after an unconfirmed send repeat the same request id. */\n      check(key2, bot, need) {\n        const d = draftOf(key2, need.question);\n        if (need.answered?.outcome === "sent" || d.stage !== "unknown" || !d.requestId) return;\n        void post(key2, bot, need, d, d.requestId);\n      },\n      forget(key2) {\n        drafts.delete(key2);\n      }\n    };\n  }\n\n  // ui/keyed.ts\n  var pinned = (el) => el.dataset.pinned === "1" || el.contains(document.activeElement);\n  function reconcile(parent, items, spec, cache) {\n    const wanted = /* @__PURE__ */ new Set();\n    const order = [];\n    for (const item of items) {\n      const key2 = spec.key(item);\n      wanted.add(key2);\n      let el = cache.get(key2);\n      if (!el) {\n        el = spec.make(item);\n        el.dataset.key = key2;\n        cache.set(key2, el);\n      }\n      spec.update(el, item);\n      order.push(el);\n    }\n    for (const [key2, el] of cache)\n      if (!wanted.has(key2)) {\n        el.remove();\n        cache.delete(key2);\n      }\n    const here = Array.from(parent.children).filter((c) => wanted.has(c.dataset.key ?? ""));\n    const slots = new Array(order.length);\n    const fixed = /* @__PURE__ */ new Set();\n    for (const el of order) {\n      const index = here.indexOf(el);\n      if (index >= 0 && pinned(el)) {\n        slots[Math.min(index, order.length - 1)] = el;\n        fixed.add(el);\n      }\n    }\n    const rest = order.filter((el) => !fixed.has(el));\n    for (let i = 0; i < slots.length; i++) slots[i] ??= rest.shift();\n    let before = null;\n    for (let i = slots.length - 1; i >= 0; i--) {\n      const el = slots[i];\n      if (!fixed.has(el) && (el.parentNode !== parent || el.nextSibling !== before)) parent.insertBefore(el, before);\n      before = el;\n    }\n  }\n  function setText(el, text) {\n    if (el.textContent !== text) el.textContent = text;\n  }\n\n  // ui/agent-row.ts\n  function glyph(state) {\n    switch (state) {\n      case "needs_you":\n        return icon("question", "g-needs");\n      case "needs_orca":\n        return icon("lock", "g-needs");\n      case "working":\n        return statusGlyph("working", 0.5);\n      case "quiet":\n        return statusGlyph("working", 0.25);\n      case "watching":\n        return icon("clock", "g-wait");\n      case "waiting":\n        return icon("clock", "g-wait");\n      case "failed":\n        return statusGlyph("failed", 1);\n      case "interrupted":\n        return icon("block", "g-bad");\n      case "never_started":\n        return statusGlyph("missing", 0);\n      case "done":\n        return statusGlyph("done", 1);\n      default:\n        return statusGlyph("planned", 0);\n    }\n  }\n  function stateWord(w2, row, now, locale) {\n    const word = {\n      needs_you: w2.sNeedsYou,\n      needs_orca: w2.sNeedsOrca,\n      working: w2.sWorking,\n      quiet: fill(w2.sQuiet, { n: age(row.updatedAt, now, locale) }),\n      watching: w2.sWatching,\n      waiting: w2.sWaiting,\n      failed: w2.sFailed,\n      interrupted: w2.sInterrupted,\n      never_started: w2.sNeverStarted,\n      idle: w2.sIdle,\n      done: w2.sDone\n    };\n    return word[row.state];\n  }\n  function stateTime(row, now, locale) {\n    const quiet2 = row.state === "quiet";\n    const at = quiet2 ? null : row.state === "working" || row.state === "watching" ? row.updatedAt : row.since ?? row.updatedAt;\n    return age(at, now, locale);\n  }\n  var askedLine = (row, w2) => `${row.askedBy === "board" ? w2.boardAnswered : w2.asked} ${row.asked}`;\n  function detail(row, w2) {\n    if (row.tool && row.state === "working") return ["tool", `${row.tool.name}\\0${row.tool.input}`];\n    if (row.reason) return ["reason", `${w2.reasonLine} ${row.reason}`];\n    if (row.waitsOn) return ["text", `${w2.waitsOnLine} ${row.waitsOn}`];\n    if (row.asked && (row.state === "needs_you" || row.state === "needs_orca")) return ["text", askedLine(row, w2)];\n    if (row.tool) return ["tool", `${row.tool.name}\\0${row.tool.input}`];\n    if (row.said) return ["text", `${w2.said} ${row.said}`];\n    return null;\n  }\n  function makeRow() {\n    return h(\n      "div.arow",\n      null,\n      h(\n        "div.l1",\n        null,\n        h("span.glyph-slot"),\n        h("span.kind-slot"),\n        h("strong.a-title"),\n        h("span.tag.a-agent"),\n        h("span.a-kids"),\n        h("span.spacer"),\n        h("span.a-word"),\n        h("span.a-when")\n      ),\n      h("div.l2", null, h("span.a-num"), h("span.a-detail"), h("span.spacer"), h("span.a-action"))\n    );\n  }\n  function updateRow(el, ctx, bot, row) {\n    const { w: w2, now, locale } = ctx;\n    el.className = `arow s-${row.state} k-${row.kind}${row.parent ? " indent" : ""}`;\n    const sig = `${row.state}|${row.kind}`;\n    const slot = el.querySelector(".glyph-slot");\n    if (slot.getAttribute("data-sig") !== sig) {\n      slot.setAttribute("data-sig", sig);\n      slot.replaceChildren(glyph(row.state));\n      el.querySelector(".kind-slot").replaceChildren(\n        icon(row.kind === "home" ? "home" : row.kind === "chat" ? "chat" : "branch", "kind")\n      );\n    }\n    setText(el.querySelector(".a-title"), row.kind === "home" ? w2.home : row.title);\n    const tag = el.querySelector(".a-agent");\n    tag.hidden = !row.agent;\n    setText(tag, row.agent ?? "");\n    const kids = el.querySelector(".a-kids");\n    kids.hidden = !row.children;\n    setText(kids, row.children ? `+${row.children}` : "");\n    setText(el.querySelector(".a-word"), stateWord(w2, row, now, locale));\n    setText(el.querySelector(".a-when"), stateTime(row, now, locale));\n    setText(el.querySelector(".a-num"), row.item ? `#${row.item.number}` : "");\n    const d = detail(row, w2);\n    const text = el.querySelector(".a-detail");\n    const dsig = d ? d.join("|") : "";\n    if (text.getAttribute("data-sig") !== dsig) {\n      text.setAttribute("data-sig", dsig);\n      if (!d) text.replaceChildren();\n      else if (d[0] === "tool") {\n        const [name, input] = d[1].split("\\0");\n        text.replaceChildren(h("code.tool", null, name), " ", h("span.tool-input", null, input ?? ""));\n      } else text.replaceChildren(d[1]);\n    }\n    const action = el.querySelector(".a-action");\n    const wants = row.state === "needs_you" && row.item ? row.item.number : null;\n    if (action.getAttribute("data-sig") !== String(wants)) {\n      action.setAttribute("data-sig", String(wants));\n      action.replaceChildren(\n        ...wants === null ? [] : [h("button.ans-pill", { type: "button", onclick: () => ctx.act.showNeed(bot, wants) }, w2.answerShort)]\n      );\n    }\n  }\n\n  // src/core/answer-words.ts\n  var en2 = {\n    whySetting: "Answers from the board are switched off in the plugin settings. Answer in Orca.",\n    whyReadOnly: "This page is read-only. With answers enabled, open a new plugin tab or run the floating window command in Orca.",\n    whyDemo: "Demo: nothing is sent.",\n    whyUnsupported: "This page cannot send answers. Answer in Orca.",\n    onUntil: "Answers are on until {t}",\n    on: "Answers are on",\n    block: "Block answers",\n    blockHint: "Block answers in every active tab and window. The plugin setting stays on.",\n    blocked: "Answers are blocked. Open a new plugin tab or run the floating window command in Orca.",\n    ownWords: "Answer in my own words",\n    backToChoices: "Back to the choices",\n    textLabel: "Your answer in your own words",\n    textHint: "Enter makes a new line. Outer spaces are trimmed. Press Send answer to send.",\n    count: "{n} of {max}",\n    to: "To: {bot} \\xB7 #{n} {title}",\n    yours: "Your answer:",\n    sendsTo: "It goes to {bot} as a message about this task (this is not Orca\\u2019s own answer button). Sending does not change the task status. You cannot undo it.",\n    send: "Send answer",\n    sending: "Sending\\u2026",\n    reset: "Reset",\n    sent: "Sent at {t}. Waiting for {bot} to take the answer. The task stays in \\u201CNeeds you\\u201D until the bot moves it.",\n    answered: "The question from {bot} was answered at {t}. Check the task in Orca.",\n    pending: "An answer to this question is awaiting confirmation. Check the task in Orca.",\n    refusedHere: "Your answer was not sent.",\n    quiet: "The question from {bot} is still listed after 5 minutes. Check the task in Orca.",\n    unknown: "Not confirmed. The answer may or may not have reached the bot. Look at the task in Orca before answering again.",\n    check: "Check delivery",\n    openInOrca: "Open in Orca",\n    notSent: "Not sent. Orca did not take the message, so nothing reached the bot.",\n    tryAgain: "Try again",\n    noWorkspace: "Open a workspace in Orca first: the plugin needs one to send from. Nothing was sent.",\n    notWaiting: "The task no longer waits for you. Nothing was sent.",\n    changed: "The bot changed its question. Review the new question.",\n    rate: "Too many answers in a row. Try again in {n} s.",\n    busy: "Your answer was not sent. Another answer for this task is in progress.",\n    duplicate: "An answer for this question was sent or is awaiting confirmation. Nothing more was sent.",\n    off: "Answers from the board are switched off. Nothing was sent.",\n    textOff: "Answering in your own words is switched off in the plugin settings. Nothing was sent.",\n    bad: "Check the answer. Use 1\\u20132000 characters, up to 40 lines and no control characters.",\n    offline: "No connection. Your choice is kept; sending waits until the page is back.",\n    demo: "Demo: nothing is sent.",\n    star: "recommended",\n    pickMany: "any of these",\n    pickOne: "one of these"\n  };\n  var ru2 = {\n    whySetting: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0441 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u0432\\u044B\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B \\u0432 \\u043D\\u0430\\u0441\\u0442\\u0440\\u043E\\u0439\\u043A\\u0430\\u0445 \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0430. \\u041E\\u0442\\u0432\\u0435\\u0442\\u044C\\u0442\\u0435 \\u0432 Orca.",\n    whyReadOnly: "\\u0417\\u0434\\u0435\\u0441\\u044C \\u0434\\u043E\\u0441\\u0442\\u0443\\u043F\\u043D\\u043E \\u0442\\u043E\\u043B\\u044C\\u043A\\u043E \\u0447\\u0442\\u0435\\u043D\\u0438\\u0435. \\u0415\\u0441\\u043B\\u0438 \\u043E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0432\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B, \\u043E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u043D\\u043E\\u0432\\u0443\\u044E \\u0432\\u043A\\u043B\\u0430\\u0434\\u043A\\u0443 \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0430 \\u0438\\u043B\\u0438 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442\\u0435 \\u043E\\u043A\\u043D\\u043E \\u043A\\u043E\\u043C\\u0430\\u043D\\u0434\\u043E\\u0439 \\u0438\\u0437 Orca.",\n    whyDemo: "\\u0414\\u0435\\u043C\\u043E: \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u0435\\u0442\\u0441\\u044F.",\n    whyUnsupported: "\\u0421 \\u044D\\u0442\\u043E\\u0439 \\u0441\\u0442\\u0440\\u0430\\u043D\\u0438\\u0446\\u044B \\u043D\\u0435\\u043B\\u044C\\u0437\\u044F \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u0438\\u0442\\u044C \\u043E\\u0442\\u0432\\u0435\\u0442. \\u041E\\u0442\\u0432\\u0435\\u0442\\u044C\\u0442\\u0435 \\u0432 Orca.",\n    onUntil: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0432\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B \\u0434\\u043E {t}",\n    on: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0432\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B",\n    block: "\\u0417\\u0430\\u0431\\u043B\\u043E\\u043A\\u0438\\u0440\\u043E\\u0432\\u0430\\u0442\\u044C",\n    blockHint: "\\u0417\\u0430\\u0431\\u043B\\u043E\\u043A\\u0438\\u0440\\u043E\\u0432\\u0430\\u0442\\u044C \\u043E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0432\\u043E \\u0432\\u0441\\u0435\\u0445 \\u043E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044B\\u0445 \\u0432\\u043A\\u043B\\u0430\\u0434\\u043A\\u0430\\u0445 \\u0438 \\u043E\\u043A\\u043D\\u0430\\u0445. \\u041D\\u0430\\u0441\\u0442\\u0440\\u043E\\u0439\\u043A\\u0430 \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0430 \\u043E\\u0441\\u0442\\u0430\\u043D\\u0435\\u0442\\u0441\\u044F \\u0432\\u043A\\u043B\\u044E\\u0447\\u0451\\u043D\\u043D\\u043E\\u0439.",\n    blocked: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0437\\u0430\\u0431\\u043B\\u043E\\u043A\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u044B. \\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u043D\\u043E\\u0432\\u0443\\u044E \\u0432\\u043A\\u043B\\u0430\\u0434\\u043A\\u0443 \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0430 \\u0438\\u043B\\u0438 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442\\u0435 \\u043E\\u043A\\u043D\\u043E \\u043A\\u043E\\u043C\\u0430\\u043D\\u0434\\u043E\\u0439 \\u0438\\u0437 Orca.",\n    ownWords: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u0438\\u0442\\u044C \\u0441\\u0432\\u043E\\u0438\\u043C\\u0438 \\u0441\\u043B\\u043E\\u0432\\u0430\\u043C\\u0438",\n    backToChoices: "\\u0412\\u0435\\u0440\\u043D\\u0443\\u0442\\u044C\\u0441\\u044F \\u043A \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u0430\\u043C",\n    textLabel: "\\u0412\\u0430\\u0448 \\u043E\\u0442\\u0432\\u0435\\u0442 \\u0441\\u0432\\u043E\\u0438\\u043C\\u0438 \\u0441\\u043B\\u043E\\u0432\\u0430\\u043C\\u0438",\n    textHint: "Enter \\u043F\\u0435\\u0440\\u0435\\u043D\\u043E\\u0441\\u0438\\u0442 \\u0441\\u0442\\u0440\\u043E\\u043A\\u0443. \\u041F\\u0440\\u043E\\u0431\\u0435\\u043B\\u044B \\u043F\\u043E \\u043A\\u0440\\u0430\\u044F\\u043C \\u0443\\u0434\\u0430\\u043B\\u044F\\u044E\\u0442\\u0441\\u044F. \\u0414\\u043B\\u044F \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043A\\u0438 \\u043D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\xAB\\u041E\\u0442\\u043F\\u0440\\u0430\\u0432\\u0438\\u0442\\u044C \\u043E\\u0442\\u0432\\u0435\\u0442\\xBB.",\n    count: "{n} \\u0438\\u0437 {max}",\n    to: "\\u041A\\u043E\\u043C\\u0443: {bot} \\xB7 #{n} {title}",\n    yours: "\\u0412\\u0430\\u0448 \\u043E\\u0442\\u0432\\u0435\\u0442:",\n    sendsTo: "\\u0423\\u0439\\u0434\\u0451\\u0442 \\u0431\\u043E\\u0442\\u0443 {bot} \\u0441\\u043E\\u043E\\u0431\\u0449\\u0435\\u043D\\u0438\\u0435\\u043C \\u043A \\u044D\\u0442\\u043E\\u0439 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0435 (\\u044D\\u0442\\u043E \\u043D\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0430 \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430 \\u0441\\u0430\\u043C\\u043E\\u0439 Orca). \\u0421\\u0442\\u0430\\u0442\\u0443\\u0441 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0438 \\u043D\\u0435 \\u0438\\u0437\\u043C\\u0435\\u043D\\u0438\\u0442\\u0441\\u044F \\u043E\\u0442 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043A\\u0438. \\u041E\\u0442\\u043C\\u0435\\u043D\\u0438\\u0442\\u044C \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043A\\u0443 \\u043D\\u0435\\u043B\\u044C\\u0437\\u044F.",\n    send: "\\u041E\\u0442\\u043F\\u0440\\u0430\\u0432\\u0438\\u0442\\u044C \\u043E\\u0442\\u0432\\u0435\\u0442",\n    sending: "\\u041E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u0435\\u043C\\u2026",\n    reset: "\\u0421\\u0431\\u0440\\u043E\\u0441\\u0438\\u0442\\u044C",\n    sent: "\\u041E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E \\u0432 {t}. \\u0416\\u0434\\u0451\\u043C, \\u043A\\u043E\\u0433\\u0434\\u0430 {bot} \\u0432\\u043E\\u0437\\u044C\\u043C\\u0451\\u0442 \\u043E\\u0442\\u0432\\u0435\\u0442. \\u0417\\u0430\\u0434\\u0430\\u0447\\u0430 \\u043E\\u0441\\u0442\\u0430\\u043D\\u0435\\u0442\\u0441\\u044F \\u0432 \\xAB\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441\\xBB, \\u043F\\u043E\\u043A\\u0430 \\u0431\\u043E\\u0442 \\u0435\\u0451 \\u043D\\u0435 \\u043F\\u0435\\u0440\\u0435\\u0432\\u0435\\u0434\\u0451\\u0442.",\n    answered: "\\u041D\\u0430 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441 \\u043E\\u0442 {bot} \\u0443\\u0436\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0442\\u0438\\u043B\\u0438 \\u0432 {t}. \\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443 \\u0432 Orca.",\n    pending: "\\u041E\\u0442\\u0432\\u0435\\u0442 \\u043D\\u0430 \\u044D\\u0442\\u043E\\u0442 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441 \\u0436\\u0434\\u0451\\u0442 \\u043F\\u043E\\u0434\\u0442\\u0432\\u0435\\u0440\\u0436\\u0434\\u0435\\u043D\\u0438\\u044F. \\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443 \\u0432 Orca.",\n    refusedHere: "\\u0412\\u0430\\u0448 \\u043E\\u0442\\u0432\\u0435\\u0442 \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D.",\n    quiet: "\\u0412\\u043E\\u043F\\u0440\\u043E\\u0441 \\u043E\\u0442 {bot} \\u0432\\u0441\\u0451 \\u0435\\u0449\\u0451 \\u0432 \\u0441\\u043F\\u0438\\u0441\\u043A\\u0435 \\u0441\\u043F\\u0443\\u0441\\u0442\\u044F 5 \\u043C\\u0438\\u043D\\u0443\\u0442. \\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443 \\u0432 Orca.",\n    unknown: "\\u041D\\u0435 \\u043F\\u043E\\u0434\\u0442\\u0432\\u0435\\u0440\\u0436\\u0434\\u0435\\u043D\\u043E. \\u041E\\u0442\\u0432\\u0435\\u0442 \\u043C\\u043E\\u0433 \\u0434\\u043E\\u0439\\u0442\\u0438, \\u0430 \\u043C\\u043E\\u0433 \\u0438 \\u043D\\u0435\\u0442. \\u041F\\u043E\\u0441\\u043C\\u043E\\u0442\\u0440\\u0438\\u0442\\u0435 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443 \\u0432 Orca, \\u043F\\u0440\\u0435\\u0436\\u0434\\u0435 \\u0447\\u0435\\u043C \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0442\\u044C \\u0441\\u043D\\u043E\\u0432\\u0430.",\n    check: "\\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u0438\\u0442\\u044C \\u0434\\u043E\\u0441\\u0442\\u0430\\u0432\\u043A\\u0443",\n    openInOrca: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044C \\u0432 Orca",\n    notSent: "\\u041D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E. Orca \\u043D\\u0435 \\u043F\\u0440\\u0438\\u043D\\u044F\\u043B\\u0430 \\u0441\\u043E\\u043E\\u0431\\u0449\\u0435\\u043D\\u0438\\u0435, \\u0434\\u043E \\u0431\\u043E\\u0442\\u0430 \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u0434\\u043E\\u0448\\u043B\\u043E.",\n    tryAgain: "\\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C",\n    noWorkspace: "\\u0421\\u043D\\u0430\\u0447\\u0430\\u043B\\u0430 \\u043E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0432 Orca \\u043B\\u044E\\u0431\\u043E\\u0435 \\u0440\\u0430\\u0431\\u043E\\u0447\\u0435\\u0435 \\u043F\\u0440\\u043E\\u0441\\u0442\\u0440\\u0430\\u043D\\u0441\\u0442\\u0432\\u043E: \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0443 \\u043D\\u0443\\u0436\\u043D\\u043E \\u043E\\u0442\\u043A\\u0443\\u0434\\u0430 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u0442\\u044C. \\u041D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E.",\n    notWaiting: "\\u0417\\u0430\\u0434\\u0430\\u0447\\u0430 \\u0431\\u043E\\u043B\\u044C\\u0448\\u0435 \\u043D\\u0435 \\u0436\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441. \\u041D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E.",\n    changed: "\\u0411\\u043E\\u0442 \\u0438\\u0437\\u043C\\u0435\\u043D\\u0438\\u043B \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441. \\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435 \\u043D\\u043E\\u0432\\u044B\\u0439 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441.",\n    rate: "\\u0421\\u043B\\u0438\\u0448\\u043A\\u043E\\u043C \\u043C\\u043D\\u043E\\u0433\\u043E \\u043E\\u0442\\u0432\\u0435\\u0442\\u043E\\u0432 \\u043F\\u043E\\u0434\\u0440\\u044F\\u0434. \\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u0435 \\u0447\\u0435\\u0440\\u0435\\u0437 {n} \\u0441.",\n    busy: "\\u0412\\u0430\\u0448 \\u043E\\u0442\\u0432\\u0435\\u0442 \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D. \\u0414\\u0440\\u0443\\u0433\\u043E\\u0439 \\u043E\\u0442\\u0432\\u0435\\u0442 \\u043F\\u043E \\u044D\\u0442\\u043E\\u0439 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0435 \\u0443\\u0436\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u0435\\u0442\\u0441\\u044F.",\n    duplicate: "\\u041E\\u0442\\u0432\\u0435\\u0442 \\u043D\\u0430 \\u044D\\u0442\\u043E\\u0442 \\u0432\\u043E\\u043F\\u0440\\u043E\\u0441 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D \\u0438\\u043B\\u0438 \\u0436\\u0434\\u0451\\u0442 \\u043F\\u043E\\u0434\\u0442\\u0432\\u0435\\u0440\\u0436\\u0434\\u0435\\u043D\\u0438\\u044F. \\u0411\\u043E\\u043B\\u044C\\u0448\\u0435 \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E.",\n    off: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0441 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u0432\\u044B\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B. \\u041D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E.",\n    textOff: "\\u041E\\u0442\\u0432\\u0435\\u0442 \\u0441\\u0432\\u043E\\u0438\\u043C\\u0438 \\u0441\\u043B\\u043E\\u0432\\u0430\\u043C\\u0438 \\u0432\\u044B\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D \\u0432 \\u043D\\u0430\\u0441\\u0442\\u0440\\u043E\\u0439\\u043A\\u0430\\u0445 \\u043F\\u043B\\u0430\\u0433\\u0438\\u043D\\u0430. \\u041D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u0435\\u043D\\u043E.",\n    bad: "\\u041F\\u0440\\u043E\\u0432\\u0435\\u0440\\u044C\\u0442\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0442. \\u0412\\u0432\\u0435\\u0434\\u0438\\u0442\\u0435 \\u043E\\u0442 1 \\u0434\\u043E 2000 \\u0441\\u0438\\u043C\\u0432\\u043E\\u043B\\u043E\\u0432, \\u0434\\u043E 40 \\u0441\\u0442\\u0440\\u043E\\u043A, \\u0431\\u0435\\u0437 \\u0443\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u044E\\u0449\\u0438\\u0445 \\u0441\\u0438\\u043C\\u0432\\u043E\\u043B\\u043E\\u0432.",\n    offline: "\\u041D\\u0435\\u0442 \\u0441\\u0432\\u044F\\u0437\\u0438. \\u0412\\u0430\\u0448 \\u0432\\u044B\\u0431\\u043E\\u0440 \\u0441\\u043E\\u0445\\u0440\\u0430\\u043D\\u0451\\u043D; \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043A\\u0430 \\u0436\\u0434\\u0451\\u0442, \\u043F\\u043E\\u043A\\u0430 \\u0441\\u0442\\u0440\\u0430\\u043D\\u0438\\u0446\\u0430 \\u0432\\u0435\\u0440\\u043D\\u0451\\u0442\\u0441\\u044F.",\n    demo: "\\u0414\\u0435\\u043C\\u043E: \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u043B\\u044F\\u0435\\u0442\\u0441\\u044F.",\n    star: "\\u0440\\u0435\\u043A\\u043E\\u043C\\u0435\\u043D\\u0434\\u0443\\u0435\\u0442\\u0441\\u044F",\n    pickMany: "\\u043B\\u044E\\u0431\\u044B\\u0435 \\u0438\\u0437 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432",\n    pickOne: "\\u043E\\u0434\\u0438\\u043D \\u0438\\u0437 \\u0432\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u043E\\u0432"\n  };\n  function answerWords(locale) {\n    const russian = locale?.toLowerCase().startsWith("ru");\n    const words2 = russian ? ru2 : en2;\n    if (!runsInWindow()) return words2;\n    const hint = russian ? "\\u0417\\u0434\\u0435\\u0441\\u044C \\u0434\\u043E\\u0441\\u0442\\u0443\\u043F\\u043D\\u043E \\u0442\\u043E\\u043B\\u044C\\u043A\\u043E \\u0447\\u0442\\u0435\\u043D\\u0438\\u0435. \\u0415\\u0441\\u043B\\u0438 \\u043E\\u0442\\u0432\\u0435\\u0442\\u044B \\u0432\\u043A\\u043B\\u044E\\u0447\\u0435\\u043D\\u044B, \\u0441\\u043D\\u043E\\u0432\\u0430 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442\\u0435 \\u043A\\u043E\\u043C\\u0430\\u043D\\u0434\\u0443 \\xABOpen Kanban for Bot in the floating window\\xBB \\u0432 Orca." : "This window is read-only. With answers enabled, run \\u201COpen Kanban for Bot in the floating window\\u201D in Orca again.";\n    return { ...words2, whyReadOnly: hint, blocked: hint };\n  }\n\n  // ui/answer-box.ts\n  var answerable = (ctx, need) => ctx.overview.answers.mode !== "off" && !!need.question?.eventId && need.question.decisions.length > 0;\n  var asks = (ctx, need) => ctx.overview.answers.mode !== "off" && !!need.question?.eventId && (need.question.decisions.length > 0 || ctx.overview.answers.mode === "text");\n  var recipient = (bot) => bot.host ? `${bot.name} \\xB7 ${bot.host}` : bot.name;\n  var fulls = /* @__PURE__ */ new WeakMap();\n  function makeAnswer() {\n    const el = h("div.need-answer", null, h("p.ans-why"), h("p.ans-receipt", { role: "status" }));\n    fulls.set(el, makeControls());\n    return el;\n  }\n  function makeControls() {\n    return h(\n      "div.ans-full",\n      null,\n      h("button.link.ans-own", { type: "button" }),\n      h(\n        "div.ans-text",\n        null,\n        h("label.ans-label", null, h("span.ans-label-text"), h("textarea", { rows: 4, maxlength: LIMITS.text * 2, spellcheck: "true" })),\n        h("p.ans-hint"),\n        h("p.ans-count")\n      ),\n      h(\n        "div.ans-strip",\n        { role: "group" },\n        h("p.ans-to"),\n        h("p.ans-yours"),\n        h("p.ans-goes"),\n        h(\n          "div.ans-actions",\n          null,\n          h("button.ghost.ans-reset", { type: "button" }),\n          h("span.spacer"),\n          h("button.primary.ans-send", { type: "button" })\n        )\n      ),\n      h("p.ans-result", { role: "status" }),\n      h("div.ans-result-actions")\n    );\n  }\n  function summary(need, d, own) {\n    const q = need.question;\n    if (own) {\n      const clean = cleanText(d.text);\n      return clean.ok ? clean.text : "";\n    }\n    return Object.keys(d.picks).map(Number).sort((a, b) => a - b).map((i) => {\n      const labels = [...d.picks[i] ?? []].sort((a, b) => a - b).map((r) => q.decisions[i]?.replies[r]?.label ?? "").join(", ");\n      return q.decisions.length > 1 ? `${q.decisions[i]?.question ?? ""} \\u2192 ${labels}` : labels;\n    }).join("\\n");\n  }\n  var noteText = (a, d) => {\n    if (!d.note) return "";\n    if (d.note === "rate") return fill(a.rate, { n: d.wait || 60 });\n    return a[d.note];\n  };\n  function syncAnswer(el, ctx, bot, need) {\n    const a = answerWords(ctx.locale);\n    const q = need.question;\n    const key2 = needKey(bot, need);\n    const mode = ctx.overview.answers;\n    const on = asks(ctx, need);\n    const d = ctx.answers.draftOf(key2, q);\n    const full = fulls.get(el);\n    if (on !== full.isConnected) {\n      if (on) el.appendChild(full);\n      else full.remove();\n    }\n    const get = (sel) => (sel === ".ans-why" ? el : full).querySelector(sel);\n    const settled = need.answered && need.answered.eventId === q?.eventId ? need.answered : null;\n    if (settled && d.stage === "confirm") {\n      d.stage = "edit";\n      d.picks = {};\n    }\n    if (d.stage === "sent" || settled && d.stage === "edit") {\n      d.text = "";\n      d.picks = {};\n    }\n    const earlier = !!settled && d.stage === "edit";\n    const editing = !earlier && (d.stage === "sending" || !ctx.answers.busy(d));\n    const why = get(".ans-why");\n    const reason = mode.why === "demo" ? a.whyDemo : mode.why === "setting" ? a.whySetting : mode.why === "unsupported" ? a.whyUnsupported : a.whyReadOnly;\n    why.hidden = on || mode.mode !== "off" || !q;\n    setText(why, reason);\n    const text = mode.mode === "text" && !!q?.eventId;\n    const hasChoices = !!q?.decisions.length;\n    const showText = on && text && (d.own || !hasChoices) && editing;\n    const own = get(".ans-own");\n    own.hidden = !(on && text && hasChoices) || !editing;\n    own.disabled = d.stage === "sending";\n    setText(own, d.own ? a.backToChoices : a.ownWords);\n    own.onclick = () => q && ctx.answers.own(key2, q, !d.own);\n    const box = get(".ans-text");\n    box.hidden = !showText;\n    const area = box.querySelector("textarea");\n    area.disabled = d.stage === "sending";\n    area.setAttribute("aria-invalid", String(d.note === "bad"));\n    setText(box.querySelector(".ans-label-text"), a.textLabel);\n    setText(box.querySelector(".ans-hint"), a.textHint);\n    setText(box.querySelector(".ans-count"), fill(a.count, { n: d.text.length, max: LIMITS.text }));\n    if (area.value !== d.text && (!showText || document.activeElement !== area)) area.value = d.text;\n    area.oninput = () => q && ctx.answers.type(key2, q, area.value);\n    el.onkeydown = (event) => {\n      if (event.key === "Escape" && q && d.stage === "confirm") ctx.answers.reset(key2, q);\n    };\n    const strip = get(".ans-strip");\n    const confirm = on && !settled && d.stage === "confirm" && ctx.answers.complete(d, q);\n    strip.hidden = !confirm && d.stage !== "sending";\n    if (strip.hidden) setText(get(".ans-yours"), "");\n    if (!strip.hidden) {\n      setText(get(".ans-to"), fill(a.to, { bot: recipient(bot), n: need.number, title: need.title }));\n      setText(get(".ans-yours"), `${a.yours} ${summary(need, d, ctx.answers.words(d, q))}`);\n      setText(get(".ans-goes"), fill(a.sendsTo, { bot: bot.name }));\n      const send = get(".ans-send");\n      const wait = Date.now() - d.since < GUARD_MS;\n      setText(send, d.stage === "sending" ? a.sending : d.note === "notSent" ? a.tryAgain : a.send);\n      send.disabled = wait || d.stage === "sending" || !ctx.online;\n      send.onclick = (event) => {\n        if (event.detail !== 1) return;\n        if (event.isTrusted) {\n          const stop = (e) => {\n            if (e.detail && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 8) e.stopImmediatePropagation();\n          };\n          document.addEventListener("click", stop, true);\n          setTimeout(() => document.removeEventListener("click", stop, true), GUARD_MS);\n        }\n        ctx.answers.send(key2, bot, need);\n      };\n      const reset = get(".ans-reset");\n      setText(reset, a.reset);\n      reset.disabled = d.stage === "sending";\n      reset.onclick = () => q && ctx.answers.reset(key2, q);\n    }\n    el.closest(".need")?.classList.toggle("frozen", !strip.hidden);\n    const result = get(".ans-result");\n    const acts = get(".ans-result-actions");\n    let line = "";\n    let buttons = [];\n    const open = h("button.ghost", { type: "button", onclick: () => ctx.act.openItem(bot, need.number) }, a.openInOrca);\n    const at = d.stage === "sent" ? d.sentAt ?? Date.now() : settled?.outcome === "sent" ? settled.at : null;\n    if (at === null && (d.stage === "unknown" || settled?.outcome === "unknown" && d.stage === "edit")) {\n      line = d.stage === "unknown" ? a.unknown : a.pending;\n      buttons = [open];\n      if (d.stage === "unknown")\n        buttons.push(\n          h("button.ghost", { type: "button", onclick: (e) => e.detail > 0 && ctx.answers.check(key2, bot, need) }, a.check)\n        );\n    } else if (at !== null) {\n      line = Date.now() - at >= QUIET_AFTER_MS ? fill(a.quiet, { bot: bot.name }) : fill(d.stage === "sent" ? a.sent : a.answered, { t: clock(at, ctx.locale), bot: bot.name });\n      buttons = [open];\n    } else if (d.note && d.stage !== "sending") {\n      line = noteText(a, d);\n    } else if (on && !ctx.online && d.stage === "confirm") line = a.offline;\n    if (settled && d.stage === "edit" && (d.note === "busy" || d.note === "duplicate" || d.note === "notSent"))\n      line = a.refusedHere + " " + line;\n    const receipt = el.querySelector(".ans-receipt");\n    receipt.hidden = on || !line || !settled && d.stage !== "sent" && d.stage !== "unknown";\n    setText(receipt, receipt.hidden ? "" : line);\n    result.hidden = !line;\n    setText(result, line);\n    result.classList.toggle("bad", !!d.note && d.note !== "changed");\n    acts.hidden = buttons.length === 0;\n    if (acts.getAttribute("data-sig") !== buttons.map((b) => b.textContent).join("|") + ctx.locale) {\n      acts.setAttribute("data-sig", buttons.map((b) => b.textContent).join("|") + ctx.locale);\n      acts.replaceChildren(...buttons);\n    } else {\n      const mine = Array.from(acts.children);\n      buttons.forEach((b, i) => mine[i].onclick = b.onclick);\n    }\n  }\n\n  // ui/need-card.ts\n  var initial = (name) => (name.trim()[0] ?? "?").toUpperCase();\n  function tint(name) {\n    let hash = 0;\n    for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) % 360;\n    return String(hash);\n  }\n  function avatar(name) {\n    const el = h("span.avatar", { "aria-hidden": "true" }, initial(name));\n    el.style.setProperty("--hue", tint(name));\n    return el;\n  }\n  function headline(q, title) {\n    if (!q) return title;\n    if (q.gist) return plain(q.gist);\n    const lines = plain(q.text).split("\\n").map((l) => l.trim()).filter(Boolean);\n    return lines.slice(0, 2).join(" ").slice(0, 240) || title;\n  }\n  function questionBox(ctx, bot, need) {\n    const live = answerable(ctx, need);\n    const key2 = needKey(bot, need);\n    const draft = ctx.answers.draftOf(key2, need.question);\n    const locked = ctx.answers.busy(draft) || draft.own || !!(need.answered && need.answered.eventId === need.question?.eventId);\n    const { w: w2 } = ctx;\n    const q = need.question;\n    const box = h("div.q-box");\n    if (!q) {\n      box.appendChild(h("p.q-none", null, w2.noOptions));\n      return box;\n    }\n    const head2 = headline(q, need.title);\n    box.appendChild(h("p.q-head", null, head2));\n    const full = plain(q.text).trim();\n    if (full && full !== head2)\n      box.appendChild(h("details.q-full", null, h("summary", null, w2.fullText), h("pre.q-text", null, full)));\n    q.decisions.forEach((d, di) => {\n      box.appendChild(\n        h(\n          "div.q-decision",\n          null,\n          h("p.d-question", null, h("strong", null, d.question), live ? ` \\xB7 ${d.multi ? w2.chooseMany : w2.chooseOne}` : ""),\n          h(\n            "ul.options",\n            { role: live ? "radiogroup" : "list" },\n            d.replies.map((r, ri) => {\n              const picked = draft.picks[di]?.includes(ri) === true;\n              const body = [\n                h(\n                  "span.opt-body",\n                  null,\n                  h("span.opt-label", null, r.label),\n                  r.detail ? h("span.opt-detail", null, r.detail) : null\n                ),\n                r.recommended ? h("span.opt-rec", null, icon("star"), w2.recommended) : null\n              ];\n              return h(\n                "li.option" + (r.recommended ? ".recommended" : "") + (picked ? ".picked" : ""),\n                null,\n                live ? h(\n                  "button.opt-pick",\n                  {\n                    type: "button",\n                    role: d.multi ? "checkbox" : "radio",\n                    "aria-checked": String(picked),\n                    disabled: locked,\n                    onclick: (e) => e.detail > 0 && ctx.answers.pick(key2, need.question, di, ri)\n                  },\n                  ...body\n                ) : body\n              );\n            })\n          )\n        )\n      );\n    });\n    if (!q.decisions.length) box.appendChild(h("p.q-none", null, asks(ctx, need) ? w2.noOptionsWords : w2.noOptions));\n    else if (!live) box.appendChild(h("p.q-readonly", null, w2.readOnlyNote));\n    if (q.images) {\n      box.appendChild(\n        h(\n          "p.q-images",\n          null,\n          fill(w2.imagesAttached, { n: q.images }) + " ",\n          h("button.link", { type: "button", onclick: () => ctx.act.openItem(bot, need.number) }, w2.open)\n        )\n      );\n    }\n    return box;\n  }\n  function makeNeed(ctx, bot, need) {\n    const { w: w2 } = ctx;\n    return h(\n      "article.need",\n      { tabindex: -1, "aria-label": need.title },\n      h(\n        "header.need-top",\n        null,\n        avatar(bot.name),\n        h("strong.need-bot", null, recipient(bot)),\n        h("span.need-num", null, `#${need.number}`),\n        h("span.need-chat"),\n        h("span.need-wait")\n      ),\n      h("h3.need-title", null, need.title),\n      h("p.need-gist"),\n      h("div.need-body"),\n      makeAnswer(),\n      h(\n        "footer.need-foot",\n        null,\n        h("button.need-toggle", { type: "button", "aria-expanded": "false" }, h("span.nt-label"), icon("down")),\n        h(\n          "button.answer.primary",\n          { type: "button", onclick: () => ctx.act.openItem(bot, need.number) },\n          w2.answer,\n          icon("external")\n        )\n      )\n    );\n  }\n  function updateNeed(el, ctx, bot, need) {\n    const { w: w2, locale, now } = ctx;\n    const chat = el.querySelector(".need-chat");\n    const kind = need.chat?.kind === "home" ? "home" : "chat";\n    const chatSig = need.chat ? `${kind}:${need.chat.title}` : "";\n    if (chat.getAttribute("data-sig") !== chatSig) {\n      chat.setAttribute("data-sig", chatSig);\n      chat.replaceChildren(...need.chat ? [icon(kind), need.chat.kind === "home" ? w2.home : need.chat.title] : []);\n    }\n    setText(el.querySelector(".need-bot"), recipient(bot));\n    setText(el.querySelector(".need-wait"), fill(w2.waitsFor, { t: age(need.since, now, locale) }));\n    setText(el.querySelector(".need-title"), need.title);\n    setText(el.querySelector(".need-gist"), headline(need.question, need.title));\n    const body = el.querySelector(".need-body");\n    const draft = ctx.answers.draftOf(needKey(bot, need), need.question);\n    if (ctx.overview.answers.mode !== "text" && draft.own && !ctx.answers.busy(draft)) {\n      draft.own = false;\n      draft.stage = "edit";\n      draft.picks = {};\n    }\n    const sig = JSON.stringify([need.question, w2.fullText, w2.readOnlyNote, answerable(ctx, need), draft.picks, draft.own, ctx.answers.busy(draft), need.answered ?? null]);\n    if (body.dataset.sig !== sig) {\n      body.dataset.sig = sig;\n      body.replaceChildren(questionBox(ctx, bot, need));\n    }\n    const open = ctx.open.has(needKey(bot, need));\n    el.classList.toggle("open", open);\n    const toggle = el.querySelector(".need-toggle");\n    toggle.setAttribute("aria-expanded", String(open));\n    toggle.onclick = () => ctx.act.toggleNeed(needKey(bot, need));\n    setText(toggle.querySelector(".nt-label"), w2.answerShort);\n    syncAnswer(el.querySelector(".need-answer"), ctx, bot, need);\n  }\n\n  // ui/agents-view.ts\n  var FILTERS = ["needs", "working", "waiting", "failed", "idle"];\n  var answered = (n) => n.answered && n.answered.eventId === n.question?.eventId ? 1 : 0;\n  function createAgentsView() {\n    const chips2 = h("nav.chips");\n    const blocks = h("div.blocks");\n    const cards = h("div.cards");\n    const orcaOnly = h("div.orca-only-list");\n    const colAgents = h("section.col-agents");\n    const colNeeds = h("section.col-needs");\n    const agentsHead = h(\n      "header.ap-head",\n      null,\n      h("span.cdot.cdot-run"),\n      h("strong.ap-title"),\n      h("span.count.agents-count"),\n      h("span.spacer"),\n      h("span.ap-note")\n    );\n    const needsHead = h(\n      "header.ap-head",\n      null,\n      h("span.cdot.cdot-needs"),\n      h("strong.ap-title"),\n      h("span.count.needs-count"),\n      h("span.spacer"),\n      h("span.ap-note")\n    );\n    const others = h("p.others");\n    const answersOn = h(\n      "div.answers-on",\n      { role: "status" },\n      h("span.ao-text"),\n      h("button.ghost.ao-block", { type: "button" })\n    );\n    const empty = h("p.empty-needs", { role: "status" });\n    const orcaTitle = h("h4.only-orca");\n    colAgents.append(agentsHead, blocks, others);\n    colNeeds.append(needsHead, cards, orcaTitle, orcaOnly);\n    const el = h("div.agents-page", null, answersOn, chips2, empty, h("div.cols", null, colAgents, colNeeds));\n    const chipEls = /* @__PURE__ */ new Map();\n    const blockCache = /* @__PURE__ */ new Map();\n    const cardCache = /* @__PURE__ */ new Map();\n    const orcaCache = /* @__PURE__ */ new Map();\n    function update(ctx) {\n      const { overview: o, w: w2, filter } = ctx;\n      const bots2 = o.bots;\n      const all = bots2.flatMap((b) => b.agents.map((row) => ({ bot: b, row })));\n      const needs = bots2.flatMap((bot) => bot.needs.map((need) => ({ bot, need }))).sort((a, b) => answered(a.need) - answered(b.need) || a.need.since - b.need.since);\n      const mode = o.answers;\n      const ans = answerWords(ctx.locale);\n      answersOn.hidden = mode.mode === "off";\n      setText(\n        answersOn.querySelector(".ao-text"),\n        mode.until ? fill(ans.onUntil, { t: clock(mode.until, ctx.locale) }) : ans.on\n      );\n      const block = answersOn.querySelector(".ao-block");\n      block.hidden = !ctx.act.blockAnswers || !mode.until;\n      setText(block, ans.block);\n      block.title = ans.blockHint;\n      block.onclick = () => ctx.act.blockAnswers?.();\n      const orca2 = all.filter((x) => inOrcaOnly(x.row));\n      const counts = { all: all.length, needs: needsCount(o) };\n      chips2.setAttribute("aria-label", w2.filterLabel);\n      for (const f of FILTERS.slice(1)) counts[f] = all.filter((x) => counterOf(x.row.state) === f).length;\n      const labels = {\n        all: w2.fAll,\n        needs: w2.fNeeds,\n        working: w2.fWorking,\n        waiting: w2.fWaiting,\n        failed: w2.fFailed,\n        idle: w2.fIdle\n      };\n      for (const f of ["all", ...FILTERS]) {\n        let chip = chipEls.get(f);\n        if (!chip) {\n          chip = h(\n            "button.chip.f-" + f,\n            { type: "button", onclick: () => ctx.act.setFilter(f) },\n            h("span.chip-title"),\n            h("span.chip-count")\n          );\n          chipEls.set(f, chip);\n          chips2.appendChild(chip);\n        }\n        chip.setAttribute("aria-pressed", String(filter === f));\n        setText(chip.firstElementChild, labels[f]);\n        setText(chip.lastElementChild, f === "all" ? "" : String(counts[f] ?? 0));\n        chip.lastElementChild.hidden = f === "all";\n      }\n      const shows = (row) => filter === "all" || counterOf(row.state) === filter;\n      setText(agentsHead.querySelector(".ap-title"), w2.vAgents);\n      setText(agentsHead.querySelector(".agents-count"), String(all.length));\n      setText(agentsHead.querySelector(".ap-note"), fill(w2.botsLine, { n: bots2.length }));\n      const visible = bots2.filter((b) => filter === "all" || !b.ok || b.agents.some(shows));\n      const blockSpec = {\n        key: (b) => b.id,\n        make: (b) => makeBlock(ctx, b),\n        update: (node, b) => updateBlock(node, ctx, b, shows)\n      };\n      reconcile(blocks, visible, blockSpec, blockCache);\n      setText(others, o.others ? fill(w2.othersLine, { n: o.others }) : "");\n      others.hidden = !o.others;\n      const showNeeds = filter === "all" || filter === "needs";\n      const cardSpec = {\n        key: (e) => needKey(e.bot, e.need),\n        make: (e) => makeNeed(ctx, e.bot, e.need),\n        update: (node, e) => updateNeed(node, ctx, e.bot, e.need)\n      };\n      reconcile(cards, showNeeds ? needs : [], cardSpec, cardCache);\n      setText(needsHead.querySelector(".ap-title"), w2.needsYouHead);\n      const headCount = needsHead.querySelector(".needs-count");\n      headCount.hidden = !showNeeds;\n      setText(headCount, String(needsCount(o)));\n      setText(needsHead.querySelector(".ap-note"), w2.oldestFirst);\n      const working = all.filter((x) => counterOf(x.row.state) === "working").length;\n      empty.hidden = !!incomplete(o) || !(showNeeds && !needs.length && !orca2.length);\n      setText(empty, fill(w2.nothingWaits, { n: working }));\n      const orcaSpec = {\n        key: (x) => `${x.bot.id}:${x.row.key}`,\n        make: (x) => makeOrcaRow(ctx, x),\n        update: (node, x) => updateOrcaRow(node, ctx, x)\n      };\n      reconcile(orcaOnly, showNeeds ? orca2 : [], orcaSpec, orcaCache);\n      setText(orcaTitle, w2.answeredInOrca);\n      orcaTitle.hidden = orcaOnly.childElementCount === 0;\n      el.classList.toggle("no-needs", !needs.length && !orca2.length);\n    }\n    return { el, update, focusNeed: (key2) => cardCache.get(key2) };\n  }\n  function makeBlock(ctx, bot) {\n    return h(\n      "section.agent-bot",\n      null,\n      h(\n        "header.ab-head",\n        null,\n        avatar(bot.name),\n        h("strong.ab-name"),\n        h("span.tag.ab-agent"),\n        h("span.tag.ab-paused"),\n        h("span.ab-counts"),\n        h("span.spacer"),\n        h("button.ghost.ab-board", { type: "button" })\n      ),\n      h("div.ab-error", { role: "status" }),\n      h("p.ab-live", { hidden: true }),\n      h("div.rows"),\n      h("p.earlier"),\n      h("p.more"),\n      h("p.cut", { hidden: true })\n    );\n  }\n  var rowCaches = /* @__PURE__ */ new WeakMap();\n  function updateBlock(node, ctx, bot, shows) {\n    const { w: w2, locale } = ctx;\n    setText(node.querySelector(".ab-name"), bot.host ? `${bot.name} \\xB7 ${bot.host}` : bot.name);\n    const tag = node.querySelector(".ab-agent");\n    tag.hidden = !bot.agent;\n    setText(tag, bot.agent ?? "");\n    const paused = node.querySelector(".ab-paused");\n    paused.hidden = !bot.paused;\n    setText(paused, w2.paused);\n    const parts = [\n      bot.counts.needs_you ? fill(w2.needs2, { n: bot.counts.needs_you }) : "",\n      bot.counts.in_progress ? fill(w2.inWork, { n: bot.counts.in_progress }) : "",\n      bot.counts.waiting ? fill(w2.waits2, { n: bot.counts.waiting }) : "",\n      bot.counts.planned ? fill(w2.planned2, { n: bot.counts.planned }) : ""\n    ].filter(Boolean);\n    const counts = node.querySelector(".ab-counts");\n    setText(counts, parts.join(" \\xB7 "));\n    counts.classList.toggle("has-needs", bot.counts.needs_you > 0);\n    const board = node.querySelector(".ab-board");\n    board.hidden = !ctx.act.showBoard;\n    setText(board, w2.vBoard);\n    board.onclick = () => ctx.act.showBoard?.(bot);\n    const error = node.querySelector(".ab-error");\n    error.hidden = bot.ok;\n    if (!bot.ok) {\n      const since = bot.lastOkAt ? clock(bot.lastOkAt, locale) : "";\n      const text = bot.lastOkAt ? bot.host ? fill(w2.noDataFrom, { c: bot.host, t: since }) : fill(w2.noDataSince, { t: since }) : w2.orcaSilent;\n      if (error.getAttribute("data-sig") !== text) {\n        error.setAttribute("data-sig", text);\n        error.replaceChildren(\n          h("span", null, text),\n          h("button.ghost", { type: "button", onclick: () => ctx.act.retry() }, w2.retry)\n        );\n      }\n    }\n    const liveEl = node.querySelector(".ab-live");\n    const down = extrasOf(bot).live;\n    liveEl.hidden = !down;\n    setText(\n      liveEl,\n      down ? down.lastOkAt ? fill(w2.liveDown, { t: clock(down.lastOkAt, locale) }) : fill(w2.liveDown, { t: "\\u2014" }) : ""\n    );\n    let cache = rowCaches.get(node);\n    if (!cache) rowCaches.set(node, cache = /* @__PURE__ */ new Map());\n    const spec = {\n      key: (r) => r.key,\n      make: () => makeRow(),\n      update: (row, r) => updateRow(row, ctx, bot, r)\n    };\n    reconcile(node.querySelector(".rows"), bot.agents.filter(shows), spec, cache);\n    const earlier = node.querySelector(".earlier");\n    earlier.hidden = !bot.earlier || ctx.filter !== "all";\n    const failedEarlier = extrasOf(bot).earlierFailed ?? 0;\n    setText(\n      earlier,\n      failedEarlier > 0 ? fill(w2.earlierFailed, { n: bot.earlier, f: failedEarlier }) : fill(w2.earlier, { n: bot.earlier })\n    );\n    const more = node.querySelector(".more");\n    more.hidden = !bot.more || ctx.filter !== "all";\n    setText(more, fill(w2.moreRows, { n: bot.more }));\n    const cut = node.querySelector(".cut");\n    cut.hidden = !extrasOf(bot).cut;\n    setText(cut, extrasOf(bot).cut ? w2.cutShort : "");\n  }\n  function makeOrcaRow(ctx, x) {\n    return h(\n      "div.orca-row",\n      null,\n      icon("lock", "g-needs"),\n      avatar(x.bot.name),\n      h("div.orca-text", null, h("div.orca-l1"), h("div.orca-l2")),\n      h("button.ghost.orca-open", { type: "button" }, ctx.w.open, icon("external"))\n    );\n  }\n  function updateOrcaRow(node, ctx, x) {\n    const { w: w2, now, locale } = ctx;\n    setText(\n      node.querySelector(".orca-l1"),\n      `${x.bot.name} \\xB7 ${x.row.kind === "home" ? w2.home : x.row.title} \\xB7 ${stateWord(w2, { ...x.row, state: "needs_orca" }, now, locale)} ${stateTime(x.row, now, locale)}`\n    );\n    setText(node.querySelector(".orca-l2"), x.row.tool ? `${x.row.tool.name} ${x.row.tool.input}` : "");\n    node.querySelector(".orca-open").onclick = () => ctx.act.openItem(x.bot, x.row.item?.number);\n  }\n\n  // ui/live.ts\n  var IDLE_MS = 2 * 6e4;\n  var IDLE_SECONDS = 15;\n  var GIVE_UP_SECONDS = 60;\n  var HUNG_MS = 2e4;\n  function startLive(once, seconds, report, active = () => true) {\n    let touched = Date.now();\n    let failures = 0;\n    let timer;\n    let running = false;\n    let startedAt = 0;\n    let epoch = 0;\n    const touch = () => touched = Date.now();\n    const touches = ["pointerdown", "keydown", "touchstart", "focusin", "wheel"];\n    for (const name of touches) document.addEventListener(name, touch, { passive: true });\n    let stopped = false;\n    const delay = () => {\n      const base = Date.now() - touched > IDLE_MS ? Math.max(IDLE_SECONDS, seconds()) : seconds();\n      return Math.min(GIVE_UP_SECONDS, base * 2 ** Math.min(failures, 5));\n    };\n    const schedule = () => {\n      clearTimeout(timer);\n      if (stopped || document.hidden || !active()) return;\n      const next = delay();\n      report({ ok: failures === 0, next });\n      timer = setTimeout(() => void run(), next * 1e3);\n    };\n    async function run() {\n      if (stopped || document.hidden || !active()) return;\n      if (running && Date.now() - startedAt < HUNG_MS) return;\n      const mine = ++epoch;\n      running = true;\n      startedAt = Date.now();\n      try {\n        await once();\n        if (mine === epoch) failures = 0;\n      } catch {\n        if (mine === epoch) failures++;\n      } finally {\n        if (mine === epoch) {\n          running = false;\n          schedule();\n        }\n      }\n    }\n    const visibility = () => {\n      if (document.hidden) clearTimeout(timer);\n      else void run();\n    };\n    document.addEventListener("visibilitychange", visibility);\n    return {\n      now: () => void run(),\n      delay,\n      schedule,\n      stop: () => {\n        stopped = true;\n        clearTimeout(timer);\n        document.removeEventListener("visibilitychange", visibility);\n        for (const name of touches) document.removeEventListener(name, touch);\n      }\n    };\n  }\n\n  // ui/agents-page.ts\n  var DEFAULT_SECONDS = 5;\n  var BOARD_SECONDS = 15;\n  var kindOf = (error) => error?.kind;\n  function agentsPage(o) {\n    const view = createAgentsView();\n    o.shell.agentsHost.appendChild(view.el);\n    let overview = null;\n    let filter = "all";\n    const open = /* @__PURE__ */ new Set();\n    let okAt = 0;\n    let failedAt = 0;\n    let nextAt = 0;\n    let fatal = false;\n    let blocked = false;\n    const w2 = () => words(o.locale());\n    const answers = createAnswers({\n      // The tab calls the worker; the web page calls the door. Both give back the same reply.\n      request: (input) => orca.plugin.request("answer.send", input),\n      now: Date.now,\n      changed: () => draw(),\n      online: () => !failedAt\n    });\n    const act = {\n      openItem: (bot, number) => {\n        void Promise.resolve(\n          orca.plugin.request("board.open", {\n            botId: bot.id,\n            bot: bot.name,\n            kind: number === void 0 ? "home" : "item",\n            ...number === void 0 ? {} : { number },\n            ...o.demo ? { demo: true } : {}\n          })\n        ).then(o.tell, (e) => o.tell(String(e instanceof Error ? e.message : e)));\n      },\n      showNeed: (bot, number) => {\n        const need = bot.needs.find((n) => n.number === number);\n        if (!need) return;\n        const key2 = needKey(bot, need);\n        open.clear();\n        open.add(key2);\n        draw();\n        const card2 = view.focusNeed(key2);\n        card2?.scrollIntoView({ block: "nearest" });\n        card2?.focus({ preventScroll: true });\n      },\n      setFilter: (f) => {\n        filter = f;\n        draw();\n      },\n      toggleNeed: (key2) => {\n        if (open.has(key2)) open.delete(key2);\n        else {\n          open.clear();\n          open.add(key2);\n        }\n        draw();\n      },\n      toggleEarlier: () => void 0,\n      ...o.showBoard ? { showBoard: o.showBoard } : {},\n      retry: () => live.now(),\n      blockAnswers: () => {\n        void Promise.resolve(orca.plugin.request("answer.block", {})).then(\n          () => {\n            blocked = true;\n            if (overview) overview.answers = { mode: "off", why: "read_only" };\n            draw();\n            live.now();\n          },\n          (error) => {\n            o.tell(String(error));\n            live.now();\n          }\n        );\n      }\n    };\n    function draw() {\n      if (!overview) return;\n      const ctx = {\n        overview,\n        w: w2(),\n        locale: o.locale(),\n        now: Date.now(),\n        filter,\n        open,\n        act,\n        answers,\n        online: !failedAt\n      };\n      view.update(ctx);\n      o.shell.setNeeds(needsCount(overview));\n    }\n    async function fetchOverview() {\n      const reply = await orca.plugin.request(\n        "overview.get",\n        { since: overview?.rev ?? null, ...o.demo ? { demo: true } : {} },\n        { timeoutMs: 12e4 }\n      );\n      if ("overview" in reply) return reply.overview;\n      const parts = [];\n      for (let index = 0; index < reply.chunks; index++)\n        parts.push((await orca.plugin.request("board.chunk", { rev: reply.rev, index })).data);\n      return JSON.parse(parts.join(""));\n    }\n    async function once() {\n      try {\n        const next = await fetchOverview();\n        if (retired.signal.aborted) return;\n        if (!o.demo && next.answers?.mode === "off" && next.answers.why === "demo") return hideLive(o.locale());\n        overview = next.unchanged && overview ? {\n          ...overview,\n          at: next.at,\n          answers: next.answers,\n          version: next.version,\n          ...next.poll === void 0 ? {} : { poll: next.poll },\n          ...next.dataAt === void 0 ? {} : { dataAt: next.dataAt }\n        } : next;\n        if (blocked) overview.answers = { mode: "off", why: "read_only" };\n        okAt = Date.now();\n        failedAt = 0;\n        fatal = false;\n        if (incomplete(overview)) o.shell.setBanner(w2().partial, () => live.now());\n        else o.shell.setBanner(null);\n        draw();\n        o.changed?.(overview);\n      } catch (error) {\n        failedAt ||= Date.now();\n        const kind = kindOf(error);\n        const t = clock(okAt || failedAt, o.locale());\n        if (kind === "key") {\n          fatal = true;\n          live.stop();\n          o.shell.setBanner(w2().noKeyPage);\n          paint();\n        } else if (kind === "older") o.shell.setBanner(String(error.message), () => live.now());\n        else if (kind === "orca") o.shell.setBanner(w2().orcaSilent, () => live.now());\n        else if (kind === "server" || !overview) {\n          const text = kind === "server" ? fill(w2().serverSilent, { t }) : String(error?.message ?? error);\n          o.shell.setBanner(text, () => live.now());\n        } else o.shell.setBanner(String(error?.message ?? error), () => live.now());\n        throw error;\n      }\n    }\n    const live = startLive(\n      async () => {\n        if (!fatal) await once();\n      },\n      () => {\n        const seconds = Math.min(60, Math.max(2, overview?.poll ?? DEFAULT_SECONDS));\n        return o.onBoard?.() ? Math.max(BOARD_SECONDS, seconds) : seconds;\n      },\n      (state) => {\n        nextAt = Date.now() + state.next * 1e3;\n        paint();\n      }\n    );\n    function paint() {\n      if (!okAt && !failedAt) return;\n      const ago2 = Math.round((Date.now() - okAt) / 1e3);\n      if (fatal) o.shell.setLive(w2().keyLive, false);\n      else if (failedAt) {\n        const left = Math.max(1, Math.ceil((nextAt - Date.now()) / 1e3));\n        o.shell.setLive(fill(w2().offlineRetry, { n: left }), false);\n      } else if (ago2 > Math.max(20, 3 * (overview?.poll ?? DEFAULT_SECONDS))) {\n        o.shell.setLive(fill(w2().staleLive, { n: ago2 }), false);\n      } else if (overview && quiet(overview, Date.now())) {\n        const q = quiet(overview, Date.now());\n        o.shell.setLive(\n          fill(w2().noDataFrom, { c: q.computers.join(", ") || w2().thisComputer, t: clock(q.since, o.locale()) }),\n          false\n        );\n      } else if (overview && incomplete(overview)) o.shell.setLive(w2().partial, false);\n      else o.shell.setLive(fill(w2().live, { n: ago2 }), true);\n    }\n    const clockTimer = setInterval(() => {\n      paint();\n      if (!document.hidden && overview) draw();\n    }, 1e3);\n    return {\n      start: () => live.now(),\n      refresh: () => live.now(),\n      latest: () => overview,\n      stop: () => {\n        live.stop();\n        clearInterval(clockTimer);\n        answers.clear();\n        open.clear();\n        overview = null;\n      }\n    };\n  }\n\n  // ui/card.ts\n  function workerKind(w2) {\n    if (w2.neverStarted) return "failed";\n    return w2.state === "completed" ? "done" : w2.state === "working" || w2.state === "unknown" ? "working" : w2.state;\n  }\n  var workerGlyph = (w2) => statusGlyph(workerKind(w2), w2.state === "working" ? 0.5 : isLiveWorker(w2.state) ? 0 : 1);\n  function chatChip(task2, w2) {\n    if (!task2.chat) return null;\n    const name = task2.chat.kind === "home" ? "home" : task2.chat.kind === "automation" ? "bolt" : "chat";\n    return h(\n      "span.chat-chip",\n      { title: w2.chatLabel + ": " + task2.chat.title },\n      icon(name),\n      h("span", null, task2.chat.title)\n    );\n  }\n  var blockerIcon = {\n    question: "question",\n    wait: "clock",\n    snooze: "moon",\n    worker: "block",\n    agent: "user",\n    chat: "user",\n    dependency: "layers",\n    gate: "question",\n    human: "user"\n  };\n  function blockerLabel(b, w2, locale) {\n    if (b.kind === "snooze") return `${w2.snoozed} ${when(Date.parse(b.text), locale)}`;\n    const prefix = {\n      question: w2.question,\n      wait: w2.waitsOn,\n      worker: w2.failed,\n      agent: w2.agent,\n      chat: w2.chat,\n      dependency: w2.dependency,\n      gate: w2.gate,\n      human: w2.human\n    }[b.kind];\n    return b.kind === "question" ? b.text : `${prefix}: ${b.text}`;\n  }\n  function blockerList(list, ctx, limit = 3) {\n    if (!list.length) return null;\n    const shown = list.slice(0, limit);\n    return h(\n      "div.blockers",\n      { role: "list", "aria-label": ctx.w.blocked },\n      shown.map(\n        (b) => h(\n          `div.blocker.blocker-${b.kind}`,\n          { role: "listitem", title: blockerLabel(b, ctx.w, ctx.locale) },\n          icon(blockerIcon[b.kind]),\n          h("span", null, blockerLabel(b, ctx.w, ctx.locale))\n        )\n      ),\n      list.length > limit ? h("div.blocker.more", null, `+${list.length - limit}`) : null\n    );\n  }\n  function questionBox2(task2, ctx, full = false) {\n    const q = task2.question;\n    if (task2.status !== "needs_you") return null;\n    const decisions = q?.decisions ?? [];\n    return h(\n      "div.question",\n      null,\n      h("div.question-text", { class: full ? "" : "clamp-4" }, q?.text ? plain(q.text) : ctx.w.question),\n      decisions.map(\n        (d) => h(\n          "div.decision",\n          null,\n          d.question && decisions.length > 1 ? h("div.decision-q", null, plain(d.question)) : null,\n          h(\n            "div.replies",\n            { "aria-label": ctx.w.replies },\n            d.replies.map(\n              (r) => h(\n                "button.reply",\n                {\n                  type: "button",\n                  class: r.recommended ? "recommended" : "",\n                  title: (r.detail ? r.detail + " \\xB7 " : "") + ctx.w.answer,\n                  onclick: (e) => {\n                    e.stopPropagation();\n                    ctx.act.answer(task2);\n                  }\n                },\n                r.recommended ? icon("star") : null,\n                r.label\n              )\n            )\n          )\n        )\n      ),\n      h(\n        "button.answer",\n        {\n          type: "button",\n          onclick: (e) => {\n            e.stopPropagation();\n            ctx.act.answer(task2);\n          }\n        },\n        ctx.w.answer,\n        icon("external")\n      )\n    );\n  }\n  function agentDots(node) {\n    return node.agents.map((a) => h(`span.agent-dot.agent-${a.state}`, { title: `${a.title ?? "agent"}: ${a.state}` }));\n  }\n  function workspaceTree(node, depth = 0) {\n    if (!node) return null;\n    return h(\n      "div.ws",\n      { style: `--depth:${depth}` },\n      h("div.ws-row", null, icon("branch"), h("span.ws-name", null, node.name), agentDots(node)),\n      node.children.map((c) => workspaceTree(c, depth + 1))\n    );\n  }\n  function subIssues(task2, ctx) {\n    return h(\n      "div.subissues",\n      { role: "list" },\n      task2.workers.length ? [...task2.workers].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)).map(\n        (w2) => h(\n          "button.sub",\n          {\n            type: "button",\n            role: "listitem",\n            onclick: (e) => {\n              e.stopPropagation();\n              ctx.act.select(task2.number, w2.ref);\n            }\n          },\n          workerGlyph(w2),\n          h("span.sub-title", null, w2.title),\n          w2.workspace?.children.length ? h("span.sub-kids", null, icon("branch"), w2.workspace.children.length) : null,\n          h("span.sub-age", null, ago(w2.settledAt ?? w2.startedAt, ctx.now, ctx.locale))\n        )\n      ) : h("div.sub-empty", null, ctx.w.noWorkers)\n    );\n  }\n  function progressChip(task2, ctx) {\n    const p = progress(task2);\n    if (!p.total) return null;\n    const open = ctx.state.expanded.includes(task2.number);\n    return h(\n      "button.progress",\n      {\n        type: "button",\n        "aria-expanded": String(open),\n        title: `${ctx.w.workers}: ${p.done}/${p.total}`,\n        onclick: (e) => {\n          e.stopPropagation();\n          ctx.act.toggle(task2.number);\n        }\n      },\n      statusGlyph(p.done === p.total ? "done" : "working", p.total ? p.done / p.total : 0),\n      h("span", null, `${p.done}/${p.total}`),\n      p.failed ? h("span.progress-bad", null, `\\xB7 ${p.failed}\\u2715`) : null,\n      p.live ? h("span.progress-live", null, `\\xB7 ${p.live}\\u25CF`) : null,\n      icon(open ? "down" : "chevron", "small")\n    );\n  }\n  function card(task2, ctx) {\n    const list = blockers(task2, ctx.snapshot.chatAgents, ctx.now);\n    const open = ctx.state.expanded.includes(task2.number);\n    const selected = ctx.state.selected?.number === task2.number;\n    const extra = list.filter((b) => b.kind !== "question");\n    return h(\n      "article.card",\n      {\n        class: [\n          `status-${task2.status}`,\n          extra.length ? "is-blocked" : "",\n          snoozed(task2, ctx.now) ? "is-snoozed" : "",\n          selected ? "is-selected" : ""\n        ].join(" "),\n        tabindex: 0,\n        "data-number": task2.number,\n        onclick: () => ctx.act.select(task2.number),\n        onkeydown: (e) => {\n          if (e.key === "Enter") ctx.act.select(task2.number);\n        }\n      },\n      h(\n        "div.card-top",\n        null,\n        h("span.num", null, "#" + task2.number),\n        chatChip(task2, ctx.w),\n        h(\n          "span.age",\n          { title: when(task2.lastActivityAt, ctx.locale) },\n          ago(isClosed(task2.status) ? task2.closedAt ?? task2.lastActivityAt : task2.lastActivityAt, ctx.now, ctx.locale)\n        )\n      ),\n      h("div.card-title", null, task2.title),\n      extra.length ? h("div.blocked-tag", null, icon("block"), ctx.w.blocked) : null,\n      blockerList(extra, ctx),\n      questionBox2(task2, ctx),\n      h(\n        "div.card-foot",\n        null,\n        progressChip(task2, ctx),\n        task2.madeBy ? h("span.made-by", { title: ctx.w.madeBy }, icon("user"), task2.madeBy.name ?? "") : null,\n        task2.status === "canceled" ? h("span.closed-tag.canceled", null, ctx.w.canceled) : null\n      ),\n      open ? subIssues(task2, ctx) : null\n    );\n  }\n\n  // ui/agent-now.ts\n  function agentNow(taskNumber, ctx) {\n    const rows = (ctx.agentsOf?.agents ?? []).filter((a) => a.item?.number === taskNumber).slice(0, 4);\n    if (!rows.length) return null;\n    const { w: w2, now, locale } = ctx;\n    return h(\n      "section.d-section",\n      null,\n      h("h3", null, w2.agentNow),\n      rows.map(\n        (a) => h(\n          "div.agent-now",\n          null,\n          h("p.d-strong", null, `${a.kind === "home" ? w2.home : a.title} \\xB7 ${stateWord(w2, a, now, locale)}`),\n          a.updatedAt ? h("p.muted", null, fill(w2.lastNews, { t: fill(w2.ago, { t: age(a.updatedAt, now, locale) }) })) : null,\n          a.asked ? h("p", null, askedLine(a, w2)) : null,\n          a.said ? h("p", null, `${w2.said} ${a.said}`) : null,\n          a.tool ? h("p", null, h("code.tool", null, a.tool.name), " ", h("span.tool-input", null, a.tool.input)) : null,\n          a.children ? h("p.muted", null, `+${a.children}`) : null\n        )\n      )\n    );\n  }\n\n  // ui/drawer.ts\n  var section = (title, ...body) => body.some(Boolean) ? h("section.d-section", null, h("h3", null, title), ...body) : null;\n  var para = (text) => text ? h("p.d-text", null, text) : null;\n  function head(ctx, crumbs) {\n    return h(\n      "div.d-head",\n      null,\n      h(\n        "nav.crumbs",\n        { "aria-label": "breadcrumb" },\n        crumbs.flatMap((c, i) => i ? [h("span.sep", null, "\\u203A"), c] : [c])\n      ),\n      h("button.icon-btn", { type: "button", title: "Close", onclick: () => ctx.act.close() }, icon("close"))\n    );\n  }\n  function taskView(task2, ctx) {\n    const p = progress(task2);\n    const list = blockers(task2, ctx.snapshot.chatAgents, ctx.now);\n    return [\n      head(ctx, [ctx.snapshot.bot.name, task2.chat?.title ?? "", "#" + task2.number]),\n      h(\n        "div.d-title-row",\n        null,\n        h(`span.pill.status-${task2.status}`, null, statusWord(ctx.w, task2.status)),\n        chatChip(task2, ctx.w)\n      ),\n      h("h2.d-title", null, task2.title),\n      h(\n        "div.d-actions",\n        null,\n        h(\n          "button.answer",\n          { type: "button", onclick: () => ctx.act.answer(task2) },\n          task2.status === "needs_you" ? ctx.w.answer : ctx.w.open,\n          icon("external")\n        )\n      ),\n      list.length ? section(ctx.w.blocked, blockerList(list, ctx, 20)) : null,\n      task2.status === "needs_you" ? section(ctx.w.question, questionBox2(task2, ctx, true)) : null,\n      agentNow(task2.number, ctx),\n      para(task2.description),\n      task2.doneMeans ? section(ctx.w.doneMeans, para(task2.doneMeans)) : null,\n      task2.closeNote ? section(statusWord(ctx.w, task2.status), para(task2.closeNote)) : null,\n      section(\n        `${ctx.w.workers} \\xB7 ${p.done}/${p.total}`,\n        p.total ? h(\n          "div.bar",\n          { role: "progressbar", "aria-valuenow": p.done, "aria-valuemax": p.total },\n          h("span", { style: `width:${100 * p.done / p.total}%` })\n        ) : null,\n        subIssues(task2, ctx)\n      ),\n      task2.links.length ? section(\n        ctx.w.links,\n        h(\n          "ul.links",\n          null,\n          task2.links.map(\n            (l) => h(\n              "li",\n              null,\n              icon(l.kind === "automation" ? "bolt" : "link"),\n              h("span", null, l.label ?? l.ref.replace(/^url:/, "")),\n              l.kind === "automation" ? h("span.muted", null, l.active ? " \\xB7 on" : " \\xB7 off") : null\n            )\n          )\n        )\n      ) : null,\n      task2.madeBy ? section(ctx.w.madeBy, para(task2.madeBy.name ?? task2.madeBy.botId)) : null,\n      h(\n        "div.d-meta",\n        null,\n        `#${task2.number} \\xB7 ${when(task2.createdAt, ctx.locale)} \\u2192 ${when(task2.closedAt ?? task2.lastActivityAt, ctx.locale)}`\n      )\n    ];\n  }\n  function workerView(task2, w2, ctx) {\n    const o = w2.orchestration;\n    const parentLink = h(\n      "button.parent-link",\n      { type: "button", onclick: () => ctx.act.select(task2.number) },\n      statusGlyph(\n        task2.status === "done" ? "done" : task2.status === "canceled" ? "canceled" : "working",\n        task2.status === "done" || task2.status === "canceled" ? 1 : 0.5\n      ),\n      h("span", null, `#${task2.number} ${task2.title}`)\n    );\n    return [\n      head(ctx, [ctx.snapshot.bot.name, "#" + task2.number, ctx.w.workers]),\n      h("div.d-parent", null, h("span.muted", null, ctx.w.parent + ": "), parentLink),\n      h(\n        "div.d-title-row",\n        null,\n        workerGlyph(w2),\n        h(`span.pill.worker-${workerKind(w2)}`, null, workerStateWord(ctx.w, w2.state)),\n        w2.agent ? h("span.muted", null, w2.agent) : null\n      ),\n      h("h2.d-title", null, w2.title),\n      blockerList(\n        blockers({ ...task2, workers: [w2] }, [], ctx.now).filter((b) => b.worker === w2.ref),\n        ctx,\n        20\n      ),\n      w2.reason ? section("Reason", para(w2.reason)) : null,\n      w2.progress ? section(ctx.w.progress, para(w2.progress)) : null,\n      w2.report ? section(ctx.w.report, h("p.d-strong", null, w2.report.subject), para(w2.report.body)) : null,\n      w2.workspace ? section(ctx.w.workspaces, workspaceTree(w2.workspace)) : null,\n      o ? section(\n        "Orchestration",\n        o.parent ? para(`${ctx.w.parent}: ${o.parent.title}`) : null,\n        o.deps.length ? h(\n          "ul.links",\n          null,\n          o.deps.map(\n            (d) => h(\n              "li",\n              null,\n              statusGlyph(d.status === "completed" ? "done" : "working", d.status === "completed" ? 1 : 0),\n              h("span", null, d.title),\n              h("span.muted", null, " \\xB7 " + d.status)\n            )\n          )\n        ) : null,\n        o.gates.length ? h(\n          "ul.links",\n          null,\n          o.gates.map((g) => h("li", null, icon("question"), g.question))\n        ) : null,\n        o.activity ? para(o.activity) : null\n      ) : null,\n      w2.pr ? section("PR", h("p.d-text", null, `#${w2.pr.number} \\xB7 ${w2.pr.state}`)) : null,\n      h(\n        "div.d-meta",\n        null,\n        [\n          w2.startedAt ? `${ctx.w.started} ${ago(w2.startedAt, ctx.now, ctx.locale)}` : "",\n          w2.settledAt ? `${ctx.w.settled} ${ago(w2.settledAt, ctx.now, ctx.locale)}` : ""\n        ].filter(Boolean).join(" \\xB7 ") + ` \\xB7 ${w2.ref}`\n      )\n    ];\n  }\n  function drawer(ctx) {\n    const sel = ctx.state.selected;\n    const task2 = sel && ctx.snapshot.tasks.find((t) => t.number === sel.number);\n    if (!task2) return null;\n    const worker2 = sel.worker ? task2.workers.find((w2) => w2.ref === sel.worker) : void 0;\n    return h(\n      "aside.drawer",\n      { role: "dialog", "aria-label": task2.title },\n      ...worker2 ? workerView(task2, worker2, ctx) : taskView(task2, ctx)\n    );\n  }\n\n  // ui/board-view.ts\n  function chipView(c, ctx) {\n    const name = c.kind === "home" ? "home" : c.kind === "automations" ? "bolt" : c.kind === "chat" ? "chat" : "layers";\n    const title = c.kind === "all" ? ctx.w.all : c.kind === "automations" ? ctx.w.automations : c.title;\n    return h(\n      "button.chip",\n      {\n        type: "button",\n        "aria-pressed": String(ctx.state.filter === c.id),\n        title,\n        onclick: () => ctx.act.setFilter(c.id)\n      },\n      icon(name),\n      h("span.chip-title", null, title),\n      h("span.chip-count", null, c.open),\n      c.needsYou ? h("span.chip-needs", { title: ctx.w.needs_you }, c.needsYou) : null\n    );\n  }\n  function rangeSwitch(ctx) {\n    const ranges = [\n      ["today", ctx.w.today],\n      ["week", ctx.w.week],\n      ["all", ctx.w.allTime]\n    ];\n    return h(\n      "div.segmented",\n      { role: "group", "aria-label": ctx.w.closed },\n      h("span.seg-label", null, ctx.w.closed),\n      ranges.map(\n        ([r, label]) => h(\n          "button.seg",\n          { type: "button", "aria-pressed": String(ctx.state.range === r), onclick: () => ctx.act.setRange(r) },\n          label\n        )\n      )\n    );\n  }\n  function header(ctx) {\n    const s = ctx.snapshot;\n    const waiting = needsYou(s);\n    return h(\n      "header.top",\n      null,\n      h(\n        "div.top-row",\n        null,\n        h(\n          "div.bot",\n          null,\n          h("span.avatar", null, s.bot.name.slice(0, 1).toUpperCase()),\n          ctx.picker ? ctx.picker() : h("span.bot-name", null, s.bot.name),\n          h("span.host", { title: s.bot.homePath ?? "" }, s.bot.hostLabel)\n        ),\n        s.demo ? h("span.demo-tag", null, ctx.w.demo) : null,\n        waiting.length ? h(\n          "button.needs-banner",\n          {\n            type: "button",\n            onclick: () => waiting.length === 1 ? ctx.act.answer(waiting[0]) : ctx.act.setFilter("all")\n          },\n          icon("question"),\n          `${statusWord(ctx.w, "needs_you")} \\xB7 ${waiting.length}`\n        ) : null,\n        h("div.spacer"),\n        rangeSwitch(ctx),\n        h(\n          "button.icon-btn.refresh",\n          {\n            type: "button",\n            title: `${ctx.w.refresh} \\xB7 ${ago(s.fetchedAt, ctx.now, ctx.locale)}`,\n            onclick: () => ctx.act.refresh()\n          },\n          icon("refresh"),\n          h("span.fetched", null, ago(s.fetchedAt, ctx.now, ctx.locale))\n        )\n      ),\n      h(\n        "nav.chips",\n        { "aria-label": ctx.w.chatLabel },\n        chips(s).map((c) => chipView(c, ctx))\n      ),\n      s.warnings.length ? h("div.warning", { title: s.warnings.join("\\n") }, icon("block"), s.warnings[0]) : null\n    );\n  }\n  function boardView(ctx) {\n    const cols = columns(ctx.snapshot, ctx.state.filter, ctx.state.range, ctx.now);\n    return h(\n      "div.app",\n      { class: ctx.state.selected ? "with-drawer" : "" },\n      header(ctx),\n      h(\n        "main.board",\n        null,\n        cols.map(\n          (col) => h(\n            `section.column.col-${col.status}`,\n            { "aria-label": statusWord(ctx.w, col.status), "data-status": col.status },\n            h(\n              "div.col-head",\n              null,\n              h("span.dot"),\n              h("span.col-title", null, statusWord(ctx.w, col.status)),\n              h("span.col-count", null, col.tasks.length)\n            ),\n            h(\n              "div.col-body",\n              null,\n              col.tasks.length ? col.tasks.map((t) => card(t, ctx)) : h("div.empty", null, ctx.w.empty),\n              col.status === "closed" && col.hidden ? h(\n                "button.more-closed",\n                { type: "button", onclick: () => ctx.act.setRange("all") },\n                `+${col.hidden} ${ctx.w.closedHidden}`\n              ) : null,\n              col.status === "closed" && ctx.snapshot.closedTruncated ? h("div.empty", null, "\\u2026") : null\n            )\n          )\n        )\n      ),\n      ctx.state.selected ? h("div.scrim", { onclick: ctx.act.close }) : null,\n      drawer(ctx)\n    );\n  }\n\n  // ui/shell.ts\n  function createShell(root2, w2, on) {\n    const float = h("button.ghost.float-btn", { type: "button", hidden: true });\n    const agentsTab = h(\n      "button.vtab",\n      { type: "button", role: "tab", onclick: () => on.view("agents") },\n      h("span.vtab-name"),\n      h("span.vtab-count")\n    );\n    const boardTab = h(\n      "button.vtab",\n      { type: "button", role: "tab", onclick: () => on.view("board") },\n      h("span.vtab-name")\n    );\n    const live = h("span.live", null, h("span.cdot"), h("span.live-text"));\n    const refresh = h(\n      "button.icon-btn",\n      { type: "button", "aria-label": w2().refresh, title: w2().refresh, onclick: on.refresh },\n      icon("refresh")\n    );\n    const banner = h("div.banner", { role: "alert", hidden: true });\n    const bar = h(\n      "header.viewbar",\n      null,\n      h("div.vtabs", { role: "tablist" }, agentsTab, boardTab),\n      h("span.spacer"),\n      live,\n      float,\n      refresh\n    );\n    const agentsHost = h("div.view-agents");\n    const boardHost = h("div.view-board");\n    root2.replaceChildren(bar, banner, agentsHost, boardHost);\n    return {\n      agentsHost,\n      boardHost,\n      setView(view) {\n        agentsHost.hidden = view !== "agents";\n        boardHost.hidden = view !== "board";\n        root2.classList.toggle("on-agents", view === "agents");\n        agentsTab.setAttribute("aria-selected", String(view === "agents"));\n        boardTab.setAttribute("aria-selected", String(view === "board"));\n        setText(agentsTab.querySelector(".vtab-name"), w2().vAgents);\n        setText(boardTab.querySelector(".vtab-name"), w2().vBoard);\n      },\n      /** The "Floating window" button: shown only where it can work; `null` hides it. */\n      setFloat(click) {\n        float.hidden = click === null;\n        float.onclick = click;\n        float.textContent = w2().floatButton;\n        float.title = w2().floatTitle;\n      },\n      setNeeds(count) {\n        const el = agentsTab.querySelector(".vtab-count");\n        el.hidden = count === 0;\n        setText(el, String(count));\n      },\n      setLive(text, ok) {\n        live.classList.toggle("bad", !ok);\n        setText(live.querySelector(".live-text"), text);\n      },\n      /** What went wrong, with the last picture still on screen; `null` clears it. */\n      setBanner(text, retry) {\n        banner.hidden = text === null;\n        banner.replaceChildren(\n          ...text === null ? [] : retry ? [h("span", null, text), h("button.ghost", { type: "button", onclick: retry }, w2().retry)] : [h("span", null, text)]\n        );\n      }\n    };\n  }\n\n  // ui/main.ts\n  var web = globalThis;\n  var root = document.getElementById("app") ?? document.body.appendChild(h("div", { id: "app" }));\n  var currentLocale = () => typeof orca !== "undefined" && orca.locale || navigator.language || "en";\n  function message(text, into = root) {\n    into.replaceChildren(h("div.message", { role: "status" }, h("p", null, text)));\n  }\n  function failure(text, retry, into = root) {\n    const w2 = words(currentLocale());\n    into.replaceChildren(\n      h(\n        "div.message.failure",\n        { role: "alert" },\n        h("strong", null, w2.loadFailed),\n        h("p", null, text),\n        h("p.hint", null, web.kfbPicker ? w2.webHint : w2.logsHint),\n        retry ? h("button.answer", { type: "button", onclick: retry }, w2.refresh) : null\n      )\n    );\n  }\n  function noKey(into = root) {\n    into.replaceChildren(h("div.message.failure", { role: "alert" }, h("p", null, words(currentLocale()).noKeyPage)));\n  }\n  async function readFile() {\n    if (!web.kfbPicker && (await orca.plugin.request("board.mode", {}))?.demo)\n      return { bot: DEMO_BOT.name, botId: DEMO_BOT.id, demo: true };\n    const api2 = orca.document;\n    if (!api2) throw Error("This view needs a board file.");\n    const doc = await api2.get();\n    if (doc.content.kind !== "text") throw Error("The board file must be text.");\n    const parsed = parseBoardFile(doc.content.text);\n    if ("error" in parsed) throw Error(parsed.error);\n    return parsed;\n  }\n  var targetOf = (file) => ({ botId: file.botId, bot: file.bot, ...file.demo ? { demo: true } : {} });\n  async function fetchBoard(file, range, fresh) {\n    const target = targetOf(file);\n    const reply = await orca.plugin.request("board.get", { ...target, range, fresh }, { timeoutMs: 12e4 });\n    if ("snapshot" in reply) {\n      if (reply.demo && !file.demo) hideLive(currentLocale());\n      return reply;\n    }\n    const parts = [];\n    for (let index = 0; index < reply.chunks; index++)\n      parts.push((await orca.plugin.request("board.chunk", { rev: reply.rev, index })).data);\n    return { rev: reply.rev, snapshot: JSON.parse(parts.join("")) };\n  }\n  function viewOf(v, withSelection = false) {\n    const r = v && typeof v === "object" ? v : {};\n    const sel = r.selected;\n    return {\n      filter: typeof r.filter === "string" ? r.filter : "all",\n      range: r.range === "week" || r.range === "all" ? r.range : "today",\n      expanded: Array.isArray(r.expanded) ? r.expanded.filter((n) => typeof n === "number").slice(-50) : [],\n      selected: withSelection && sel && typeof sel === "object" && typeof sel.number === "number" ? { number: sel.number, ...typeof sel.worker === "string" ? { worker: sel.worker } : {} } : null\n    };\n  }\n  async function loadState(key2) {\n    try {\n      return viewOf(await orca.storage.get(key2));\n    } catch {\n      return viewOf(null);\n    }\n  }\n  async function start() {\n    if (typeof orca === "undefined") return message("Open this file in Orca.");\n    let file;\n    try {\n      file = await readFile();\n    } catch (error) {\n      if (error?.kind === "key") return noKey();\n      const retry = web.kfbPicker ? () => location.reload() : void 0;\n      return failure(String(error instanceof Error ? error.message : error), retry);\n    }\n    if (retired.signal.aborted) return;\n    let stateKey = "view:" + file.botId;\n    const state = file.demo && file.view ? viewOf(file.view, true) : await loadState(stateKey);\n    let snapshot = null;\n    let rev = "";\n    let loading = null;\n    let loadingFor = "";\n    let drawn = "";\n    let view = web.kfbPicker ? "agents" : "board";\n    async function checkMode() {\n      if (file.demo || retired.signal.aborted) return;\n      const mode = await orca.plugin.request("board.mode", {}).catch(() => null);\n      if (mode?.demo) hideLive(currentLocale());\n    }\n    const shell = createShell(root, () => words(currentLocale()), {\n      view: (v) => void setView(v),\n      refresh: () => {\n        void checkMode();\n        if (view === "board") act.refresh();\n        agents.refresh();\n      }\n    });\n    const savedView = await Promise.resolve(orca.storage.get("view-mode")).catch(() => null);\n    if (savedView === "agents" || savedView === "board") view = savedView;\n    async function setView(next) {\n      view = next;\n      shell.setView(view);\n      void Promise.resolve(orca.storage.set("view-mode", view)).catch(() => void 0);\n      if (view === "agents") agents.start();\n      else {\n        render();\n        void load(false);\n      }\n    }\n    const save = () => {\n      const { filter, range, expanded } = state;\n      void Promise.resolve(orca.storage.set(stateKey, { filter, range, expanded })).catch(() => void 0);\n    };\n    const tell = (text) => {\n      if (retired.signal.aborted) return;\n      const toast = h("div.toast", { role: "status" }, text);\n      document.body.appendChild(toast);\n      setTimeout(() => toast.remove(), 3500);\n    };\n    void Promise.resolve(orca.plugin.request("float.state", {})).then(\n      (state2) => {\n        if (state2?.mac && !runsInWindow() && !file.demo)\n          shell.setFloat(\n            () => {\n              if (view === "board" && (!snapshot || snapshot.bot.id !== file.botId))\n                return tell(words(currentLocale()).missingBot);\n              const selected = view === "board" && snapshot ? { botId: snapshot.bot.id, hostKey: snapshot.bot.hostKey } : {};\n              void Promise.resolve(orca.plugin.request("float.open", selected)).then(\n                (reply) => tell(reply.text),\n                (error) => tell(String(error instanceof Error ? error.message : error))\n              );\n            }\n          );\n      },\n      () => void 0\n    );\n    const act = {\n      select: (number, worker2) => {\n        state.selected = { number, ...worker2 ? { worker: worker2 } : {} };\n        render();\n      },\n      close: () => {\n        state.selected = null;\n        render();\n      },\n      toggle: (number) => {\n        state.expanded = state.expanded.includes(number) ? state.expanded.filter((n) => n !== number) : [...state.expanded, number];\n        save();\n        render();\n      },\n      answer: (task2) => {\n        void orca.plugin.request("board.open", { ...targetOf(file), kind: "item", number: task2.number }).then(tell, (e) => tell(String(e instanceof Error ? e.message : e)));\n      },\n      openHome: () => {\n        void orca.plugin.request("board.open", { ...targetOf(file), kind: "home" }).then(tell, (e) => tell(String(e)));\n      },\n      setFilter: (filter) => {\n        state.filter = filter;\n        save();\n        render();\n      },\n      setRange: (range) => {\n        state.range = range;\n        save();\n        void load(false);\n      },\n      refresh: () => {\n        void orca.plugin.request("board.refresh", targetOf(file)).then(() => load(true)).catch((e) => tell(String(e)));\n      }\n    };\n    let selection = 0;\n    const agents = agentsPage({\n      shell,\n      locale: currentLocale,\n      demo: !!file.demo,\n      onBoard: () => view === "board",\n      tell,\n      changed: () => render(),\n      ...web.kfbSelectBot ? {\n        showBoard: (bot) => {\n          const attempt = ++selection;\n          web.kfbSelectBot?.(bot.id);\n          void readFile().then(\n            async (next) => {\n              const key2 = "view:" + next.botId;\n              const nextState = next.demo && next.view ? viewOf(next.view, true) : await loadState(key2);\n              if (attempt !== selection) return;\n              file = next;\n              stateKey = key2;\n              Object.assign(state, nextState);\n              snapshot = null;\n              rev = "";\n              drawn = "";\n              message(words(currentLocale()).loading, shell.boardHost);\n              void load(true);\n              void setView("board");\n            },\n            (e) => attempt === selection && tell(String(e))\n          );\n        }\n      } : {}\n    });\n    function render() {\n      if (retired.signal.aborted || !snapshot || view !== "board") return;\n      const locale = currentLocale();\n      const now = Date.now();\n      const here = agents.latest()?.bots.find((b) => b.id === snapshot.bot.id);\n      const sig = JSON.stringify([\n        rev,\n        state,\n        here,\n        Math.floor(now / 6e4),\n        Math.floor(snapshot.fetchedAt / 6e4),\n        locale\n      ]);\n      if (sig === drawn && shell.boardHost.querySelector(".board")) return;\n      drawn = sig;\n      const scroll = Array.from(root.querySelectorAll(".col-body"), (el) => el.scrollTop);\n      const boardScroll = root.querySelector(".board")?.scrollLeft ?? 0;\n      const boardTop = root.querySelector(".board")?.scrollTop ?? 0;\n      const drawerScroll = root.querySelector(".drawer")?.scrollTop ?? 0;\n      shell.boardHost.replaceChildren(\n        boardView({\n          snapshot,\n          w: words(locale),\n          locale,\n          now,\n          state,\n          act,\n          picker: web.kfbPicker,\n          ...here ? { agentsOf: here } : {}\n        })\n      );\n      root.querySelectorAll(".col-body").forEach((el, i) => el.scrollTop = scroll[i] ?? 0);\n      const board = root.querySelector(".board");\n      if (board) {\n        board.scrollLeft = boardScroll;\n        board.scrollTop = boardTop;\n      }\n      const drawerEl = root.querySelector(".drawer");\n      if (drawerEl) drawerEl.scrollTop = drawerScroll;\n    }\n    function load(fresh) {\n      if (retired.signal.aborted) return Promise.resolve();\n      const wanted = file.botId + "|" + state.range;\n      if (loading && loadingFor === wanted) return loading;\n      loadingFor = wanted;\n      if (fresh) drawn = "";\n      const read = fetchBoard(file, state.range, fresh).then((reply) => {\n        if (retired.signal.aborted || loadingFor !== wanted) return;\n        rev = reply.rev;\n        snapshot = reply.snapshot;\n        render();\n      }).catch((error) => {\n        if (loadingFor !== wanted) return;\n        const text = error instanceof Error ? error.message : String(error);\n        if (snapshot) tell(text);\n        else failure(text, () => void load(true), shell.boardHost);\n      }).finally(() => {\n        if (loading === read) loading = null;\n      });\n      loading = read;\n      return read;\n    }\n    message(words(currentLocale()).loading, shell.boardHost);\n    orca.plugin.on("board.changed", (push) => {\n      if (push.demo && !file.demo) return hideLive(currentLocale());\n      if (view === "board" && push.botId === file.botId && push.rev !== rev && !document.hidden) void load(false);\n    });\n    orca.document?.onDidChange(() => {\n      if (file.demo || retired.signal.aborted) return;\n      void readFile().then(\n        (next) => {\n          if (next.demo && !file.demo) return hideLive(currentLocale());\n          if (next.botId === file.botId) return;\n          file = next;\n          snapshot = null;\n          rev = "";\n          drawn = "";\n          void load(true);\n        },\n        () => void 0\n      );\n    });\n    document.addEventListener("visibilitychange", () => {\n      if (retired.signal.aborted) return;\n      if (!document.hidden && !file.demo) {\n        root.hidden = true;\n        void checkMode().finally(() => {\n          root.hidden = false;\n        });\n      }\n      void orca.plugin.request("board.visibility", { ...targetOf(file), visible: !document.hidden }).catch(() => void 0);\n      if (!document.hidden && view === "board") void load(false);\n    });\n    document.addEventListener("keydown", (e) => {\n      if (e.key === "Escape" && state.selected) act.close();\n    });\n    const timer = setInterval(render, 3e4);\n    retired.signal.addEventListener("abort", () => {\n      clearInterval(timer);\n      agents.stop();\n      snapshot = null;\n      state.selected = null;\n      selection++;\n    });\n    shell.setView(view);\n    const first = view === "board" ? load(false) : null;\n    agents.start();\n    await first;\n  }\n  void start().catch((error) => failure(String(error)));\n})();\n</script>\n</body>\n</html>\n');
    return;
  }
  if (command !== "ensure") throw Error("Unknown command " + String(command));
  let reply;
  try {
    const request2 = JSON.parse(Buffer.from(args.join(""), "base64").toString("utf8"));
    const script = process.argv[1];
    const dir = (0, import_node_path4.join)((0, import_node_path4.dirname)(script), "..", "..");
    reply = await ensure(request2, { dir, script, env: process.env, execPath: process.execPath });
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  process.stdout.write(`
${REPLY_OPEN}${Buffer.from(JSON.stringify(reply)).toString("base64")}${REPLY_CLOSE}
`);
}
void main(process.argv.slice(2));
