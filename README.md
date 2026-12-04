# Kanban for Bot

A kanban board of **one Orca bot's Items**, opened as a tab beside that bot's chats in its home workspace. It shows what needs you, what each task is waiting on, and the workers the bot started for it.

[Русская версия](README.ru.md)

![The demo board, with made-up tasks](assets/screenshots/board.png)

> **This is a fork.** Kanban for Bot is a fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) by Guilherme Latrova (MIT). It is maintained by [Brekit](https://github.com/Brekit). Guilherme Latrova is not involved in this fork and does not endorse it. Report problems here, not to the original project.

## Contents

- [Who it is for](#who-it-is-for)
- [How it differs from Bot Kanban Board](#how-it-differs-from-bot-kanban-board)
- [Install](#install)
- [Open the board](#open-the-board)
- [What you see](#what-you-see)
- [Settings](#settings)
- [Demo mode](#demo-mode)
- [How it works](#how-it-works)
- [From a paired computer](#from-a-paired-computer)
- [Troubleshooting](#troubleshooting)
- [Pros and cons](#pros-and-cons)
- [What was tested, and how](#what-was-tested-and-how)
- [Develop](#develop)
- [License](#license)

## Who it is for

You run one or more [Orca](https://orca.dev) bots, and each bot keeps a list of Items: tasks with a status, sometimes a question for you, and workers it dispatched. Orca shows these Items as a list. This plugin shows one bot's Items as a board, next to that bot's chats, so you can see at a glance:

- which questions are waiting for you;
- which tasks are stuck, and on what;
- how far each task's workers have got.

The board only reads. You still answer questions and change tasks in Orca itself.

## How it differs from Bot Kanban Board

| | Bot Kanban Board (original) | Kanban for Bot (this fork) |
| --- | --- | --- |
| Scope | Items of all your bots, beside the GitHub pull requests they work on | One bot's Items |
| Where it opens | `Board.botkanban` in a hidden utility project | `Tasks.botboard`, a tab in the bot's home workspace beside its chats |
| Columns | Waiting (with Planned), Needs you, In progress, Closed today, Pull requests, Merged | Orca's Item statuses: Needs you, In progress, Waiting, Planned, Closed (today, 7 days or all) |
| GitHub | Needs the GitHub CLI; reads pull requests and merges them | Not used. No GitHub access, no merging |
| Writes | Merges pull requests and can send a message to a bot after a merge | Never changes bots or Items and sends nothing. Writes one file, `Tasks.botboard` |

The `orca` CLI runner and the bot discovery across paired computers come from the original plugin. The board, the editor, workers shown as sub-issues and the Blocked marker are new in this fork.

Both plugins can be installed at the same time. They have different ids and file types. Each adds its own **Needs you** item to the status bar, so with both enabled you see two.

## Install

The plugin runs code with your user's access (an Orca `trusted-worker`), so Orca asks you to approve it when you install it. It needs Orca **1.4.274 or newer**. It was tested on Orca 1.4.288.

### From the plugin store

In Orca, open **Settings → Plugins**, find **Kanban for Bot** and press **Install**. Orca shows the access it asks for; approve it.

From a terminal:

```sh
orca plugin install brekit.kanban-for-bot --json
# Orca answers approval_required with a fingerprint and lists the access. If you agree:
orca plugin install brekit.kanban-for-bot --approve <fingerprint> --json
```

### From GitHub or from a folder

```sh
orca plugin install Brekit/kanban-for-bot --json            # the newest version tag
orca plugin install /path/to/a/clean/clone --json            # a folder: installs as local.kanban-for-bot
```

Approve with `--approve <fingerprint>` as above. Install from a clean clone: a folder where `pnpm install` was run is refused, because `node_modules` holds symlinks.

Install the plugin on **every computer where you use Orca's window**. Plugins are not shared between paired computers (see [From a paired computer](#from-a-paired-computer)).

If you run a development copy of this plugin from a folder, remove it from Settings → Plugins → Development folders before you install the store version, or disable one of them. Both open `.botboard` files and add a **Needs you** status bar item.

### Access it asks for

| Access | Why |
| --- | --- |
| Runs a Node.js worker (`trusted-worker`) | To run the `orca` CLI, which reads your bots |
| `workspace:read` | To find the workspace you are in and the bot it belongs to |
| `workspace:write` | To switch to the bot's home workspace and open the board file there |
| `agent:read` | To refresh the board soon after an agent changes status |
| `notifications:show` | To tell you when the board cannot open |
| `storage:own`, `settings:own` | To remember each board's filter, closed range and expanded cards, and to read its settings |

## Open the board

- In a bot's home workspace, or in a workspace one of its workers runs in, open the command palette and choose **Open Kanban for Bot**. Outside any bot's workspace it opens the **Default bot** from the settings, or else the first bot it finds.
- Click **Needs you N** in the status bar. With one question waiting, it opens that question in Orca. With several, it opens the board of the bot with the most.
- Open any `*.botboard` file.

The first time, **Open Kanban for Bot** creates `Tasks.botboard` in the bot's home folder and opens it as a tab there. Later it opens the same file.

## What you see

### Columns

The columns are Orca's own Item statuses, with Orca's own names: **Needs you**, **In progress**, **Waiting**, **Planned** and **Closed** (Done and Canceled together).

- Needs you lists the oldest question first. The other columns list the newest activity first.
- Closed shows the Items closed **today**, in the last **7 days**, or **all** of them. Pick the range at the top right. Items outside the range are counted at the bottom of the column.
- A snoozed Item is dimmed and sorted last in its column.

### Chat chips

Above the columns: **All**, **Home**, one chip per chat, and one **Automations** chip for every automation's chat. Each chip counts open Items and the ones that need you. A chip filters the board to Items from that chat.

### Sub-issues

Every worker the bot dispatched for an Item is a sub-issue of it, one per follow-up chain, the way Orca's own Item view counts them.

- The card shows progress, for example `3/5 · 1✕ · 1●`: finished of all, failed or stopped, still running.
- Click it to expand the list on the card. Click a worker to open it in the side drawer.
- The drawer shows a **Parent** link back to the task, the worker's progress note or report, the reason it failed, its workspace and the workspaces it started, and, for a running worker, its orchestration parent, dependencies and pending decision gates.

![A worker as a sub-issue](assets/screenshots/sub-issue.png)

### Blocked marker

An open Item is marked **Blocked**, with each reason on the card:

- its question (Needs you), its `wait` text, or its snooze;
- a failed, stopped or never-started worker the bot has not followed up yet (no newer worker with the same title, and none started after it ended);
- an agent that is blocked or waiting for a person in a running worker's workspace tree;
- the Item's chat waiting for permission;
- a pending decision gate, or an unfinished dependency of a running worker.

![Blocked cards and their sub-issues](assets/screenshots/blocked.png)

### Needs you, and answering

A Needs you card shows the bot's question, each decision and its quick replies. The bot's recommended reply has a star.

**The board does not send your answer.** Clicking a quick reply, or **Answer in Orca**, opens Orca's own Item view (`orca://bot/<id>?botItem=<n>`). There you see the same question with its quick replies, the reply box and a link to the Item's chat, and you answer there. The link finds the bot on whichever paired computer runs it.

![A question with its quick replies](assets/screenshots/needs-you.png)

### Other details

- A task made by another bot shows that bot's name.
- The header shows the bot, the computer it runs on, how long ago the board was read, and a refresh button.
- The interface follows Orca's language: English or Russian. Status bar and error texts from the worker are in English only.
- The board follows Orca's light or dark theme and works in a narrow split.

![The board in a narrow tab](docs/images/narrow.png)

## Settings

Settings → Plugins → Kanban for Bot:

| Setting | Default | What it does |
| --- | --- | --- |
| Demo data | off | Shows a made-up board instead of reading your bots |
| Default bot | empty | The bot whose board opens when the workspace in focus belongs to no bot |
| Orca executable path | empty | Full path to the `orca` CLI, if the plugin cannot find it |
| Visible board refresh (seconds) | 30 (15–3600) | How often an open, visible board is read again |
| Needs you check (seconds) | 60 (30–3600) | How often the status bar counts questions across all your bots |

## Demo mode

Demo mode shows a bot named Fast Developer building a made-up notes app. The tasks, chats and workers are all made up. It has every status, questions with quick replies, a wait, a snooze, failed and blocked workers, dependencies, a decision gate and a task made by another bot. It reads nothing from your bots. The screenshots on this page are of demo mode.

Two ways to turn it on:

- Turn on **Demo data** in the settings. Every board then shows the demo, under the name of the bot whose board you opened.
- Open [`examples/Demo.botboard`](examples/Demo.botboard) from this repository in Orca. A board file with `"demo": true` always shows the demo, whatever the setting.

## How it works

- **The board file.** `Tasks.botboard` is a small JSON file in the bot's home folder (`~/.orca/bots/<bot>/`). It holds the bot's name and id and nothing else. Orca opens it in this plugin's editor. It is the only file the plugin writes, it is written only when you open the board, and it is safe to delete.
- **Reading.** The worker runs the `orca` CLI with `--json`. These are all the commands it runs:
  - `orca environment list` and `orca bot list` find your bots on this computer and on paired servers;
  - `orca bot item list` reads open and closed Items, 100 per page;
  - `orca bot chats` and `orca bot work list` read the chats and the workers' workspaces;
  - `orca worktree ps` reads the workspace tree and its agents;
  - `orca orchestration worker-show`, `task-list` and `gate-list` read a running worker's orchestration task, dependencies and gates.

  It never runs `orca bot item set|comment|done|cancel` and never sends messages. It refuses to run inside a bot's own session, so it never acts as a bot.
- **Opening.** To open the board it uses Orca's `workspace.open` and `editor.open`. To answer, it hands an `orca://` link to the operating system (`open`, `xdg-open` or `explorer`), which gives it to Orca.
- **Refreshing.** Only boards on screen are read. A visible board is read again every 30 seconds by default, and 3 seconds after any agent changes status. A board that was read before opens at once from that read, and is read again behind it if the read is older than 10 seconds. The status bar reads the Needs you Items of every bot every 60 seconds. Nothing is pushed: changes show up after the next read.
- **The editor** is a single HTML file with its script and styles inline: no network, no browser storage, no external files. It runs in Orca's isolated frame, and unchanged in the stricter sandboxed frame Orca falls back to.

## From a paired computer

If your bots live on another computer (for example a desktop running Orca all day) and you use Orca on a laptop paired with it:

- Install the plugin **on the laptop**. The laptop draws its own plugins, and their workers run on the laptop.
- The worker reaches the server's bots with `orca … --environment <server>`. It finds the server in `orca environment list`, or through the laptop's own `orca bot list`, which mirrors the server's bots.
- **Open the board once on the server first.** Only the computer that runs the bot can create `Tasks.botboard` in the bot's home. From the laptop the plugin opens that file but cannot create it.
- Answer links open in the laptop's Orca, which finds the bot on the server. This was not tried live yet.

## Troubleshooting

When the board cannot open or read, the plugin says so in three places:

- the **Needs you** status bar item turns red ("Kanban for Bot: could not open"), with the reason in its tooltip. Click it to try again;
- the board tab shows the error and a **Refresh** button instead of empty columns;
- an operating system notification. macOS may hide it while Orca is in front.

Every step is logged:

```sh
orca plugin logs brekit.kanban-for-bot --json   # installed from a folder: local.kanban-for-bot
```

The log names where the `orca` CLI was found and the worker's `PATH`, the computers and bots found, every CLI call that failed, the workspace in focus and the bot it belongs to, and how `workspace.open` and `editor.open` ended.

Common causes:

| Message | What to do |
| --- | --- |
| Cannot find the orca command line tool | Set **Orca executable path**, for example `/Applications/Orca.app/Contents/Resources/bin/orca` |
| Bot … was not found on this computer or a paired Orca server | Check that the server is paired and connected in Orca |
| Orca could not open Tasks.botboard in …'s home on … | Open the board once in Orca on the computer that runs the bot |
| The board runs inside a bot session | Open the board from the Orca app, not from a bot's terminal |

## Pros and cons

### Pros

- **One bot's work on one screen**: Orca's five statuses as columns, with the bot's chats as filters.
- **Questions on the card.** The question, each decision and its quick replies, with the recommended one starred, without opening the Item.
- **One click to answer.** Any reply opens Orca's own Item view, on whichever paired computer runs the bot.
- **Says why a task is stuck.** The Blocked marker names each reason: a question, a wait, a snooze, a failed worker nobody followed up, an agent or chat waiting for a person, a decision gate, an unfinished dependency.
- **Workers as sub-issues**, with progress on the card, a Parent link back to the task, reports, failure reasons, workspace trees and orchestration details.
- **Safe to run.** It never changes bots or Items and never sends messages. It writes one small file, only when you open the board.
- **Reads only what is on screen.** Hidden boards are not read.
- **Never fails silently.** A red status bar item, an error in the tab, a notification and a step-by-step log.
- **Works from a paired laptop** whose bots live on another computer: the board opened from a paired MacBook in a live test.
- **No network of its own, no tracking.** Everything goes through your local `orca` CLI.
- **English and Russian**, light and dark themes, narrow splits.
- **Demo mode** to try it without touching your bots.

### Cons

- **It only reads.** It cannot change an Item's status, answer, comment, close or cancel. Quick replies on the card do not send anything: they open Orca's Item view, and you answer there.
- **Not on the phone.** Orca's mobile app does not show plugins. Orca's browser client (`orca serve`, 1.4.288) does not load plugins either; there a `.botboard` file opens as plain text. On the phone, use Orca's own Items screen.
- **One install per computer.** Each computer where you use Orca's window needs its own install and its own approval.
- **Needs the `orca` CLI** on the computer that runs the plugin. If it is not on the usual paths, you set its path by hand.
- **Not live.** It polls: a visible board every 30 seconds (15 at the least), the status bar every 60 seconds (30 at the least), and 3 seconds after an agent changes status. Each read runs several `orca` commands, and the status bar check reads every bot on every paired computer.
- **Writes a file into the bot's home**: `Tasks.botboard`. It shows up in the bot's file tree.
- **Full user access.** It is a `trusted-worker`: its worker is a Node.js process with your user's access to the computer, and Orca asks you to approve it. An update that asks for more access asks again.
- **Paired computers need a first open on the server.** From a laptop the plugin cannot create the board file on the server.
- **Little tested on paired computers.** Opening the board from a paired MacBook worked in one live run. The Needs you click and the answer links were not tried from a paired laptop: tests only check that the right `orca://` link is handed to the system. The other paired paths (server found only through the roster mirror, errors) are covered by tests only.
- **macOS only, as far as tested.** It was tested on macOS with Orca 1.4.288. The code has Linux and Windows paths (CLI locations, `xdg-open`, `explorer`), but they were never run.
- **English and Russian only.** Status bar texts, error messages and a few drawer headings are English in every language.
- **Limits on big histories.** It reads at most 1,000 open Items (more are left out without a warning) and, for the **All** range, 2,000 closed Items (the Closed column then ends with "…"). Orchestration details are read for at most 16 running workers and 6 orchestration runs per board.
- **Two status bar items** if the original Bot Kanban Board is also installed: each adds its own **Needs you**.
- **Early version (0.x).** Formats and settings may still change.

## What was tested, and how

**Run live**, on macOS with Orca 1.4.288:

- On the computer that runs the bot: the board with real Items (86 Items, 3 chats); `workspace.open` and `editor.open` opening it in the bot's home; the answer link opening Orca's Item view; the red status bar item on an error.
- On a MacBook paired with that computer: opening the board, in one run.
- The demo board in the real editor: every screenshot on this page except the light theme was taken from Orca itself with `orca plugin shot`.

**Tested only by tests and a test harness:**

- 26 automated tests (Vitest): parsing every CLI answer, columns, ranges, chips, blockers, progress; the editor in happy-dom (answer, expand, Parent link, range); the worker against a fake CLI that fails on any command that is not a read; chunking big boards under Orca's 1 MiB reply limit; four paired-laptop scenarios (server found through `environment list`, through the roster mirror, CLI missing, window refusing to open the file).
- The editor in Orca's own frame shell with its Content Security Policy, in headless Chromium: no console errors; network, browser storage and workers blocked as Orca requires. The light theme screenshot was taken this way, with the token values of Orca's default light theme.
- Not tested at all: Linux, Windows, the Needs you click from a paired laptop, very large histories on a live bot.

## Develop

```sh
npx pnpm@10.28.0 install
orca plugin types .   # typings in .orca/types (git-ignored), needed by tsc and vitest
pnpm build            # ui/ → editor/board.html (one self-contained file, not minified)
pnpm check            # build, tsc, eslint, vitest
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
```

`editor/board.html` is built from `ui/` and committed, because Orca loads it as is. Rebuild it after any change in `ui/` or `src/core/`.

| Path | Contents |
| --- | --- |
| `src/core` | The model, CLI parsing and board logic, shared by the worker and the editor |
| `src/worker` | CLI reads, bot discovery, commands, status bar |
| `ui` | The editor |
| `test` | Tests, with made-up fixtures shaped like `orca … --json` output |
| `examples` | `Demo.botboard`, a board file that opens the demo |
| `assets` | Icon, cover and screenshots; `assets/src` has the HTML the icon and cover were drawn from |

## License

MIT. See [LICENSE](LICENSE). Copyright Guilherme Latrova (the original Bot Kanban Board) and Brekit (the changes in this fork). Geist font: SIL Open Font License, see [ui/fonts/OFL.txt](ui/fonts/OFL.txt).
