// Built by scripts/build-editor.mjs from src/. Do not edit; run pnpm build.
"use strict";

// src/server/main.ts
var import_node_path4 = require("node:path");

// src/core/normalize.ts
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
  const text = opt(q.text);
  if (!text) return null;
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
  return { text, ...opt(q.gist) ? { gist: opt(q.gist) } : {}, decisions };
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
function task(value) {
  const i = obj(value);
  const number = num(i.number);
  if (number === null) throw Error("Missing number: number");
  const links = rows(i.links);
  const madeBy = nested(i.madeBy);
  const wait = nested(i.wait);
  return {
    number,
    uid: opt(i.uid) ?? String(number),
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
function itemsPage(value) {
  const v = obj(value);
  return { tasks: rows(v.items).map(task), next: opt(v.nextCursor) };
}
function mirrorOf(server) {
  const on = opt(server.on) ?? opt(server.name) ?? "";
  return { on, name: opt(server.name) ?? on };
}
function roster(value) {
  return rows(obj(value).bots).map((b) => ({
    id: str(b, "id"),
    name: str(b, "name"),
    server: b.server ? mirrorOf(nested(b.server)) : null
  }));
}
function chats(value) {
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
function agentRows(value) {
  return rows(value).map((a) => ({
    state: opt(a.state) ?? "done",
    title: opt(a.conversationName) ?? opt(a.taskTitle) ?? opt(a.displayName),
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

// src/core/web.ts
var PORT_TRIES = 20;
var REPLY_OPEN = "KFB[";
var REPLY_CLOSE = "]BFK";

// src/server/ensure.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto3 = require("node:crypto");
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
      log(`cli: orca ${args.join(" ")} failed: ${error instanceof Error ? error.message : String(error)}`);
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
    const message = envelopeError(envelope)?.message ?? (error instanceof Error ? error.message.split("\n").slice(-2).join(" ").trim() : "Command failed");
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
var import_node_crypto = require("node:crypto");
var import_node_net = require("node:net");
var import_node_os2 = require("node:os");
var import_node_zlib = require("node:zlib");

// src/core/demo.ts
var H = 60 * 60 * 1e3;
var chats2 = {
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
  branch: "fast-developer/" + name,
  agents,
  children
});
function task2(number, title, status2, chat2, at, extra = {}) {
  return {
    number,
    uid: "demo-" + number,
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
var DEMO_BOT = { id: "demo-fast-developer", name: "Fast Developer" };
function demoSnapshot(now = Date.now()) {
  const tasks = [
    task2(101, "Pick the onboarding layout for Pebble", "needs_you", chats2.web, now - 3 * H, {
      description: "Both onboarding layouts are on the preview site. They differ in how the first note gets created.",
      question: {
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
    task2(102, "Confirm the beta tester list for 2.4", "needs_you", chats2.home, now - 26 * H, {
      question: {
        text: "The 2.4 beta goes to the 40 testers from 2.3. Should anyone be added or removed?",
        decisions: []
      }
    }),
    task2(103, "Publish Pebble 2.4 to the beta channel", "waiting", chats2.release, now - 5 * H, {
      wait: { text: "Store review of build 2.4 (412)", at: now - 5 * H },
      links: [
        { kind: "automation", ref: "demo-automation-1", label: "Check the review status every hour", active: true }
      ]
    }),
    task2(104, "Sync engine: merge offline edits", "in_progress", chats2.home, now - H / 3, {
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
    task2(105, "Android home screen widget", "in_progress", chats2.mobile, now - H, {
      workers: [
        worker("demo-w-105a", "Widget layout and quick note button", "completed", now - 5 * H),
        worker("demo-w-105b", "Run the device tests", "failed", now - 2 * H, {
          reason: "emulator image download timed out"
        })
      ]
    }),
    task2(106, "Rotate the staging certificates", "planned", chats2.release, now - 30 * H, {
      snoozedUntil: now + 20 * H
    }),
    task2(107, "Triage last night's crash reports", "planned", chats2.auto, now - 8 * H, {
      links: [{ kind: "url", ref: "https://example.com/pebble/crashes/latest", label: null }]
    }),
    task2(108, "Dark mode for shared notes", "planned", chats2.web, now - 40 * H),
    task2(90, "Faster search in long notebooks", "done", chats2.web, now - 2 * H, {
      closeNote: "Search is under 100 ms for notebooks with 10,000 notes.",
      workers: [
        worker("demo-w-90a", "Index note titles and tags", "completed", now - 9 * H),
        worker("demo-w-90b", "Search results page", "completed", now - 8 * H),
        worker("demo-w-90c", "Review and benchmarks", "completed", now - 5 * H)
      ]
    }),
    task2(89, "Update the privacy page for 2.4", "done", chats2.release, now - 4 * H, {
      madeBy: { botId: "demo-scout", name: "Scout", chatId: "demo-scout-home" },
      closeNote: "Published with the new data retention section."
    }),
    task2(91, "Old note export format", "canceled", chats2.mobile, now - 3 * 24 * H, {
      closeNote: "Replaced by Markdown export."
    }),
    task2(80, "Tag colors", "done", chats2.web, now - 10 * 24 * H)
  ];
  return {
    bot: { ...DEMO_BOT, hostKey: "local", hostLabel: "Demo", homePath: null },
    chats: Object.values(chats2),
    tasks,
    chatAgents: [{ state: "waiting", title: "Mobile", chatId: chats2.mobile.id, since: now - H }],
    range: "week",
    closedTruncated: false,
    fetchedAt: now,
    warnings: [],
    demo: true
  };
}

// src/server/http.ts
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
var proofOf = (key, nonce, instance) => (0, import_node_crypto.createHmac)("sha256", key).update(`${nonce}.${instance}`).digest("hex");
function authorized(request2, key) {
  if (!key) return false;
  const given = Buffer.from(request2.headers.authorization ?? "");
  const wanted = Buffer.from("Bearer " + key);
  return given.length === wanted.length && (0, import_node_crypto.timingSafeEqual)(given, wanted);
}
var csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
function send(request2, response, status2, type, body) {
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
  const json = (request2, response, status2, value) => send(request2, response, status2, "application/json; charset=utf-8", JSON.stringify(value));
  return async (request2, response) => {
    const refuse = (status2, error) => json(request2, response, status2, { error });
    try {
      const { hosts, allowPublic } = o.config();
      if (!allowPublic && !isPrivateAddress(request2.socket.remoteAddress ?? ""))
        return refuse(403, "This board does not serve public internet addresses.");
      if (!allowedHost(request2.headers.host, o.port(), hosts)) return refuse(403, "Unknown host name.");
      const origin = request2.headers.origin;
      if (origin && origin !== `http://${request2.headers.host}`) return refuse(403, "Cross-origin request.");
      if (request2.method !== "GET" && request2.method !== "HEAD") {
        response.setHeader("allow", "GET, HEAD");
        return refuse(405, "The board only reads.");
      }
      const url = new URL(request2.url ?? "/", "http://board");
      if (url.pathname === "/") return send(request2, response, 200, "text/html; charset=utf-8", o.page);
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
      if (url.pathname === "/api/board") {
        const botId = url.searchParams.get("bot") ?? "";
        const wanted = url.searchParams.get("range");
        const range = wanted === "week" || wanted === "all" ? wanted : "today";
        let snapshot;
        if (url.searchParams.get("demo") === "1") {
          const bot = (await o.data.bots()).find((b) => b.id === botId);
          if (!bot) return refuse(404, "No such bot on this server.");
          const demo = demoSnapshot();
          snapshot = { ...demo, range, bot: { ...demo.bot, id: bot.id, name: bot.name } };
        } else snapshot = await o.data.snapshot(botId, range, url.searchParams.get("fresh") === "1");
        const rev = (0, import_node_crypto.createHash)("sha1").update(JSON.stringify({ ...snapshot, fetchedAt: 0 })).digest("hex");
        return json(request2, response, 200, { rev, snapshot });
      }
      return refuse(404, "Not found.");
    } catch (error) {
      return refuse(502, error instanceof Error ? error.message : String(error));
    }
  };
}

// src/server/serve.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_node_http = require("node:http");
var import_node_path3 = require("node:path");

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

// src/worker/read-bot.ts
var MAX_OPEN_PAGES = 10;
var MAX_CLOSED_PAGES = 20;
var MAX_LIVE_WORKERS = 16;
function memo(run) {
  const hits = /* @__PURE__ */ new Map();
  return (args, ttl) => {
    const key = JSON.stringify(args);
    const hit = hits.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
    const value = run(args);
    value.catch(() => hits.delete(key));
    hits.set(key, { at: Date.now(), ttl, value });
    if (hits.size > 400) {
      for (const [k, v] of hits) if (Date.now() - v.at > v.ttl) hits.delete(k);
    }
    return value;
  };
}
async function pages(read, base, max, stop) {
  const out = [];
  let cursor = null;
  const seen = /* @__PURE__ */ new Set();
  for (let page = 0; page < max; page++) {
    const result = itemsPage(await read([...base, ...cursor ? ["--cursor", cursor] : []], 0));
    out.push(...result.tasks);
    cursor = result.next;
    if (!cursor || seen.has(cursor) || stop(result.tasks)) return { tasks: out, more: !!cursor && stop(result.tasks) };
    seen.add(cursor);
  }
  return { tasks: out, more: !!cursor };
}
async function readBot(read, found, range, warn) {
  const { host, bot } = found;
  const at = host.args;
  const name = ["--bot", bot.name, ...at];
  const warnings = [];
  const soft = (p, fallback, what) => p.catch((error) => {
    const message = `${what}: ${error instanceof Error ? error.message : String(error)}`;
    warnings.push(message);
    warn(message);
    return fallback;
  });
  const start = rangeStart(range, Date.now());
  const [open, closed, chatList, work, treeData] = await Promise.all([
    pages(read, ["bot", "item", "list", ...name, "--limit", "100"], MAX_OPEN_PAGES, () => false),
    pages(
      read,
      ["bot", "item", "list", ...name, "--status", "done,canceled", "--limit", "100"],
      MAX_CLOSED_PAGES,
      (t) => (
        // Newest change first: once a page reaches before the range, later pages hold nothing newer.
        start !== null && t.some((x) => x.lastActivityAt < start)
      )
    ),
    soft(read(["bot", "chats", ...name], 6e4).then(chats), [], "orca bot chats"),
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
      (w) => read(["orchestration", "worker-show", "--dispatch", w.ref, ...at], 3e4).then(workerShow).catch(() => null)
    )
  );
  const runs = [...new Set(shows.flatMap((s) => s?.runId ? [s.runId] : []))].slice(0, 6);
  const runData = new Map(
    await Promise.all(
      runs.map(
        async (run) => [
          run,
          {
            tasks: await read(["orchestration", "task-list", "--run", run, "--full", ...at], 6e4).then(runTasks).catch(() => void 0),
            gates: await read(["orchestration", "gate-list", "--run", run, ...at], 3e4).then(gates).catch(() => [])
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

// src/server/data.ts
var SNAPSHOT_TTL = 1e4;
function boardData(run, label2, log) {
  const read = memo(run);
  const snapshots = /* @__PURE__ */ new Map();
  async function own() {
    try {
      return roster(await read(["bot", "list"], 3e4)).filter((b) => !b.server);
    } catch (error) {
      if (error instanceof CliError && error.code === UNAVAILABLE) throw error;
      const reason = (error instanceof Error ? error.message : String(error)).replace(/\.+\s*$/, "");
      throw Error(`Orca on ${label2()} did not answer (${reason}). Check that Orca is running there, then refresh.`, {
        cause: error
      });
    }
  }
  return {
    async bots() {
      return (await own()).map((b) => ({ id: b.id, name: b.name }));
    },
    async snapshot(botId, range, fresh) {
      const key = `${botId} ${range}`;
      const hit = snapshots.get(key);
      if (hit && !fresh && Date.now() - hit.at < SNAPSHOT_TTL) return hit.value;
      const value = (async () => {
        const bot = (await own()).find((b) => b.id === botId);
        if (!bot) throw Error("This bot is no longer on this server. Pick another one at the top of the page.");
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
    port: () => port,
    key: () => readKey(dir),
    config: () => config() ?? first,
    data
  });
  server.on("request", (request2, response) => void handle(request2, response));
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
var newId = () => (0, import_node_crypto2.randomBytes)(12).toString("hex");

// src/server/ensure.ts
var START_TIMEOUT = 15e3;
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function alive(dir, state) {
  const key = readKey(dir);
  if (!key) return Promise.resolve(false);
  const nonce = (0, import_node_crypto3.randomBytes)(16).toString("hex");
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
  const key = (0, import_node_crypto3.createPublicKey)({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  const sealed = (0, import_node_crypto3.publicEncrypt)({ key, padding: import_node_crypto3.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, secret);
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
    const running = state !== null && await alive(dir, state);
    if (req.action === "stop") {
      if (running) process.kill(state.pid);
      (0, import_node_fs3.rmSync)(file.state, { force: true });
      return { ok: true };
    }
    if (!readKey(dir)) (0, import_node_fs3.writeFileSync)(file.key, (0, import_node_crypto3.randomBytes)(32).toString("base64url") + "\n", { mode: 384 });
    (0, import_node_fs3.chmodSync)(file.key, 384);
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
      hosts: [.../* @__PURE__ */ new Set([...req.hosts, ...before?.hosts ?? []])].slice(0, 10),
      allowPublic: req.allowPublic
    });
    let current = state;
    let started = false;
    if (!running || state.version !== req.version) {
      if (running) {
        process.kill(state.pid);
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
      const until = Date.now() + START_TIMEOUT;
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
    await serve(args[0], args[1], args[2], '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Kanban for Bot</title>\n<!-- Built by scripts/build-editor.mjs from ui/. Do not edit; run pnpm build. -->\n<link rel="icon" href="data:,">\n<style>\n@font-face {\nfont-family: \'Geist\';\nsrc: url(data:font/woff2;base64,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) format(\'woff2\');\nfont-weight: 100 900;\nfont-display: swap;\n}\n[hidden] {\ndisplay: none !important;\n}\n:root {\ncolor-scheme: dark;\n--bg: var(--orca-background, #0e1013);\n--lane: #14171b;\n--card: var(--orca-card, #1b1f25);\n--card-hover: #222730;\n--raise: #262c35;\n--line: var(--orca-border, #2a303a);\n--fg: var(--orca-foreground, #e7eaee);\n--dim: var(--orca-muted-foreground, #9aa3af);\n--faint: #6b7480;\n--accent: #8b8cf8;\n--needs: #f2b34b;\n--run: #55c2a2;\n--wait: #8f9bf0;\n--plan: #9aa3af;\n--done: #55c2a2;\n--bad: #ef7d6d;\n--needs-soft: #f2b34b1f;\n--run-soft: #55c2a21f;\n--wait-soft: #8f9bf01f;\n--bad-soft: #ef7d6d1c;\n--shadow: 0 18px 50px #000000a6;\n--sans: \'Geist\', var(--orca-font-sans, system-ui), -apple-system, \'Segoe UI\', sans-serif;\n--mono: var(--orca-font-mono, ui-monospace), \'SF Mono\', Menlo, monospace;\n--r: 8px;\n}\nhtml.light {\ncolor-scheme: light;\n--bg: var(--orca-background, #f3f4f6);\n--lane: #e9ebee;\n--card: var(--orca-card, #fff);\n--card-hover: #fff;\n--raise: #f3f4f6;\n--line: var(--orca-border, #d6dae0);\n--fg: var(--orca-foreground, #171a1f);\n--dim: var(--orca-muted-foreground, #555e6b);\n--faint: #7d8693;\n--accent: #4f50c4;\n--needs: #a66a00;\n--run: #107a5c;\n--wait: #4350c4;\n--plan: #555e6b;\n--done: #107a5c;\n--bad: #c0392b;\n--needs-soft: #a66a001c;\n--run-soft: #107a5c1c;\n--wait-soft: #4350c41c;\n--bad-soft: #c0392b14;\n--shadow: 0 18px 50px #1b20302e;\n}\n* {\nbox-sizing: border-box;\n}\nhtml,\nbody {\nmargin: 0;\nheight: 100%;\nbackground: var(--bg);\ncolor: var(--fg);\nfont: 13px/1.4 var(--sans);\n}\nbutton {\nfont: inherit;\ncolor: inherit;\ncursor: pointer;\n}\n.icon {\nwidth: 14px;\nheight: 14px;\nflex: none;\nfill: none;\nstroke: currentColor;\nstroke-width: 2;\nstroke-linecap: round;\nstroke-linejoin: round;\n}\n.icon.small {\nwidth: 12px;\nheight: 12px;\n}\n.muted {\ncolor: var(--dim);\n}\n#app,\n.app {\nheight: 100%;\n}\n.app {\ndisplay: flex;\nflex-direction: column;\nposition: relative;\noverflow: hidden;\n}\n.top {\npadding: 10px 14px 8px;\nborder-bottom: 1px solid var(--line);\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.top-row {\ndisplay: flex;\nalign-items: center;\ngap: 10px;\nflex-wrap: wrap;\nmin-width: 0;\n}\n.bot {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmin-width: 0;\n}\n.avatar {\nwidth: 24px;\nheight: 24px;\nborder-radius: 6px;\ndisplay: grid;\nplace-items: center;\nbackground: linear-gradient(135deg, var(--accent), var(--run));\ncolor: #fff;\nfont-weight: 700;\nfont-size: 12px;\n}\n.bot-name {\nfont-weight: 650;\nfont-size: 15px;\n}\n.host {\ncolor: var(--dim);\nfont-size: 12px;\npadding: 1px 6px;\nborder: 1px solid var(--line);\nborder-radius: 999px;\n}\n.demo-tag {\nfont-size: 11px;\ncolor: var(--wait);\nbackground: var(--wait-soft);\nborder-radius: 999px;\npadding: 2px 8px;\n}\n.spacer {\nflex: 1;\n}\n.needs-banner {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid color-mix(in srgb, var(--needs) 50%, transparent);\nbackground: var(--needs-soft);\ncolor: var(--needs);\nborder-radius: 999px;\npadding: 3px 10px;\nfont-weight: 600;\n}\n.segmented {\ndisplay: inline-flex;\nalign-items: center;\ngap: 2px;\nbackground: var(--lane);\nborder: 1px solid var(--line);\nborder-radius: 8px;\npadding: 2px;\n}\n.seg-label {\ncolor: var(--dim);\nfont-size: 12px;\npadding: 0 6px;\n}\n.seg {\nborder: 0;\nbackground: transparent;\nborder-radius: 6px;\npadding: 3px 8px;\ncolor: var(--dim);\n}\n.seg[aria-pressed=\'true\'] {\nbackground: var(--card);\ncolor: var(--fg);\nbox-shadow: 0 1px 2px #0003;\n}\n.icon-btn {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: transparent;\nborder-radius: 8px;\npadding: 4px 7px;\ncolor: var(--dim);\n}\n.icon-btn:hover {\ncolor: var(--fg);\nbackground: var(--raise);\n}\n.fetched {\nfont-size: 12px;\n}\n.chips {\ndisplay: flex;\ngap: 6px;\noverflow-x: auto;\npadding-bottom: 2px;\nscrollbar-width: thin;\n}\n.chip {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: var(--card);\nborder-radius: 999px;\npadding: 4px 10px;\nwhite-space: nowrap;\ncolor: var(--dim);\nmax-width: 280px;\n}\n.chip:hover {\ncolor: var(--fg);\n}\n.chip[aria-pressed=\'true\'] {\ncolor: var(--fg);\nborder-color: var(--accent);\nbackground: color-mix(in srgb, var(--accent) 14%, var(--card));\n}\n.chip-title {\noverflow: hidden;\ntext-overflow: ellipsis;\n}\n.chip-count {\nfont-variant-numeric: tabular-nums;\ncolor: var(--faint);\n}\n.chip-needs {\nbackground: var(--needs);\ncolor: #14171b;\nborder-radius: 999px;\nfont-size: 11px;\nfont-weight: 700;\npadding: 0 6px;\n}\n.warning {\ndisplay: flex;\ngap: 6px;\nalign-items: center;\ncolor: var(--needs);\nfont-size: 12px;\n}\n.board {\nflex: 1;\ndisplay: grid;\ngrid-auto-flow: column;\ngrid-auto-columns: minmax(260px, 1fr);\ngap: 10px;\npadding: 10px 14px 14px;\noverflow-x: auto;\nmin-height: 0;\n}\n.column {\ndisplay: flex;\nflex-direction: column;\nmin-height: 0;\nbackground: var(--lane);\nborder-radius: 10px;\nborder: 1px solid color-mix(in srgb, var(--line) 60%, transparent);\n}\n.col-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\npadding: 10px 12px 6px;\nfont-weight: 600;\n}\n.col-head .dot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: var(--plan);\n}\n.col-needs_you .dot {\nbackground: var(--needs);\nbox-shadow: 0 0 0 3px var(--needs-soft);\n}\n.col-in_progress .dot {\nbackground: var(--run);\n}\n.col-waiting .dot {\nbackground: var(--wait);\n}\n.col-closed .dot {\nbackground: var(--faint);\n}\n.col-count {\ncolor: var(--faint);\nfont-variant-numeric: tabular-nums;\nfont-weight: 500;\n}\n.col-body {\nflex: 1;\noverflow-y: auto;\npadding: 4px 8px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 8px;\n}\n.empty {\ncolor: var(--faint);\ntext-align: center;\npadding: 18px 0;\nfont-size: 12px;\n}\n.more-closed {\nborder: 1px dashed var(--line);\nbackground: transparent;\ncolor: var(--dim);\nborder-radius: 8px;\npadding: 6px;\n}\n.card {\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-radius: var(--r);\npadding: 9px 10px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\ncursor: pointer;\ntransition:\nborder-color 0.12s,\nbackground 0.12s;\n}\n.card:hover {\nbackground: var(--card-hover);\nborder-color: color-mix(in srgb, var(--accent) 35%, var(--line));\n}\n.card:focus-visible,\n.card.is-selected {\noutline: 2px solid var(--accent);\noutline-offset: -1px;\n}\n.card.status-needs_you {\nborder-left: 3px solid var(--needs);\n}\n.card.is-blocked {\nborder-left: 3px solid var(--bad);\n}\n.card.is-snoozed {\nopacity: 0.6;\n}\n.col-closed .card {\nopacity: 0.85;\n}\n.card-top {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-size: 12px;\ncolor: var(--dim);\nmin-width: 0;\n}\n.num {\nfont-family: var(--mono);\ncolor: var(--faint);\n}\n.chat-chip {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nmin-width: 0;\ncolor: var(--dim);\n}\n.chat-chip span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nmax-width: 150px;\n}\n.age {\nmargin-left: auto;\nwhite-space: nowrap;\ncolor: var(--faint);\n}\n.card-title {\nfont-weight: 560;\nline-height: 1.35;\ndisplay: -webkit-box;\n-webkit-line-clamp: 3;\n-webkit-box-orient: vertical;\noverflow: hidden;\n}\n.blocked-tag {\ndisplay: inline-flex;\nalign-self: flex-start;\nalign-items: center;\ngap: 4px;\ncolor: var(--bad);\nbackground: var(--bad-soft);\nborder-radius: 4px;\npadding: 1px 6px;\nfont-size: 11px;\nfont-weight: 650;\ntext-transform: uppercase;\nletter-spacing: 0.03em;\n}\n.blockers {\ndisplay: flex;\nflex-direction: column;\ngap: 3px;\n}\n.blocker {\ndisplay: flex;\ngap: 6px;\nalign-items: flex-start;\nfont-size: 12px;\ncolor: var(--dim);\n}\n.blocker .icon {\nmargin-top: 2px;\n}\n.blocker span {\noverflow: hidden;\ndisplay: -webkit-box;\n-webkit-line-clamp: 2;\n-webkit-box-orient: vertical;\n}\n.blocker-worker,\n.blocker-agent,\n.blocker-chat,\n.blocker-human,\n.blocker-gate {\ncolor: var(--bad);\n}\n.blocker-wait,\n.blocker-dependency {\ncolor: var(--wait);\n}\n.blocker-snooze {\ncolor: var(--faint);\n}\n.blocker.more {\ncolor: var(--faint);\npadding-left: 20px;\n}\n.question {\nbackground: var(--needs-soft);\nborder: 1px solid color-mix(in srgb, var(--needs) 35%, transparent);\nborder-radius: 6px;\npadding: 8px;\ndisplay: flex;\nflex-direction: column;\ngap: 6px;\n}\n.question-text {\nwhite-space: pre-wrap;\n}\n.clamp-4 {\ndisplay: -webkit-box;\n-webkit-line-clamp: 4;\n-webkit-box-orient: vertical;\noverflow: hidden;\n}\n.decision-q {\nfont-size: 12px;\ncolor: var(--dim);\nmargin-bottom: 3px;\n}\n.replies {\ndisplay: flex;\nflex-wrap: wrap;\ngap: 4px;\n}\n.reply {\ndisplay: inline-flex;\nalign-items: center;\ngap: 4px;\nborder: 1px solid color-mix(in srgb, var(--needs) 45%, var(--line));\nbackground: var(--card);\nborder-radius: 999px;\npadding: 2px 9px;\nfont-size: 12px;\n}\n.reply.recommended {\nborder-color: var(--needs);\nfont-weight: 600;\n}\n.reply .icon {\nwidth: 11px;\nheight: 11px;\ncolor: var(--needs);\n}\n.answer {\ndisplay: inline-flex;\nalign-self: flex-start;\nalign-items: center;\ngap: 6px;\nborder: 0;\nborder-radius: 6px;\npadding: 5px 10px;\nbackground: var(--needs);\ncolor: #14171b;\nfont-weight: 650;\n}\n.answer:hover {\nfilter: brightness(1.08);\n}\n.card-foot {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\nmin-height: 18px;\n}\n.card-foot:empty {\ndisplay: none;\n}\n.progress {\ndisplay: inline-flex;\nalign-items: center;\ngap: 5px;\nborder: 1px solid var(--line);\nbackground: transparent;\nborder-radius: 999px;\npadding: 1px 8px 1px 5px;\nfont-size: 12px;\ncolor: var(--dim);\nfont-variant-numeric: tabular-nums;\n}\n.progress:hover {\ncolor: var(--fg);\nborder-color: var(--accent);\n}\n.progress-bad {\ncolor: var(--bad);\n}\n.progress-live {\ncolor: var(--run);\n}\n.made-by,\n.closed-tag {\ndisplay: inline-flex;\ngap: 4px;\nalign-items: center;\nfont-size: 12px;\ncolor: var(--faint);\n}\n.closed-tag.canceled {\ncolor: var(--faint);\ntext-decoration: line-through;\n}\n.glyph {\nwidth: 14px;\nheight: 14px;\nflex: none;\n}\n.glyph .ring {\nfill: none;\nstroke: var(--faint);\nstroke-width: 1.6;\n}\n.glyph .fill {\nfill: var(--faint);\n}\n.glyph .mark {\nfill: none;\nstroke: var(--card);\nstroke-width: 1.8;\nstroke-linecap: round;\nstroke-linejoin: round;\n}\n.glyph-working .ring {\nstroke: var(--run);\n}\n.glyph-working .fill {\nfill: var(--run);\n}\n.glyph-done .ring {\nstroke: var(--done);\n}\n.glyph-done .fill {\nfill: var(--done);\n}\n.glyph-failed .ring,\n.glyph-stopped .ring {\nstroke: var(--bad);\n}\n.glyph-failed .fill,\n.glyph-stopped .fill {\nfill: var(--bad);\n}\n.glyph-canceled .fill {\nfill: var(--faint);\n}\n.glyph-missing .ring,\n.glyph-unknown .ring {\nstroke-dasharray: 2 2;\n}\n.subissues {\ndisplay: flex;\nflex-direction: column;\nborder-top: 1px solid var(--line);\nmargin-top: 2px;\npadding-top: 4px;\n}\n.sub {\ndisplay: flex;\nalign-items: center;\ngap: 7px;\nborder: 0;\nbackground: transparent;\ntext-align: left;\npadding: 4px 2px;\nborder-radius: 5px;\nmin-width: 0;\n}\n.sub:hover {\nbackground: var(--raise);\n}\n.sub-title {\nflex: 1;\nmin-width: 0;\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\nfont-size: 12.5px;\n}\n.sub-kids {\ndisplay: inline-flex;\ngap: 2px;\nalign-items: center;\ncolor: var(--faint);\nfont-size: 11px;\n}\n.sub-age {\ncolor: var(--faint);\nfont-size: 11px;\nwhite-space: nowrap;\n}\n.sub-empty {\ncolor: var(--faint);\nfont-size: 12px;\npadding: 4px;\n}\n.ws {\npadding-left: calc(var(--depth) * 14px);\n}\n.ws-row {\ndisplay: flex;\nalign-items: center;\ngap: 6px;\nfont-size: 12.5px;\npadding: 2px 0;\n}\n.ws-name {\nfont-family: var(--mono);\nfont-size: 12px;\n}\n.agent-dot {\nwidth: 8px;\nheight: 8px;\nborder-radius: 50%;\nbackground: var(--faint);\n}\n.agent-working {\nbackground: var(--run);\n}\n.agent-blocked,\n.agent-waiting {\nbackground: var(--bad);\nbox-shadow: 0 0 0 3px var(--bad-soft);\n}\n.drawer {\nposition: absolute;\ntop: 0;\nright: 0;\nbottom: 0;\nwidth: min(460px, 92vw);\nbackground: var(--card);\nborder-left: 1px solid var(--line);\nbox-shadow: var(--shadow);\noverflow-y: auto;\npadding: 12px 16px 24px;\ndisplay: flex;\nflex-direction: column;\ngap: 10px;\nz-index: 5;\n}\n.d-head {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\n}\n.crumbs {\nflex: 1;\ndisplay: flex;\ngap: 6px;\nalign-items: center;\ncolor: var(--dim);\nfont-size: 12px;\nmin-width: 0;\noverflow: hidden;\nwhite-space: nowrap;\n}\n.crumbs .sep {\ncolor: var(--faint);\n}\n.d-parent {\ndisplay: flex;\nalign-items: center;\ngap: 4px;\nfont-size: 12px;\n}\n.parent-link {\ndisplay: inline-flex;\nalign-items: center;\ngap: 6px;\nborder: 1px solid var(--line);\nbackground: var(--raise);\nborder-radius: 6px;\npadding: 3px 8px;\nmin-width: 0;\nmax-width: 100%;\n}\n.parent-link span {\noverflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;\n}\n.d-title-row {\ndisplay: flex;\nalign-items: center;\ngap: 8px;\n}\n.d-title {\nmargin: 0;\nfont-size: 17px;\nline-height: 1.3;\n}\n.d-actions {\ndisplay: flex;\ngap: 8px;\n}\n.pill {\nfont-size: 11px;\nfont-weight: 650;\nborder-radius: 999px;\npadding: 2px 8px;\nbackground: var(--raise);\ncolor: var(--dim);\n}\n.pill.status-needs_you {\nbackground: var(--needs-soft);\ncolor: var(--needs);\n}\n.pill.status-in_progress,\n.pill.worker-working {\nbackground: var(--run-soft);\ncolor: var(--run);\n}\n.pill.status-waiting {\nbackground: var(--wait-soft);\ncolor: var(--wait);\n}\n.pill.status-done,\n.pill.worker-done {\nbackground: var(--run-soft);\ncolor: var(--done);\n}\n.pill.worker-failed,\n.pill.worker-stopped {\nbackground: var(--bad-soft);\ncolor: var(--bad);\n}\n.d-section h3 {\nmargin: 6px 0 6px;\nfont-size: 11px;\ntext-transform: uppercase;\nletter-spacing: 0.05em;\ncolor: var(--faint);\n}\n.d-text {\nmargin: 0;\nwhite-space: pre-wrap;\ncolor: var(--fg);\noverflow-wrap: anywhere;\n}\n.d-strong {\nmargin: 0 0 4px;\nfont-weight: 600;\n}\n.d-meta {\ncolor: var(--faint);\nfont-size: 11px;\nmargin-top: auto;\nfont-family: var(--mono);\noverflow-wrap: anywhere;\n}\n.bar {\nheight: 4px;\nbackground: var(--raise);\nborder-radius: 4px;\noverflow: hidden;\nmargin-bottom: 6px;\n}\n.bar span {\ndisplay: block;\nheight: 100%;\nbackground: var(--done);\n}\n.links {\nlist-style: none;\nmargin: 0;\npadding: 0;\ndisplay: flex;\nflex-direction: column;\ngap: 4px;\n}\n.links li {\ndisplay: flex;\ngap: 6px;\nalign-items: center;\nfont-size: 12.5px;\noverflow-wrap: anywhere;\n}\n.message {\nheight: 100%;\ndisplay: grid;\nplace-content: center;\ntext-align: center;\ngap: 10px;\ncolor: var(--dim);\npadding: 24px;\n}\n.message.failure {\nmax-width: 640px;\nmargin: 0 auto;\njustify-items: center;\n}\n.message.failure strong {\ncolor: var(--bad);\nfont-size: 15px;\n}\n.message.failure p {\ncolor: var(--fg);\noverflow-wrap: anywhere;\n}\n.message.failure .hint {\ncolor: var(--dim);\nfont-family: var(--mono);\nfont-size: 12px;\n}\n.toast {\nposition: fixed;\nbottom: 14px;\nleft: 50%;\ntransform: translateX(-50%);\nbackground: var(--raise);\ncolor: var(--fg);\nborder: 1px solid var(--line);\nborder-radius: 8px;\npadding: 8px 12px;\nbox-shadow: var(--shadow);\nz-index: 10;\nmax-width: 90vw;\n}\n@media (max-width: 720px) {\n.board {\ngrid-auto-flow: row;\ngrid-auto-columns: auto;\noverflow-y: auto;\n}\n.column {\nmin-height: auto;\n}\n.col-body {\noverflow: visible;\n}\n}\n.bot-picker {\nfont: 650 15px var(--sans);\ncolor: var(--fg);\nbackground: var(--card);\nborder: 1px solid var(--line);\nborder-radius: var(--r);\npadding: 3px 8px;\nmax-width: 60vw;\n}\n.offline {\nposition: fixed;\nleft: 50%;\nbottom: 16px;\ntransform: translateX(-50%);\nwidth: max-content;\nmax-width: calc(100vw - 32px);\nbackground: var(--card);\nborder: 1px solid var(--bad);\ncolor: var(--fg);\nborder-radius: var(--r);\npadding: 10px 14px;\nbox-shadow: var(--shadow);\nz-index: 30;\n}\n</style>\n</head>\n<body>\n<div id="app"></div>\n<script>"use strict";\n(() => {\n  // src/core/model.ts\n  var openStatuses = ["needs_you", "in_progress", "waiting", "planned"];\n  var isClosed = (status) => status === "done" || status === "canceled";\n  var isLiveWorker = (state) => state === "working" || state === "unknown";\n\n  // src/core/board.ts\n  var DAY = 24 * 60 * 60 * 1e3;\n  function startOfDay(now) {\n    const d = new Date(now);\n    d.setHours(0, 0, 0, 0);\n    return d.getTime();\n  }\n  function rangeStart(range, now) {\n    if (range === "today") return startOfDay(now);\n    if (range === "week") return startOfDay(now) - 6 * DAY;\n    return null;\n  }\n  var matchesChat = (task, filter) => filter === "all" || (filter === "automations" ? task.chat?.kind === "automation" : task.chat?.id === filter);\n  function chips(snapshot) {\n    const open = snapshot.tasks.filter((t) => !isClosed(t.status));\n    const count = (f) => {\n      const list2 = open.filter((t) => matchesChat(t, f));\n      return { open: list2.length, needsYou: list2.filter((t) => t.status === "needs_you").length };\n    };\n    const known = new Map(snapshot.chats.map((c) => [c.id, c]));\n    for (const t of snapshot.tasks) if (t.chat && !known.has(t.chat.id)) known.set(t.chat.id, t.chat);\n    const list = [...known.values()];\n    const order = { home: 0, chat: 1, automation: 2 };\n    list.sort((a, b) => order[a.kind] - order[b.kind]);\n    const out = [{ id: "all", title: "All", kind: "all", ...count("all") }];\n    for (const c of list)\n      if (c.kind !== "automation") out.push({ id: c.id, title: c.title, kind: c.kind, ...count(c.id) });\n    if (list.some((c) => c.kind === "automation"))\n      out.push({ id: "automations", title: "Automations", kind: "automations", ...count("automations") });\n    return out;\n  }\n  function columns(snapshot, filter, range, now) {\n    const tasks = snapshot.tasks.filter((t) => matchesChat(t, filter));\n    const out = openStatuses.map((status) => {\n      const list = tasks.filter((t) => t.status === status);\n      list.sort(\n        (a, b) => snoozed(a, now) !== snoozed(b, now) ? Number(snoozed(a, now)) - Number(snoozed(b, now)) : status === "needs_you" ? a.lastActivityAt - b.lastActivityAt : b.lastActivityAt - a.lastActivityAt\n      );\n      return { status, tasks: list, hidden: 0 };\n    });\n    const start2 = rangeStart(range, now);\n    const closed = tasks.filter((t) => isClosed(t.status));\n    const shown = closed.filter((t) => start2 === null || (t.closedAt ?? t.lastActivityAt) >= start2);\n    shown.sort((a, b) => (b.closedAt ?? b.lastActivityAt) - (a.closedAt ?? a.lastActivityAt));\n    out.push({ status: "closed", tasks: shown, hidden: closed.length - shown.length });\n    return out;\n  }\n  var snoozed = (task, now) => !isClosed(task.status) && task.snoozedUntil !== null && task.snoozedUntil > now;\n  function progress(task) {\n    const total = task.workers.length;\n    const done = task.workers.filter((w2) => w2.state === "completed").length;\n    const failed = task.workers.filter((w2) => w2.state === "failed" || w2.state === "stopped" || w2.neverStarted).length;\n    const live = task.workers.filter((w2) => isLiveWorker(w2.state)).length;\n    return { total, done, failed, live };\n  }\n  var waitsForPerson = (a) => a.state === "blocked" || a.state === "waiting";\n  function blockedAgents(node, path = []) {\n    if (!node) return [];\n    const here = [...path, node.name];\n    return [\n      ...node.agents.filter(waitsForPerson).map((agent) => ({ where: here.join(" \\u203A "), agent })),\n      ...node.children.flatMap((c) => blockedAgents(c, here))\n    ];\n  }\n  function unanswered(w2, all) {\n    const ended = w2.settledAt ?? w2.startedAt ?? 0;\n    return !all.some(\n      (o) => o !== w2 && (o.title === w2.title && (o.startedAt ?? 0) >= (w2.startedAt ?? 0) || (o.startedAt ?? 0) > ended)\n    );\n  }\n  function blockers(task, chatAgents, now) {\n    if (isClosed(task.status)) return [];\n    const out = [];\n    if (task.status === "needs_you")\n      out.push({ kind: "question", text: task.question?.gist ?? task.question?.text ?? "Waiting for your answer" });\n    if (task.wait) out.push({ kind: "wait", text: task.wait.text });\n    else if (task.status === "waiting") out.push({ kind: "wait", text: "Waiting on something outside the bot" });\n    if (snoozed(task, now)) out.push({ kind: "snooze", text: new Date(task.snoozedUntil).toISOString() });\n    const chatAgent = task.chat && chatAgents.find((a) => a.chatId === task.chat.id && waitsForPerson(a));\n    if (chatAgent) out.push({ kind: "chat", text: task.chat.title });\n    for (const w2 of task.workers) {\n      if ((w2.state === "failed" || w2.state === "stopped" || w2.neverStarted) && unanswered(w2, task.workers))\n        out.push({\n          kind: "worker",\n          text: `${w2.title}${w2.reason ? " \\u2014 " + w2.reason : w2.neverStarted ? " \\u2014 never started" : ""}`,\n          worker: w2.ref\n        });\n      if (!isLiveWorker(w2.state)) continue;\n      for (const { where } of blockedAgents(w2.workspace)) out.push({ kind: "agent", text: where, worker: w2.ref });\n      const o = w2.orchestration;\n      if (!o) continue;\n      if (o.waitingOnHuman) out.push({ kind: "human", text: w2.title, worker: w2.ref });\n      for (const g of o.gates) out.push({ kind: "gate", text: g.question, worker: w2.ref });\n      for (const d of o.deps)\n        if (d.status !== "completed" && d.status !== "done")\n          out.push({ kind: "dependency", text: d.title, worker: w2.ref });\n    }\n    return out;\n  }\n  function needsYou(snapshot) {\n    return snapshot.tasks.filter((t) => t.status === "needs_you");\n  }\n  function itemLink(botId2, number) {\n    return `orca://bot/${encodeURIComponent(botId2)}?botItem=${number}`;\n  }\n\n  // src/core/boardfile.ts\n  var BOARD_KIND = "orca-bot-task-board";\n  function serializeBoardFile(file) {\n    return JSON.stringify(\n      {\n        kind: BOARD_KIND,\n        version: 1,\n        bot: file.bot,\n        botId: file.botId,\n        ...file.host ? { host: file.host } : {},\n        ...file.demo ? { demo: true } : {},\n        note: "Opens the Kanban for Bot plugin view of this bot. Read-only; safe to delete."\n      },\n      null,\n      2\n    ) + "\\n";\n  }\n  function parseBoardFile(text) {\n    let value;\n    try {\n      value = JSON.parse(text);\n    } catch {\n      return { error: "This file is not a board file (invalid JSON)." };\n    }\n    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "This file is not a board file." };\n    const v = value;\n    if (v.kind !== BOARD_KIND) return { error: "This file is not a Kanban for Bot file." };\n    if (typeof v.botId !== "string" || !v.botId || typeof v.bot !== "string")\n      return { error: "The board file names no bot." };\n    return {\n      bot: v.bot,\n      botId: v.botId,\n      ...typeof v.host === "string" ? { host: v.host } : {},\n      ...v.demo === true ? { demo: true } : {},\n      ...v.demo === true && v.view && typeof v.view === "object" && !Array.isArray(v.view) ? { view: v.view } : {}\n    };\n  }\n\n  // src/core/labels.ts\n  var en = {\n    needs_you: "Needs you",\n    in_progress: "In progress",\n    waiting: "Waiting",\n    planned: "Planned",\n    done: "Done",\n    canceled: "Canceled",\n    closed: "Closed",\n    all: "All",\n    automations: "Automations",\n    today: "Today",\n    week: "7 days",\n    allTime: "All",\n    answer: "Answer in Orca",\n    open: "Open in Orca",\n    workers: "Workers",\n    parent: "Parent",\n    blocked: "Blocked",\n    question: "Waiting for your answer",\n    waitsOn: "Waits on",\n    snoozed: "Snoozed until",\n    failed: "Worker failed",\n    agent: "Agent needs a person in",\n    chat: "Chat waits for permission",\n    dependency: "Waits for task",\n    gate: "Decision needed",\n    human: "Worker waits for a person",\n    empty: "Nothing here",\n    refresh: "Refresh",\n    doneMeans: "Done means",\n    report: "Report",\n    madeBy: "Made by",\n    links: "Links",\n    workspaces: "Workspaces",\n    progress: "Progress",\n    closedHidden: "more closed outside this range",\n    noWorkers: "No workers yet",\n    replies: "Replies",\n    demo: "Demo data",\n    chatLabel: "Chat",\n    started: "started",\n    settled: "ended",\n    loading: "Reading the board\\u2026",\n    pickBot: "Bot",\n    noKey: "This link has no valid key. Open the board with the Kanban button in Orca.",\n    serverGone: "The board server is not answering. Press the Kanban button in Orca again: it starts the server anew.",\n    noBots: "There are no bots on this server.",\n    opening: "Opening Orca\\u2026 If nothing happens, allow your browser to open Orca.",\n    demoNoOpen: "Demo data: there is nothing to open in Orca.",\n    webHint: "Press the Kanban button in Orca to try again. Server log: ~/.orca/kanban-for-bot/server.log",\n    loadFailed: "The board could not be loaded",\n    logsHint: "Details: orca plugin logs brekit.kanban-for-bot (installed from a folder: local.kanban-for-bot)"\n  };\n  var ru = {\n    needs_you: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0441",\n    in_progress: "\\u0412 \\u0440\\u0430\\u0431\\u043E\\u0442\\u0435",\n    waiting: "\\u041E\\u0436\\u0438\\u0434\\u0430\\u0435\\u0442",\n    planned: "\\u0417\\u0430\\u043F\\u043B\\u0430\\u043D\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u043E",\n    done: "\\u0413\\u043E\\u0442\\u043E\\u0432\\u043E",\n    canceled: "\\u041E\\u0442\\u043C\\u0435\\u043D\\u0435\\u043D\\u043E",\n    closed: "\\u0417\\u0430\\u043A\\u0440\\u044B\\u0442\\u044B\\u0435",\n    all: "\\u0412\\u0441\\u0435",\n    automations: "\\u0410\\u0432\\u0442\\u043E\\u043C\\u0430\\u0442\\u0438\\u0437\\u0430\\u0446\\u0438\\u0438",\n    today: "\\u0421\\u0435\\u0433\\u043E\\u0434\\u043D\\u044F",\n    week: "7 \\u0434\\u043D\\u0435\\u0439",\n    allTime: "\\u0412\\u0441\\u0435",\n    answer: "\\u041E\\u0442\\u0432\\u0435\\u0442\\u0438\\u0442\\u044C \\u0432 Orca",\n    open: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044C \\u0432 Orca",\n    workers: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440\\u044B",\n    parent: "\\u0420\\u043E\\u0434\\u0438\\u0442\\u0435\\u043B\\u044C",\n    blocked: "\\u0417\\u0430\\u0431\\u043B\\u043E\\u043A\\u0438\\u0440\\u043E\\u0432\\u0430\\u043D\\u043E",\n    question: "\\u0416\\u0434\\u0451\\u0442 \\u0432\\u0430\\u0448\\u0435\\u0433\\u043E \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430",\n    waitsOn: "\\u0416\\u0434\\u0451\\u0442",\n    snoozed: "\\u041E\\u0442\\u043B\\u043E\\u0436\\u0435\\u043D\\u043E \\u0434\\u043E",\n    failed: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440 \\u0443\\u043F\\u0430\\u043B",\n    agent: "\\u0410\\u0433\\u0435\\u043D\\u0442\\u0443 \\u043D\\u0443\\u0436\\u0435\\u043D \\u0447\\u0435\\u043B\\u043E\\u0432\\u0435\\u043A \\u0432",\n    chat: "\\u0427\\u0430\\u0442 \\u0436\\u0434\\u0451\\u0442 \\u0440\\u0430\\u0437\\u0440\\u0435\\u0448\\u0435\\u043D\\u0438\\u044F",\n    dependency: "\\u0416\\u0434\\u0451\\u0442 \\u0437\\u0430\\u0434\\u0430\\u0447\\u0443",\n    gate: "\\u041D\\u0443\\u0436\\u043D\\u043E \\u0440\\u0435\\u0448\\u0435\\u043D\\u0438\\u0435",\n    human: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440 \\u0436\\u0434\\u0451\\u0442 \\u0447\\u0435\\u043B\\u043E\\u0432\\u0435\\u043A\\u0430",\n    empty: "\\u041F\\u0443\\u0441\\u0442\\u043E",\n    refresh: "\\u041E\\u0431\\u043D\\u043E\\u0432\\u0438\\u0442\\u044C",\n    doneMeans: "\\u041A\\u0440\\u0438\\u0442\\u0435\\u0440\\u0438\\u0439 \\u0433\\u043E\\u0442\\u043E\\u0432\\u043D\\u043E\\u0441\\u0442\\u0438",\n    report: "\\u041E\\u0442\\u0447\\u0451\\u0442",\n    madeBy: "\\u0421\\u043E\\u0437\\u0434\\u0430\\u043B",\n    links: "\\u0421\\u0441\\u044B\\u043B\\u043A\\u0438",\n    workspaces: "\\u0420\\u0430\\u0431\\u043E\\u0447\\u0438\\u0435 \\u043F\\u0440\\u043E\\u0441\\u0442\\u0440\\u0430\\u043D\\u0441\\u0442\\u0432\\u0430",\n    progress: "\\u041F\\u0440\\u043E\\u0433\\u0440\\u0435\\u0441\\u0441",\n    closedHidden: "\\u0437\\u0430\\u043A\\u0440\\u044B\\u0442\\u044B\\u0445 \\u0432\\u043D\\u0435 \\u0434\\u0438\\u0430\\u043F\\u0430\\u0437\\u043E\\u043D\\u0430",\n    noWorkers: "\\u0412\\u043E\\u0440\\u043A\\u0435\\u0440\\u043E\\u0432 \\u043F\\u043E\\u043A\\u0430 \\u043D\\u0435\\u0442",\n    replies: "\\u0412\\u0430\\u0440\\u0438\\u0430\\u043D\\u0442\\u044B \\u043E\\u0442\\u0432\\u0435\\u0442\\u0430",\n    demo: "\\u0414\\u0435\\u043C\\u043E-\\u0434\\u0430\\u043D\\u043D\\u044B\\u0435",\n    chatLabel: "\\u0427\\u0430\\u0442",\n    started: "\\u043D\\u0430\\u0447\\u0430\\u0442",\n    settled: "\\u0437\\u0430\\u0432\\u0435\\u0440\\u0448\\u0451\\u043D",\n    loading: "\\u0427\\u0438\\u0442\\u0430\\u044E \\u0434\\u043E\\u0441\\u043A\\u0443\\u2026",\n    pickBot: "\\u0411\\u043E\\u0442",\n    noKey: "\\u0412 \\u044D\\u0442\\u043E\\u0439 \\u0441\\u0441\\u044B\\u043B\\u043A\\u0435 \\u043D\\u0435\\u0442 \\u0434\\u0435\\u0439\\u0441\\u0442\\u0432\\u0443\\u044E\\u0449\\u0435\\u0433\\u043E \\u043A\\u043B\\u044E\\u0447\\u0430. \\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0434\\u043E\\u0441\\u043A\\u0443 \\u043A\\u043D\\u043E\\u043F\\u043A\\u043E\\u0439 Kanban \\u0432 Orca.",\n    serverGone: "\\u0421\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0434\\u043E\\u0441\\u043A\\u0438 \\u043D\\u0435 \\u043E\\u0442\\u0432\\u0435\\u0447\\u0430\\u0435\\u0442. \\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0443 Kanban \\u0432 Orca \\u0435\\u0449\\u0451 \\u0440\\u0430\\u0437: \\u043E\\u043D\\u0430 \\u0437\\u0430\\u043F\\u0443\\u0441\\u0442\\u0438\\u0442 \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440 \\u0437\\u0430\\u043D\\u043E\\u0432\\u043E.",\n    noBots: "\\u041D\\u0430 \\u044D\\u0442\\u043E\\u043C \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440\\u0435 \\u043D\\u0435\\u0442 \\u0431\\u043E\\u0442\\u043E\\u0432.",\n    opening: "\\u041E\\u0442\\u043A\\u0440\\u044B\\u0432\\u0430\\u044E Orca\\u2026 \\u0415\\u0441\\u043B\\u0438 \\u043D\\u0438\\u0447\\u0435\\u0433\\u043E \\u043D\\u0435 \\u043F\\u0440\\u043E\\u0438\\u0441\\u0445\\u043E\\u0434\\u0438\\u0442, \\u0440\\u0430\\u0437\\u0440\\u0435\\u0448\\u0438\\u0442\\u0435 \\u0431\\u0440\\u0430\\u0443\\u0437\\u0435\\u0440\\u0443 \\u043E\\u0442\\u043A\\u0440\\u044B\\u0442\\u044C Orca.",\n    demoNoOpen: "\\u0414\\u0435\\u043C\\u043E-\\u0434\\u0430\\u043D\\u043D\\u044B\\u0435: \\u043E\\u0442\\u043A\\u0440\\u044B\\u0432\\u0430\\u0442\\u044C \\u0432 Orca \\u043D\\u0435\\u0447\\u0435\\u0433\\u043E.",\n    webHint: "\\u041D\\u0430\\u0436\\u043C\\u0438\\u0442\\u0435 \\u043A\\u043D\\u043E\\u043F\\u043A\\u0443 Kanban \\u0432 Orca, \\u0447\\u0442\\u043E\\u0431\\u044B \\u043F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C. \\u0416\\u0443\\u0440\\u043D\\u0430\\u043B \\u043D\\u0430 \\u0441\\u0435\\u0440\\u0432\\u0435\\u0440\\u0435: ~/.orca/kanban-for-bot/server.log",\n    loadFailed: "\\u041D\\u0435 \\u0443\\u0434\\u0430\\u043B\\u043E\\u0441\\u044C \\u0437\\u0430\\u0433\\u0440\\u0443\\u0437\\u0438\\u0442\\u044C \\u0434\\u043E\\u0441\\u043A\\u0443",\n    logsHint: "\\u041F\\u043E\\u0434\\u0440\\u043E\\u0431\\u043D\\u043E\\u0441\\u0442\\u0438: orca plugin logs brekit.kanban-for-bot (\\u0443\\u0441\\u0442\\u0430\\u043D\\u043E\\u0432\\u043B\\u0435\\u043D \\u0438\\u0437 \\u043F\\u0430\\u043F\\u043A\\u0438: local.kanban-for-bot)"\n  };\n  var workerStates = {\n    en: {\n      working: "working",\n      completed: "completed",\n      failed: "failed",\n      stopped: "stopped",\n      unknown: "unknown",\n      missing: "missing"\n    },\n    ru: {\n      working: "\\u0432 \\u0440\\u0430\\u0431\\u043E\\u0442\\u0435",\n      completed: "\\u0437\\u0430\\u0432\\u0435\\u0440\\u0448\\u0451\\u043D",\n      failed: "\\u0443\\u043F\\u0430\\u043B",\n      stopped: "\\u043E\\u0441\\u0442\\u0430\\u043D\\u043E\\u0432\\u043B\\u0435\\u043D",\n      unknown: "\\u043D\\u0435\\u0438\\u0437\\u0432\\u0435\\u0441\\u0442\\u043D\\u043E",\n      missing: "\\u043D\\u0435 \\u043D\\u0430\\u0439\\u0434\\u0435\\u043D"\n    }\n  };\n  var workerStateWord = (w2, state) => workerStates[w2 === ru ? "ru" : "en"][state];\n  function words(locale) {\n    return locale?.toLowerCase().startsWith("ru") ? ru : en;\n  }\n  var statusWord = (w2, s) => w2[s];\n\n  // ui/dom.ts\n  function h(tag, attrs = null, ...children) {\n    const [name, ...classes] = tag.split(".");\n    const node = document.createElement(name || "div");\n    if (classes.length) node.className = classes.join(" ");\n    for (const [key2, value] of Object.entries(attrs ?? {})) {\n      if (value === null || value === void 0 || value === false) continue;\n      if (typeof value === "function") node.addEventListener(key2.replace(/^on/, "").toLowerCase(), value);\n      else if (key2 === "class") node.className = [node.className, String(value)].filter(Boolean).join(" ");\n      else node.setAttribute(key2, value === true ? "" : String(value));\n    }\n    append(node, children);\n    return node;\n  }\n  function append(node, children) {\n    for (const child of children) {\n      if (child === null || child === void 0 || child === false) continue;\n      if (Array.isArray(child)) append(node, child);\n      else node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));\n    }\n  }\n  var paths = {\n    home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",\n    chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",\n    bolt: "M13 2 3 14h9l-1 8 10-12h-9z",\n    refresh: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",\n    external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",\n    chevron: "m9 18 6-6-6-6",\n    down: "m6 9 6 6 6-6",\n    close: "M18 6 6 18M6 6l12 12",\n    block: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2",\n    clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",\n    moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z",\n    branch: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",\n    link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",\n    question: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",\n    user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",\n    layers: "m12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5",\n    star: "m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"\n  };\n  function icon(name, cls = "") {\n    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");\n    svg.setAttribute("viewBox", "0 0 24 24");\n    svg.setAttribute("class", "icon " + cls);\n    svg.setAttribute("aria-hidden", "true");\n    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");\n    path.setAttribute("d", paths[name] ?? paths.question);\n    svg.appendChild(path);\n    return svg;\n  }\n  function statusGlyph(kind, fraction = 0) {\n    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");\n    svg.setAttribute("viewBox", "0 0 16 16");\n    svg.setAttribute("class", "glyph glyph-" + kind);\n    svg.setAttribute("aria-hidden", "true");\n    const ns = "http://www.w3.org/2000/svg";\n    const ring = document.createElementNS(ns, "circle");\n    ring.setAttribute("cx", "8");\n    ring.setAttribute("cy", "8");\n    ring.setAttribute("r", "6");\n    ring.setAttribute("class", "ring");\n    svg.appendChild(ring);\n    if (fraction > 0 && fraction < 1) {\n      const pie = document.createElementNS(ns, "path");\n      const a = fraction * 2 * Math.PI;\n      const x = 8 + 3.5 * Math.sin(a);\n      const y = 8 - 3.5 * Math.cos(a);\n      pie.setAttribute("d", `M8 8V4.5A3.5 3.5 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`);\n      pie.setAttribute("class", "fill");\n      svg.appendChild(pie);\n    }\n    if (fraction >= 1) {\n      const dot = document.createElementNS(ns, "circle");\n      dot.setAttribute("cx", "8");\n      dot.setAttribute("cy", "8");\n      dot.setAttribute("r", "6");\n      dot.setAttribute("class", "fill");\n      svg.appendChild(dot);\n      const mark = document.createElementNS(ns, "path");\n      mark.setAttribute(\n        "d",\n        kind === "failed" || kind === "canceled" || kind === "stopped" ? "M5.5 5.5l5 5M10.5 5.5l-5 5" : "M5 8.2l2 2 4-4.2"\n      );\n      mark.setAttribute("class", "mark");\n      svg.appendChild(mark);\n    }\n    return svg;\n  }\n  function ago(at, now, locale) {\n    if (!at) return "";\n    const s = Math.round((now - at) / 1e3);\n    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });\n    const abs = Math.abs(s);\n    if (abs < 60) return rtf.format(-Math.sign(s) * 0, "second");\n    if (abs < 3600) return rtf.format(-Math.round(s / 60), "minute");\n    if (abs < 86400) return rtf.format(-Math.round(s / 3600), "hour");\n    return rtf.format(-Math.round(s / 86400), "day");\n  }\n  var when = (at, locale) => new Date(at).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });\n  var plain = (text) => text.replace(/\\[([^\\]]+)\\]\\([^)]+\\)/g, "$1").replace(/(\\*\\*|__)(.+?)\\1/g, "$2").replace(/`([^`]+)`/g, "$1").replace(/^#{1,6}\\s+/gm, "");\n\n  // ui/web-shim.ts\n  var POLL_MS = 3e4;\n  var params = new URLSearchParams(location.hash.slice(1));\n  var key = params.get("k") ?? "";\n  var demo = params.get("demo") === "1";\n  var botId = params.get("bot") ?? "";\n  var bots = [];\n  var w = () => words(navigator.language);\n  var notice = null;\n  function offline(text) {\n    notice?.remove();\n    const stale = text && document.querySelector(".board");\n    notice = stale ? document.body.appendChild(h("div.offline", { role: "alert" }, text)) : null;\n  }\n  async function api(path) {\n    if (!key) throw Error(w().noKey);\n    let response;\n    try {\n      response = await fetch(path, { headers: { authorization: "Bearer " + key }, cache: "no-store" });\n    } catch (error) {\n      offline(w().serverGone);\n      throw Error(w().serverGone, { cause: error });\n    }\n    const body = await response.json().catch(() => ({}));\n    if (!response.ok) {\n      const text = response.status === 401 ? w().noKey : body.error ?? `HTTP ${response.status}`;\n      offline(text);\n      throw Error(text);\n    }\n    offline(null);\n    return body;\n  }\n  function picker() {\n    const select = h(\n      "select.bot-picker",\n      {\n        "aria-label": w().pickBot,\n        onchange: (event) => {\n          params.set("bot", event.target.value);\n          location.hash = params.toString();\n          location.reload();\n        }\n      },\n      bots.map((b) => h("option", { value: b.id }, b.name))\n    );\n    select.value = botId;\n    return select;\n  }\n  var stored = (name) => "kanban-for-bot:" + name;\n  var storage = {\n    async get(name) {\n      try {\n        return JSON.parse(localStorage.getItem(stored(name)) ?? "null");\n      } catch {\n        return null;\n      }\n    },\n    async set(name, value) {\n      try {\n        localStorage.setItem(stored(name), JSON.stringify(value));\n      } catch {\n      }\n    }\n  };\n  async function request(name, input) {\n    if (name === "board.get") {\n      const query = new URLSearchParams({\n        bot: String(input.botId),\n        range: String(input.range),\n        ...input.fresh ? { fresh: "1" } : {},\n        ...demo ? { demo: "1" } : {}\n      });\n      return api("/api/board?" + query.toString());\n    }\n    if (name === "board.open") {\n      if (demo) return w().demoNoOpen;\n      const number = typeof input.number === "number" ? input.number : void 0;\n      location.assign(number === void 0 ? `orca://bot/${botId}` : itemLink(botId, number));\n      return w().opening;\n    }\n    return null;\n  }\n  var light = matchMedia("(prefers-color-scheme: light)");\n  var theme = () => document.documentElement.classList.toggle("light", light.matches);\n  light.addEventListener("change", theme);\n  theme();\n  Object.assign(globalThis, {\n    kfbPicker: picker,\n    orca: {\n      document: {\n        async get() {\n          bots = (await api("/api/bots")).bots;\n          const bot = bots.find((b) => b.id === botId) ?? bots[0];\n          if (!bot) throw Error(w().noBots);\n          botId = bot.id;\n          document.title = `${bot.name} \\xB7 Kanban`;\n          const text = serializeBoardFile({ bot: bot.name, botId: bot.id, ...demo ? { demo: true } : {} });\n          return { content: { kind: "text", text } };\n        },\n        onDidChange: () => () => void 0\n      },\n      storage,\n      plugin: {\n        request,\n        on(event, listener) {\n          const timer = setInterval(() => {\n            if (event === "board.changed" && !document.hidden) listener({ botId, rev: "poll" });\n          }, POLL_MS);\n          return () => clearInterval(timer);\n        }\n      }\n    }\n  });\n\n  // ui/card.ts\n  function workerKind(w2) {\n    if (w2.neverStarted) return "failed";\n    return w2.state === "completed" ? "done" : w2.state === "working" || w2.state === "unknown" ? "working" : w2.state;\n  }\n  var workerGlyph = (w2) => statusGlyph(workerKind(w2), w2.state === "working" ? 0.5 : isLiveWorker(w2.state) ? 0 : 1);\n  function chatChip(task, w2) {\n    if (!task.chat) return null;\n    const name = task.chat.kind === "home" ? "home" : task.chat.kind === "automation" ? "bolt" : "chat";\n    return h(\n      "span.chat-chip",\n      { title: w2.chatLabel + ": " + task.chat.title },\n      icon(name),\n      h("span", null, task.chat.title)\n    );\n  }\n  var blockerIcon = {\n    question: "question",\n    wait: "clock",\n    snooze: "moon",\n    worker: "block",\n    agent: "user",\n    chat: "user",\n    dependency: "layers",\n    gate: "question",\n    human: "user"\n  };\n  function blockerLabel(b, w2, locale) {\n    if (b.kind === "snooze") return `${w2.snoozed} ${when(Date.parse(b.text), locale)}`;\n    const prefix = {\n      question: w2.question,\n      wait: w2.waitsOn,\n      worker: w2.failed,\n      agent: w2.agent,\n      chat: w2.chat,\n      dependency: w2.dependency,\n      gate: w2.gate,\n      human: w2.human\n    }[b.kind];\n    return b.kind === "question" ? b.text : `${prefix}: ${b.text}`;\n  }\n  function blockerList(list, ctx, limit = 3) {\n    if (!list.length) return null;\n    const shown = list.slice(0, limit);\n    return h(\n      "div.blockers",\n      { role: "list", "aria-label": ctx.w.blocked },\n      shown.map(\n        (b) => h(\n          `div.blocker.blocker-${b.kind}`,\n          { role: "listitem", title: blockerLabel(b, ctx.w, ctx.locale) },\n          icon(blockerIcon[b.kind]),\n          h("span", null, blockerLabel(b, ctx.w, ctx.locale))\n        )\n      ),\n      list.length > limit ? h("div.blocker.more", null, `+${list.length - limit}`) : null\n    );\n  }\n  function questionBox(task, ctx, full = false) {\n    const q = task.question;\n    if (task.status !== "needs_you") return null;\n    const decisions = q?.decisions ?? [];\n    return h(\n      "div.question",\n      null,\n      h("div.question-text", { class: full ? "" : "clamp-4" }, q?.text ? plain(q.text) : ctx.w.question),\n      decisions.map(\n        (d) => h(\n          "div.decision",\n          null,\n          d.question && decisions.length > 1 ? h("div.decision-q", null, plain(d.question)) : null,\n          h(\n            "div.replies",\n            { "aria-label": ctx.w.replies },\n            d.replies.map(\n              (r) => h(\n                "button.reply",\n                {\n                  type: "button",\n                  class: r.recommended ? "recommended" : "",\n                  title: (r.detail ? r.detail + " \\xB7 " : "") + ctx.w.answer,\n                  onclick: (e) => {\n                    e.stopPropagation();\n                    ctx.act.answer(task);\n                  }\n                },\n                r.recommended ? icon("star") : null,\n                r.label\n              )\n            )\n          )\n        )\n      ),\n      h(\n        "button.answer",\n        {\n          type: "button",\n          onclick: (e) => {\n            e.stopPropagation();\n            ctx.act.answer(task);\n          }\n        },\n        ctx.w.answer,\n        icon("external")\n      )\n    );\n  }\n  function agentDots(node) {\n    return node.agents.map((a) => h(`span.agent-dot.agent-${a.state}`, { title: `${a.title ?? "agent"}: ${a.state}` }));\n  }\n  function workspaceTree(node, depth = 0) {\n    if (!node) return null;\n    return h(\n      "div.ws",\n      { style: `--depth:${depth}` },\n      h("div.ws-row", null, icon("branch"), h("span.ws-name", null, node.name), agentDots(node)),\n      node.children.map((c) => workspaceTree(c, depth + 1))\n    );\n  }\n  function subIssues(task, ctx) {\n    return h(\n      "div.subissues",\n      { role: "list" },\n      task.workers.length ? [...task.workers].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)).map(\n        (w2) => h(\n          "button.sub",\n          {\n            type: "button",\n            role: "listitem",\n            onclick: (e) => {\n              e.stopPropagation();\n              ctx.act.select(task.number, w2.ref);\n            }\n          },\n          workerGlyph(w2),\n          h("span.sub-title", null, w2.title),\n          w2.workspace?.children.length ? h("span.sub-kids", null, icon("branch"), w2.workspace.children.length) : null,\n          h("span.sub-age", null, ago(w2.settledAt ?? w2.startedAt, ctx.now, ctx.locale))\n        )\n      ) : h("div.sub-empty", null, ctx.w.noWorkers)\n    );\n  }\n  function progressChip(task, ctx) {\n    const p = progress(task);\n    if (!p.total) return null;\n    const open = ctx.state.expanded.includes(task.number);\n    return h(\n      "button.progress",\n      {\n        type: "button",\n        "aria-expanded": String(open),\n        title: `${ctx.w.workers}: ${p.done}/${p.total}`,\n        onclick: (e) => {\n          e.stopPropagation();\n          ctx.act.toggle(task.number);\n        }\n      },\n      statusGlyph(p.done === p.total ? "done" : "working", p.total ? p.done / p.total : 0),\n      h("span", null, `${p.done}/${p.total}`),\n      p.failed ? h("span.progress-bad", null, `\\xB7 ${p.failed}\\u2715`) : null,\n      p.live ? h("span.progress-live", null, `\\xB7 ${p.live}\\u25CF`) : null,\n      icon(open ? "down" : "chevron", "small")\n    );\n  }\n  function card(task, ctx) {\n    const list = blockers(task, ctx.snapshot.chatAgents, ctx.now);\n    const open = ctx.state.expanded.includes(task.number);\n    const selected = ctx.state.selected?.number === task.number;\n    const extra = list.filter((b) => b.kind !== "question");\n    return h(\n      "article.card",\n      {\n        class: [\n          `status-${task.status}`,\n          extra.length ? "is-blocked" : "",\n          snoozed(task, ctx.now) ? "is-snoozed" : "",\n          selected ? "is-selected" : ""\n        ].join(" "),\n        tabindex: 0,\n        "data-number": task.number,\n        onclick: () => ctx.act.select(task.number),\n        onkeydown: (e) => {\n          if (e.key === "Enter") ctx.act.select(task.number);\n        }\n      },\n      h(\n        "div.card-top",\n        null,\n        h("span.num", null, "#" + task.number),\n        chatChip(task, ctx.w),\n        h(\n          "span.age",\n          { title: when(task.lastActivityAt, ctx.locale) },\n          ago(isClosed(task.status) ? task.closedAt ?? task.lastActivityAt : task.lastActivityAt, ctx.now, ctx.locale)\n        )\n      ),\n      h("div.card-title", null, task.title),\n      extra.length ? h("div.blocked-tag", null, icon("block"), ctx.w.blocked) : null,\n      blockerList(extra, ctx),\n      questionBox(task, ctx),\n      h(\n        "div.card-foot",\n        null,\n        progressChip(task, ctx),\n        task.madeBy ? h("span.made-by", { title: ctx.w.madeBy }, icon("user"), task.madeBy.name ?? "") : null,\n        task.status === "canceled" ? h("span.closed-tag.canceled", null, ctx.w.canceled) : null\n      ),\n      open ? subIssues(task, ctx) : null\n    );\n  }\n\n  // ui/drawer.ts\n  var section = (title, ...body) => body.some(Boolean) ? h("section.d-section", null, h("h3", null, title), ...body) : null;\n  var para = (text) => text ? h("p.d-text", null, text) : null;\n  function head(ctx, crumbs) {\n    return h(\n      "div.d-head",\n      null,\n      h(\n        "nav.crumbs",\n        { "aria-label": "breadcrumb" },\n        crumbs.flatMap((c, i) => i ? [h("span.sep", null, "\\u203A"), c] : [c])\n      ),\n      h("button.icon-btn", { type: "button", title: "Close", onclick: () => ctx.act.close() }, icon("close"))\n    );\n  }\n  function taskView(task, ctx) {\n    const p = progress(task);\n    const list = blockers(task, ctx.snapshot.chatAgents, ctx.now);\n    return [\n      head(ctx, [ctx.snapshot.bot.name, task.chat?.title ?? "", "#" + task.number]),\n      h(\n        "div.d-title-row",\n        null,\n        h(`span.pill.status-${task.status}`, null, statusWord(ctx.w, task.status)),\n        chatChip(task, ctx.w)\n      ),\n      h("h2.d-title", null, task.title),\n      h(\n        "div.d-actions",\n        null,\n        h(\n          "button.answer",\n          { type: "button", onclick: () => ctx.act.answer(task) },\n          task.status === "needs_you" ? ctx.w.answer : ctx.w.open,\n          icon("external")\n        )\n      ),\n      list.length ? section(ctx.w.blocked, blockerList(list, ctx, 20)) : null,\n      task.status === "needs_you" ? section(ctx.w.question, questionBox(task, ctx, true)) : null,\n      para(task.description),\n      task.doneMeans ? section(ctx.w.doneMeans, para(task.doneMeans)) : null,\n      task.closeNote ? section(statusWord(ctx.w, task.status), para(task.closeNote)) : null,\n      section(\n        `${ctx.w.workers} \\xB7 ${p.done}/${p.total}`,\n        p.total ? h(\n          "div.bar",\n          { role: "progressbar", "aria-valuenow": p.done, "aria-valuemax": p.total },\n          h("span", { style: `width:${100 * p.done / p.total}%` })\n        ) : null,\n        subIssues(task, ctx)\n      ),\n      task.links.length ? section(\n        ctx.w.links,\n        h(\n          "ul.links",\n          null,\n          task.links.map(\n            (l) => h(\n              "li",\n              null,\n              icon(l.kind === "automation" ? "bolt" : "link"),\n              h("span", null, l.label ?? l.ref.replace(/^url:/, "")),\n              l.kind === "automation" ? h("span.muted", null, l.active ? " \\xB7 on" : " \\xB7 off") : null\n            )\n          )\n        )\n      ) : null,\n      task.madeBy ? section(ctx.w.madeBy, para(task.madeBy.name ?? task.madeBy.botId)) : null,\n      h(\n        "div.d-meta",\n        null,\n        `#${task.number} \\xB7 ${when(task.createdAt, ctx.locale)} \\u2192 ${when(task.closedAt ?? task.lastActivityAt, ctx.locale)}`\n      )\n    ];\n  }\n  function workerView(task, w2, ctx) {\n    const o = w2.orchestration;\n    const parentLink = h(\n      "button.parent-link",\n      { type: "button", onclick: () => ctx.act.select(task.number) },\n      statusGlyph(\n        task.status === "done" ? "done" : task.status === "canceled" ? "canceled" : "working",\n        task.status === "done" || task.status === "canceled" ? 1 : 0.5\n      ),\n      h("span", null, `#${task.number} ${task.title}`)\n    );\n    return [\n      head(ctx, [ctx.snapshot.bot.name, "#" + task.number, ctx.w.workers]),\n      h("div.d-parent", null, h("span.muted", null, ctx.w.parent + ": "), parentLink),\n      h(\n        "div.d-title-row",\n        null,\n        workerGlyph(w2),\n        h(`span.pill.worker-${workerKind(w2)}`, null, workerStateWord(ctx.w, w2.state)),\n        w2.agent ? h("span.muted", null, w2.agent) : null\n      ),\n      h("h2.d-title", null, w2.title),\n      blockerList(\n        blockers({ ...task, workers: [w2] }, [], ctx.now).filter((b) => b.worker === w2.ref),\n        ctx,\n        20\n      ),\n      w2.reason ? section("Reason", para(w2.reason)) : null,\n      w2.progress ? section(ctx.w.progress, para(w2.progress)) : null,\n      w2.report ? section(ctx.w.report, h("p.d-strong", null, w2.report.subject), para(w2.report.body)) : null,\n      w2.workspace ? section(ctx.w.workspaces, workspaceTree(w2.workspace)) : null,\n      o ? section(\n        "Orchestration",\n        o.parent ? para(`${ctx.w.parent}: ${o.parent.title}`) : null,\n        o.deps.length ? h(\n          "ul.links",\n          null,\n          o.deps.map(\n            (d) => h(\n              "li",\n              null,\n              statusGlyph(d.status === "completed" ? "done" : "working", d.status === "completed" ? 1 : 0),\n              h("span", null, d.title),\n              h("span.muted", null, " \\xB7 " + d.status)\n            )\n          )\n        ) : null,\n        o.gates.length ? h(\n          "ul.links",\n          null,\n          o.gates.map((g) => h("li", null, icon("question"), g.question))\n        ) : null,\n        o.activity ? para(o.activity) : null\n      ) : null,\n      w2.pr ? section("PR", h("p.d-text", null, `#${w2.pr.number} \\xB7 ${w2.pr.state}`)) : null,\n      h(\n        "div.d-meta",\n        null,\n        [\n          w2.startedAt ? `${ctx.w.started} ${ago(w2.startedAt, ctx.now, ctx.locale)}` : "",\n          w2.settledAt ? `${ctx.w.settled} ${ago(w2.settledAt, ctx.now, ctx.locale)}` : ""\n        ].filter(Boolean).join(" \\xB7 ") + ` \\xB7 ${w2.ref}`\n      )\n    ];\n  }\n  function drawer(ctx) {\n    const sel = ctx.state.selected;\n    const task = sel && ctx.snapshot.tasks.find((t) => t.number === sel.number);\n    if (!task) return null;\n    const worker = sel.worker ? task.workers.find((w2) => w2.ref === sel.worker) : void 0;\n    return h(\n      "aside.drawer",\n      { role: "dialog", "aria-label": task.title },\n      ...worker ? workerView(task, worker, ctx) : taskView(task, ctx)\n    );\n  }\n\n  // ui/board-view.ts\n  function chipView(c, ctx) {\n    const name = c.kind === "home" ? "home" : c.kind === "automations" ? "bolt" : c.kind === "chat" ? "chat" : "layers";\n    const title = c.kind === "all" ? ctx.w.all : c.kind === "automations" ? ctx.w.automations : c.title;\n    return h(\n      "button.chip",\n      {\n        type: "button",\n        "aria-pressed": String(ctx.state.filter === c.id),\n        title,\n        onclick: () => ctx.act.setFilter(c.id)\n      },\n      icon(name),\n      h("span.chip-title", null, title),\n      h("span.chip-count", null, c.open),\n      c.needsYou ? h("span.chip-needs", { title: ctx.w.needs_you }, c.needsYou) : null\n    );\n  }\n  function rangeSwitch(ctx) {\n    const ranges = [\n      ["today", ctx.w.today],\n      ["week", ctx.w.week],\n      ["all", ctx.w.allTime]\n    ];\n    return h(\n      "div.segmented",\n      { role: "group", "aria-label": ctx.w.closed },\n      h("span.seg-label", null, ctx.w.closed),\n      ranges.map(\n        ([r, label]) => h(\n          "button.seg",\n          { type: "button", "aria-pressed": String(ctx.state.range === r), onclick: () => ctx.act.setRange(r) },\n          label\n        )\n      )\n    );\n  }\n  function header(ctx) {\n    const s = ctx.snapshot;\n    const waiting = needsYou(s);\n    return h(\n      "header.top",\n      null,\n      h(\n        "div.top-row",\n        null,\n        h(\n          "div.bot",\n          null,\n          h("span.avatar", null, s.bot.name.slice(0, 1).toUpperCase()),\n          ctx.picker ? ctx.picker() : h("span.bot-name", null, s.bot.name),\n          h("span.host", { title: s.bot.homePath ?? "" }, s.bot.hostLabel)\n        ),\n        s.demo ? h("span.demo-tag", null, ctx.w.demo) : null,\n        waiting.length ? h(\n          "button.needs-banner",\n          {\n            type: "button",\n            onclick: () => waiting.length === 1 ? ctx.act.answer(waiting[0]) : ctx.act.setFilter("all")\n          },\n          icon("question"),\n          `${statusWord(ctx.w, "needs_you")} \\xB7 ${waiting.length}`\n        ) : null,\n        h("div.spacer"),\n        rangeSwitch(ctx),\n        h(\n          "button.icon-btn.refresh",\n          {\n            type: "button",\n            title: `${ctx.w.refresh} \\xB7 ${ago(s.fetchedAt, ctx.now, ctx.locale)}`,\n            onclick: () => ctx.act.refresh()\n          },\n          icon("refresh"),\n          h("span.fetched", null, ago(s.fetchedAt, ctx.now, ctx.locale))\n        )\n      ),\n      h(\n        "nav.chips",\n        { "aria-label": ctx.w.chatLabel },\n        chips(s).map((c) => chipView(c, ctx))\n      ),\n      s.warnings.length ? h("div.warning", { title: s.warnings.join("\\n") }, icon("block"), s.warnings[0]) : null\n    );\n  }\n  function boardView(ctx) {\n    const cols = columns(ctx.snapshot, ctx.state.filter, ctx.state.range, ctx.now);\n    return h(\n      "div.app",\n      { class: ctx.state.selected ? "with-drawer" : "" },\n      header(ctx),\n      h(\n        "main.board",\n        null,\n        cols.map(\n          (col) => h(\n            `section.column.col-${col.status}`,\n            { "aria-label": statusWord(ctx.w, col.status), "data-status": col.status },\n            h(\n              "div.col-head",\n              null,\n              h("span.dot"),\n              h("span.col-title", null, statusWord(ctx.w, col.status)),\n              h("span.col-count", null, col.tasks.length)\n            ),\n            h(\n              "div.col-body",\n              null,\n              col.tasks.length ? col.tasks.map((t) => card(t, ctx)) : h("div.empty", null, ctx.w.empty),\n              col.status === "closed" && col.hidden ? h(\n                "button.more-closed",\n                { type: "button", onclick: () => ctx.act.setRange("all") },\n                `+${col.hidden} ${ctx.w.closedHidden}`\n              ) : null,\n              col.status === "closed" && ctx.snapshot.closedTruncated ? h("div.empty", null, "\\u2026") : null\n            )\n          )\n        )\n      ),\n      drawer(ctx)\n    );\n  }\n\n  // ui/main.ts\n  var web = globalThis;\n  var root = document.getElementById("app") ?? document.body.appendChild(h("div", { id: "app" }));\n  var currentLocale = () => typeof orca !== "undefined" && orca.locale || navigator.language || "en";\n  function message(text) {\n    root.replaceChildren(h("div.message", { role: "status" }, h("p", null, text)));\n  }\n  function failure(text, retry) {\n    const w2 = words(currentLocale());\n    root.replaceChildren(\n      h(\n        "div.message.failure",\n        { role: "alert" },\n        h("strong", null, w2.loadFailed),\n        h("p", null, text),\n        h("p.hint", null, web.kfbPicker ? w2.webHint : w2.logsHint),\n        retry ? h("button.answer", { type: "button", onclick: retry }, w2.refresh) : null\n      )\n    );\n  }\n  async function readFile() {\n    const api2 = orca.document;\n    if (!api2) throw Error("This view needs a board file.");\n    const doc = await api2.get();\n    if (doc.content.kind !== "text") throw Error("The board file must be text.");\n    const parsed = parseBoardFile(doc.content.text);\n    if ("error" in parsed) throw Error(parsed.error);\n    return parsed;\n  }\n  var targetOf = (file) => ({ botId: file.botId, bot: file.bot, ...file.demo ? { demo: true } : {} });\n  async function fetchBoard(file, range, fresh) {\n    const target = targetOf(file);\n    const reply = await orca.plugin.request("board.get", { ...target, range, fresh }, { timeoutMs: 12e4 });\n    if ("snapshot" in reply) return reply;\n    const parts = [];\n    for (let index = 0; index < reply.chunks; index++)\n      parts.push((await orca.plugin.request("board.chunk", { rev: reply.rev, index })).data);\n    return { rev: reply.rev, snapshot: JSON.parse(parts.join("")) };\n  }\n  function viewOf(v, withSelection = false) {\n    const r = v && typeof v === "object" ? v : {};\n    const sel = r.selected;\n    return {\n      filter: typeof r.filter === "string" ? r.filter : "all",\n      range: r.range === "week" || r.range === "all" ? r.range : "today",\n      expanded: Array.isArray(r.expanded) ? r.expanded.filter((n) => typeof n === "number").slice(-50) : [],\n      selected: withSelection && sel && typeof sel === "object" && typeof sel.number === "number" ? { number: sel.number, ...typeof sel.worker === "string" ? { worker: sel.worker } : {} } : null\n    };\n  }\n  async function loadState(key2) {\n    try {\n      return viewOf(await orca.storage.get(key2));\n    } catch {\n      return viewOf(null);\n    }\n  }\n  async function start() {\n    if (typeof orca === "undefined") return message("Open this file in Orca.");\n    let file;\n    try {\n      file = await readFile();\n    } catch (error) {\n      const retry = web.kfbPicker ? () => location.reload() : void 0;\n      return failure(String(error instanceof Error ? error.message : error), retry);\n    }\n    const stateKey = "view:" + file.botId;\n    const state = file.demo && file.view ? viewOf(file.view, true) : await loadState(stateKey);\n    let snapshot = null;\n    let rev = "";\n    let loading = null;\n    const save = () => {\n      const { filter, range, expanded } = state;\n      void Promise.resolve(orca.storage.set(stateKey, { filter, range, expanded })).catch(() => void 0);\n    };\n    const tell = (text) => {\n      const toast = h("div.toast", { role: "status" }, text);\n      document.body.appendChild(toast);\n      setTimeout(() => toast.remove(), 3500);\n    };\n    const act = {\n      select: (number, worker) => {\n        state.selected = { number, ...worker ? { worker } : {} };\n        render();\n      },\n      close: () => {\n        state.selected = null;\n        render();\n      },\n      toggle: (number) => {\n        state.expanded = state.expanded.includes(number) ? state.expanded.filter((n) => n !== number) : [...state.expanded, number];\n        save();\n        render();\n      },\n      answer: (task) => {\n        void orca.plugin.request("board.open", { ...targetOf(file), kind: "item", number: task.number }).then(tell, (e) => tell(String(e instanceof Error ? e.message : e)));\n      },\n      openHome: () => {\n        void orca.plugin.request("board.open", { ...targetOf(file), kind: "home" }).then(tell, (e) => tell(String(e)));\n      },\n      setFilter: (filter) => {\n        state.filter = filter;\n        save();\n        render();\n      },\n      setRange: (range) => {\n        state.range = range;\n        save();\n        void load(false);\n      },\n      refresh: () => {\n        void orca.plugin.request("board.refresh", targetOf(file)).then(() => load(true)).catch((e) => tell(String(e)));\n      }\n    };\n    function render() {\n      if (!snapshot) return;\n      const scroll = Array.from(root.querySelectorAll(".col-body"), (el) => el.scrollTop);\n      const boardScroll = root.querySelector(".board")?.scrollLeft ?? 0;\n      const drawerScroll = root.querySelector(".drawer")?.scrollTop ?? 0;\n      const locale = currentLocale();\n      root.replaceChildren(\n        boardView({ snapshot, w: words(locale), locale, now: Date.now(), state, act, picker: web.kfbPicker })\n      );\n      root.querySelectorAll(".col-body").forEach((el, i) => el.scrollTop = scroll[i] ?? 0);\n      const board = root.querySelector(".board");\n      if (board) board.scrollLeft = boardScroll;\n      const drawerEl = root.querySelector(".drawer");\n      if (drawerEl) drawerEl.scrollTop = drawerScroll;\n    }\n    function load(fresh) {\n      loading ??= fetchBoard(file, state.range, fresh).then((reply) => {\n        rev = reply.rev;\n        snapshot = reply.snapshot;\n        render();\n      }).catch((error) => {\n        const text = error instanceof Error ? error.message : String(error);\n        if (snapshot) tell(text);\n        else failure(text, () => void load(true));\n      }).finally(() => loading = null);\n      return loading;\n    }\n    message(words(currentLocale()).loading);\n    orca.plugin.on("board.changed", (push) => {\n      if (push.botId === file.botId && push.rev !== rev && !document.hidden) void load(false);\n    });\n    orca.document?.onDidChange(() => {\n      void readFile().then(\n        (next) => {\n          if (next.botId === file.botId) return;\n          file = next;\n          snapshot = null;\n          rev = "";\n          void load(true);\n        },\n        () => void 0\n      );\n    });\n    document.addEventListener("visibilitychange", () => {\n      void orca.plugin.request("board.visibility", { ...targetOf(file), visible: !document.hidden }).catch(() => void 0);\n      if (!document.hidden) void load(false);\n    });\n    document.addEventListener("keydown", (e) => {\n      if (e.key === "Escape" && state.selected) act.close();\n    });\n    setInterval(render, 3e4);\n    await load(false);\n  }\n  void start().catch((error) => failure(String(error)));\n})();\n</script>\n</body>\n</html>\n');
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
