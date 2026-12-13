# Kanban for Bot

A kanban board of **one Orca bot's Items**, as a web page served by the computer the bot lives on. One **Kanban** button in Orca's status bar sets it up and opens it, also when Orca runs on a server and you drive it from a laptop. It shows what needs you, what each task is waiting on, and the workers the bot started for it.

[Русская версия](README.ru.md)

![The demo board in a browser, with made-up tasks](assets/screenshots/web-board.png)

> **This is a fork.** Kanban for Bot is a fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) by Guilherme Latrova (MIT). It is maintained by [Brekit](https://github.com/Brekit). Guilherme Latrova is not involved in this fork and does not endorse it. Report problems here, not to the original project.

## Contents

- [Who it is for](#who-it-is-for)
- [How it differs from Bot Kanban Board](#how-it-differs-from-bot-kanban-board)
- [Install](#install)
- [Open the board](#open-the-board)
- [The web board](#the-web-board)
- [Upgrading from 0.2.0](#upgrading-from-020)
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
| Where it opens | `Board.botkanban` in a hidden utility project | A web page in your browser, or `Tasks.botboard`, a tab beside the bot's chats |
| Columns | Waiting (with Planned), Needs you, In progress, Closed today, Pull requests, Merged | Orca's Item statuses: Needs you, In progress, Waiting, Planned, Closed (today, 7 days or all) |
| GitHub | Needs the GitHub CLI; reads pull requests and merges them | Not used. No GitHub access, no merging |
| Writes | Merges pull requests and can send a message to a bot after a merge | Never changes bots or Items and sends nothing. Writes `Tasks.botboard` and its own folder `~/.orca/kanban-for-bot/` |

The `orca` CLI runner and the bot discovery across paired computers come from the original plugin. The board, the editor, workers shown as sub-issues and the Blocked marker are new in this fork.

Both plugins can be installed at the same time. They have different ids and file types. Each adds its own **Needs you** item to the status bar, so with both enabled you see two.

## Install

The plugin runs code with your user's access (an Orca `trusted-worker`), so Orca asks you to approve it when you install it. It needs Orca **1.4.274 or newer**. It was tested on Orca 1.4.308.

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

Install the plugin on **every computer where you use Orca's window**. Plugins are not shared between paired computers (see [From a paired computer](#from-a-paired-computer)). A server you only reach from another computer needs no install.

If you run a development copy of this plugin from a folder, remove it from Settings → Plugins → Development folders before you install the store version, or disable one of them. Both open `.botboard` files and add a **Needs you** status bar item.

### Access it asks for

| Access | Why |
| --- | --- |
| Runs a Node.js worker (`trusted-worker`) | To run the `orca` CLI, which reads your bots |
| `workspace:read` | To find the workspace you are in and the bot it belongs to |
| `workspace:write` | To switch to the bot's home workspace and open the board file there, for the tab |
| `agent:read` | To refresh the board soon after an agent changes status |
| `notifications:show` | To tell you when the board cannot open |
| `storage:own`, `settings:own` | To remember each board's filter, closed range and expanded cards, and to read its settings |

Version 0.3.0 asks for no new access, but its worker does more with the access it has. Know this before you approve it:

- on a paired server it opens a short-lived terminal in the bot's home (`orca terminal create`, then `read` and `close`) to install and start the board server;
- on the computer the bot lives on it writes `~/.orca/kanban-for-bot/` and starts a Node.js process that listens on a network port;
- it opens your browser, and on your own computer may listen on `127.0.0.1` for the bot chooser and error page.

## Open the board

Press **Kanban** at the bottom right of Orca's window.

![The demo board in an Orca tab, with the Kanban button in the status bar](assets/screenshots/status-bar.png)

It takes the bot whose workspace you are in, else the **Default bot** from the settings, else the only bot. With several bots and none of these, your browser shows a list to pick from. It then installs and starts the board server on **the computer that bot lives on**, if it is not running yet, and opens the page. The first press on a server takes about 10–20 seconds; the next ones a few seconds. It works for a bot you have only just created.

Other ways:

- command palette: **Open Kanban for Bot** (same as the button), or **Open Kanban for Bot as a tab in Orca**, which creates `Tasks.botboard` in the bot's home and opens it as before;
- **Needs you N** in the status bar: with one question waiting it opens that question in Orca; with several it opens the web board of the bot with the most;
- any `*.botboard` file, old ones included.

## The web board

The page has everything the tab has, plus a list at the top to switch between the bots of that computer. It reads again every 30 seconds.

**Where it runs.** A small Node.js server on the computer the bot lives on, in `~/.orca/kanban-for-bot/`. There is one per computer. It uses Orca's own Node.js where Orca ships one, else `node` (18 or newer) from that computer, else on macOS the Orca app itself. Pressing the button again reuses it, and a newer plugin version replaces it. It does not start by itself after that computer restarts: press the button and it is back, on the same port.

**Address.** The server listens on all IPv4 interfaces, on port 47615 or the next free one. The plugin opens the address Orca itself reaches the server at, else one of the server's own, Tailscale first. It checks that the address answers before opening it. If none does, it says so: allow incoming connections on the port in the server's firewall, or put both computers in one network or Tailscale. If the server's Orca runs in a container, publish the board's port from the container as well as Orca's.

**Access.** The page shows the text of your tasks, so:

- the link carries a long random key. Without it the server gives no data and no bot list. The key is after `#`, which browsers do not send, and the page passes it in a request header, so it is not written to the server's log;
- the key is kept on the server in a file only your user can read;
- requests from public internet addresses are refused unless you turn on **Web board on public addresses**. Requests with a foreign `Host` or `Origin` are refused;
- the server only reads: nothing but `GET`, and no way to answer or change anything.

**Anyone with the link sees the Items of every bot on that computer.** It is plain HTTP: whoever can watch the network between you and the server can see the key and the tasks. Tailscale encrypts that traffic; an untrusted Wi-Fi does not. The link with its key stays in your browser's history. To revoke it, delete `~/.orca/kanban-for-bot/key` on that computer and press the button again.

**Stopping it.** Command palette → **Kanban for Bot: stop the web board** stops it on every computer with bots. Disabling or removing the plugin does **not** stop a running server: stop it first. To remove it completely, then delete `~/.orca/kanban-for-bot/` there.

## Upgrading from 0.2.0 or 0.3.0

On the computer where you use Orca's window (for example a laptop):

1. Settings → Plugins → **Kanban for Bot** → update to 0.3.1, and approve it if Orca asks.
2. Press **Kanban** at the bottom right.

On the server: nothing to install and nothing to type. If the plugin reports that it cannot reach the board, allow incoming TCP on the port it names (usually 47615) in the server's firewall, or use Tailscale. If it reports that there is no Node.js, install Node.js 18 or newer there.

Existing `Tasks.botboard` files keep opening.

## What you see

The same on the web page and in the Orca tab. The pictures below show the tab.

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

**The board does not send your answer.** Clicking a quick reply, or **Answer in Orca**, opens Orca's own Item view (`orca://bot/<id>?botItem=<n>`). There you see the same question with its quick replies, the reply box and a link to the Item's chat, and you answer there. The link finds the bot on whichever paired computer runs it. From the web page the link opens the Orca installed on the computer whose browser you are in.

![A question with its quick replies](assets/screenshots/needs-you.png)

### Other details

- A task made by another bot shows that bot's name.
- The header shows the bot, the computer it runs on, how long ago the board was read, and a refresh button.
- The interface follows Orca's language in the tab and the browser's on the web page: English or Russian. Status bar and error texts from the worker are in English only.
- The board follows Orca's light or dark theme (the system's on the web page) and works in a narrow split.

![The board in a narrow tab](docs/images/narrow.png)

## Settings

Settings → Plugins → Kanban for Bot:

| Setting | Default | What it does |
| --- | --- | --- |
| Demo data | off | Shows a made-up board instead of reading your bots |
| Default bot | empty | The bot whose board opens when the workspace in focus belongs to no bot |
| Web board port | 47615 | Preferred port of the board server. A change applies after you stop the web board |
| Web board on public addresses | off | Also answer public internet addresses. Plain HTTP: prefer Tailscale |
| Orca executable path | empty | Full path to the `orca` CLI, if the plugin cannot find it |
| Visible board refresh (seconds) | 30 (15–3600) | How often an open, visible board tab is read again. The web page always uses 30 |
| Needs you check (seconds) | 60 (30–3600) | How often the status bar counts questions across all your bots |

## Demo mode

Demo mode shows a bot named Fast Developer building a made-up notes app. The tasks, chats and workers are all made up. It has every status, questions with quick replies, a wait, a snooze, failed and blocked workers, dependencies, a decision gate and a task made by another bot. It reads nothing from your bots. The screenshots on this page are of demo mode.

Two ways to turn it on:

- Turn on **Demo data** in the settings. Every board then shows the demo, under the name of the bot whose board you opened.
- Open [`examples/Demo.botboard`](examples/Demo.botboard) from this repository in Orca. A board file with `"demo": true` always shows the demo, whatever the setting.

## How it works

- **The board file.** `Tasks.botboard` is a small JSON file in the bot's home folder (`~/.orca/bots/<bot>/`). It holds the bot's name and id and nothing else. Orca opens it in this plugin's editor. It is written only when you open the board as a tab, on whichever computer the bot lives on, and it is safe to delete.
- **The web board.** The server is one file, `server/board-server.cjs`, built from `src/server/` with the page inside. On a paired server the worker types a command into a new terminal in the bot's home that writes this file and starts it, reads the answer from the terminal and closes it. The key comes back encrypted for that one press, so it never appears in terminal text.
- **Reading.** The worker (and the board server, on the bot's computer) runs the `orca` CLI with `--json`. These are all the commands it runs:
  - `orca environment list` and `orca bot list` find your bots on this computer and on paired servers;
  - `orca bot item list` reads open and closed Items, 100 per page;
  - `orca bot chats` and `orca bot work list` read the chats and the workers' workspaces;
  - `orca worktree ps` reads the workspace tree and its agents;
  - `orca orchestration worker-show`, `task-list` and `gate-list` read a running worker's orchestration task, dependencies and gates.

  For setup on a paired server it also runs `orca terminal create`, `read` and `close`.

  It never runs `orca bot item set|comment|done|cancel` and never sends messages. It refuses to run inside a bot's own session, so it never acts as a bot.
- **Opening.** To open the tab it uses Orca's `workspace.open` and `editor.open`. To answer, it hands an `orca://` link to the operating system (`open`, `xdg-open` or `rundll32`), which gives it to Orca.
- **Refreshing.** Only boards on screen are read. A visible board is read again every 30 seconds by default, and 3 seconds after any agent changes status. A board that was read before opens at once from that read, and is read again behind it if the read is older than 10 seconds. The status bar reads the Needs you Items of every bot every 60 seconds. Nothing is pushed: changes show up after the next read.
- **The editor** (the tab) is a single HTML file with its script and styles inline: no network, no browser storage, no external files. It runs in Orca's isolated frame, and unchanged in the stricter sandboxed frame Orca falls back to.

## From a paired computer

If your bots live on another computer (for example a server running `orca serve`, or a desktop running Orca all day) and you use Orca on a laptop paired with it:

- Install the plugin **on the laptop**. The laptop draws its own plugins, and their workers run on the laptop. A headless `orca serve` cannot run plugins at all.
- The worker reaches the server's bots with `orca … --environment <server>`. It finds the server in `orca environment list`, or through the laptop's own `orca bot list`, which mirrors the server's bots.
- Nothing has to be done on the server first. The button creates what it needs there, and so does the tab command.
- The browser on the laptop must reach the server's port directly. A connection that only Orca can use, such as its relay, is not enough.
- Answer links open in the laptop's Orca, which finds the bot on the server.

In 0.2.0 the laptop could not create `Tasks.botboard` on the server, and for a new bot the board opened as an empty "file not found" tab while the log said it had opened.

## Troubleshooting

When the board cannot open or read, the plugin says so in three places:

- the status bar item turns red ("Kanban for Bot: could not open"), with the reason in its tooltip. Click it to try again;
- the page or tab shows the error and a **Refresh** button instead of empty columns. When the button could not even start the board, your browser shows what failed and a **Try again** button;
- an operating system notification. macOS may hide it while Orca is in front.

Every step is logged:

```sh
orca plugin logs brekit.kanban-for-bot --json   # installed from a folder: local.kanban-for-bot
```

The log names where the `orca` CLI was found and the worker's `PATH`, the computers and bots found, every CLI call that failed, the workspace in focus and the bot it belongs to, and how `workspace.open` and `editor.open` ended.

Common causes:

| Message | What to do |
| --- | --- |
| Cannot find the orca command line tool | Set **Orca executable path**, for example `/Applications/Orca.app/Contents/Resources/bin/orca`. The setting is about the computer with your Orca window |
| The orca command line tool does not work on the bot’s computer | On that computer, open a terminal in Orca, check that `orca bot list` runs, then press **Kanban** again |
| Bot … was not found on this computer or a paired Orca server | Check that the server is paired and connected in Orca |
| … lists no home folder for … | Open the bot once in Orca, then press the button again |
| … this computer cannot reach it at … | Allow incoming TCP on the named port in the server's firewall (for a container, publish it), or use one network or Tailscale |
| … no Node.js 18 or newer was found there | Install Node.js on that server |
| … needs a macOS or Linux server | A paired Windows server is not supported. Use the Orca tab |
| Orca on this computer did not answer (on the page) | Start Orca on the server, then refresh |
| The page says the link has no valid key | Press **Kanban** in Orca again to get a fresh link |
| The board runs inside a bot session | Open the board from the Orca app, not from a bot's terminal |

## Pros and cons

### Pros

- **One bot's work on one screen**: Orca's five statuses as columns, with the bot's chats as filters.
- **One button, also for a server.** It finds the computer the bot lives on, sets the board up there and opens it. Nothing to install or type on the server, including for a bot created a minute ago.
- **A normal web page.** It opens in any browser that can reach the server, survives closing Orca's tab, and pressing the button twice starts nothing twice.
- **Questions on the card.** The question, each decision and its quick replies, with the recommended one starred, without opening the Item.
- **One click to answer.** Any reply opens Orca's own Item view, on whichever paired computer runs the bot.
- **Says why a task is stuck.** The Blocked marker names each reason: a question, a wait, a snooze, a failed worker nobody followed up, an agent or chat waiting for a person, a decision gate, an unfinished dependency.
- **Workers as sub-issues**, with progress on the card, a Parent link back to the task, reports, failure reasons, workspace trees and orchestration details.
- **Read-only.** It never changes bots or Items and never sends messages.
- **Never fails silently.** A red status bar item, an error on the page or tab, a notification and a step-by-step log.
- **English and Russian**, light and dark themes, narrow screens.
- **Demo mode** to try it without touching your bots.
- **No tracking and no outside service.** The page talks only to your own server.

### Cons

- **It only reads.** It cannot change an Item's status, answer, comment, close or cancel. Quick replies open Orca's Item view, and you answer there.
- **A process that listens on your network.** It stays running until you stop it or the computer restarts, and removing the plugin does not stop it.
- **Plain HTTP.** Safe enough inside Tailscale or a network you trust. Not for the open internet, and the link is a password: whoever has it reads the tasks of every bot on that computer.
- **You may have to open a port** in the server's firewall.
- **It installs through a terminal.** On a paired server a terminal appears for a moment in the bot's home.
- **After a server restart** the page is down until you press the button.
- **No Windows server.** A paired Windows server cannot run the web board.
- **Linux tried in a container only.** The headless server build on arm64 was run; x64, the desktop packages and a real firewall were not.
- **One install per computer** where you use Orca's window, each with its own approval.
- **Needs the `orca` CLI** on the computer that runs the plugin and on the server.
- **Not live.** It polls: the page every 30 seconds, the status bar every 60. Each read runs several `orca` commands.
- **Full user access.** It is a `trusted-worker`: its worker is a Node.js process with your user's access to the computer.
- **Phone:** Orca's mobile app does not show plugins. The web page should open in a phone's browser on the same network, but this was not tried.
- **English and Russian only.** Status bar texts, error messages and a few drawer headings are English in every language.
- **Limits on big histories.** At most 1,000 open Items (more are left out without a warning) and, for **All**, 2,000 closed Items. Orchestration details for at most 16 running workers and 6 orchestration runs per board.
- **Early version (0.x).** Formats and settings may still change.

## What was tested, and how

**Run live on macOS** with 0.3.0 and Orca 1.4.308: an isolated desktop Orca paired over `127.0.0.1` with an isolated headless `orca serve`.

- The 0.2.0 failure for a new bot on the server, reproduced, and fixed.
- The button for a new bot on the server: install, start, page with its Items; a second press reusing the server; a taken port; stop; start again; start after the board server was killed and the server's Orca restarted.
- The button for a bot on the computer itself; the list of bots when none is in focus; the tab command for a bot on the server.
- The page without a key, with a foreign `Host`, and with `POST`: refused. The key absent from the logs.
- Server Orca stopped: the page and the button say what is wrong.
- **Open in Orca** from the page, and the `orca://bot/<id>?botItem=<n>` link reaching the right server bot from the paired Orca (the link was handed to Orca directly, not clicked in a system browser).

**Run live on macOS** with 0.3.1 and Orca 1.4.308: two isolated desktop Orcas on one Mac, the bot on the host one, paired over `127.0.0.1`.

- The 0.3.0 failure on a desktop host ("looked in orca"), reproduced with `ORCA_CLI_COMMAND` both unset and `orca`, then fixed by updating over that install.
- A CLI that cannot reach Orca: the button says so and the board page is not opened.
- The CLI path disappearing under a running board: the server finds another and keeps serving.

**Run live on Linux** with 0.3.0: the official headless server build (`orca-server-linux-arm64`, 1.4.308) in a Debian 12 container with no system Node.js, paired with an isolated desktop Orca on macOS over the Mac's Tailscale address, with the ports published from the container.

- The button for a newly created bot; the page with its Items; a second press; stop and start again; a container restart and the button again; requests without the key, also from another container to the server's own address.
- Node.js is taken from the running Orca. With that one unusable, the page and the status bar say that Node.js is missing and what to do.
- The same with `fish` as the server user's shell, including a fresh install.

**Tested only by automated tests** (61, Vitest, passing on macOS and on Debian arm64): the parsing and board logic, the editor in happy-dom, the worker against a fake CLI, paired-computer scenarios, the server's refusals, and the whole button path through real `bash`, `sh` and `zsh` (also `fish` on Linux) with a fake `orca`.

**Not tested:** Windows, x64 Linux, the Linux desktop packages of Orca, a server firewall, two separate physical computers, a phone, very large histories on a live bot.

The pictures of the web page are of demo mode, taken in headless Chromium.

## Develop

```sh
npx pnpm@10.28.0 install
orca plugin types .   # typings in .orca/types (git-ignored), needed by tsc and vitest
pnpm build            # ui/ → editor/board.html, src/server/ → server/board-server.cjs
pnpm check            # build, tsc, eslint, vitest
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
```

`editor/board.html` and `server/board-server.cjs` are built and committed, because they are used as is. Rebuild after any change in `ui/`, `src/core/` or `src/server/`.

| Path | Contents |
| --- | --- |
| `src/core` | The model, CLI parsing and board logic, shared by the worker and the editor |
| `src/worker` | CLI reads, bot discovery, commands, status bar |
| `src/server` | The board server that runs on the bot's computer |
| `ui` | The editor and the web page |
| `test` | Tests, with made-up fixtures shaped like `orca … --json` output |
| `examples` | `Demo.botboard`, a board file that opens the demo |
| `assets` | Icon, cover and screenshots; `assets/src` has the HTML the icon and cover were drawn from |

## License

MIT. See [LICENSE](LICENSE). Copyright Guilherme Latrova (the original Bot Kanban Board) and Brekit (the changes in this fork). Geist font: SIL Open Font License, see [ui/fonts/OFL.txt](ui/fonts/OFL.txt).
