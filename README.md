# Kanban for Bot

**Agents** shows who is working and which questions need you across local and paired Orca bots. **Board** shows the tasks and workers of one bot. Press **Kanban** in Orca’s status bar. You can use the plugin without the optional Mac window. Sending answers is off by default.

[Русская версия](README.ru.md)

![The demo board in a browser, with made-up tasks](assets/screenshots/web-board.png)

> **This is a fork.** Kanban for Bot is a fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) by Guilherme Latrova (MIT). It is maintained by [Brekit](https://github.com/Brekit). Guilherme Latrova is not involved in this fork and does not endorse it. Report problems here, not to the original project.

## Contents

- [Who it is for](#who-it-is-for)
- [How it differs from Bot Kanban Board](#how-it-differs-from-bot-kanban-board)
- [Install](#install)
- [Open the board](#open-the-board)
- [The web board](#the-web-board)
- [The floating window (macOS)](#the-floating-window-macos)
- [Network board server](#network-board-server)
- [Updating the plugin](#updating-the-plugin)
- [What you see](#what-you-see)
- [Answering from the page](#answering-from-the-page)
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

The board reads. By default it sends nothing: you answer questions and change tasks in Orca itself. If you turn on **Answer bots from the Kanban page**, the Agents page can also answer a bot's question for you (see [Answering from the page](#answering-from-the-page)); it still changes no task by itself.

## How it differs from Bot Kanban Board

| | Bot Kanban Board (original) | Kanban for Bot (this fork) |
| --- | --- | --- |
| Scope | Items of all your bots, beside the GitHub pull requests they work on | An overview across bots and a board for each bot |
| Where it opens | `Board.botkanban` in a hidden utility project | Orca’s browser, a `Tasks.botboard` tab, a system browser or an optional Mac window |
| Columns | Waiting (with Planned), Needs you, In progress, Closed today, Pull requests, Merged | Orca's Item statuses: Needs you, In progress, Waiting, Planned, Closed (today, 7 days or all) |
| GitHub | Needs the GitHub CLI; reads pull requests and merges them | Not used. No GitHub access, no merging |
| Writes | Merges pull requests and can send a message to a bot after a merge | Leaves bots and Items unchanged. Sends confirmed answers only when enabled. Writes `Tasks.botboard` and its own folder `~/.orca/kanban-for-bot/` |

The `orca` CLI runner and the bot discovery across paired computers come from the original plugin. The board, the editor, workers shown as sub-issues and the Blocked marker are new in this fork.

Both plugins can be installed at the same time. They have different ids and file types. Each adds its own **Needs you** item to the status bar, so with both enabled you see two.

## Install

Orca asks you to review the plugin before installation. It runs a Node.js worker with your user’s access (`trusted-worker`). The manifest requires Orca **1.4.274 or newer**. For the new browser and messaging commands, use a current Orca version.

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

The plugin asks for no access beyond this list, and the answers feature adds none, but its worker does more with the access it has. Know this before you approve it:

- on a paired server it opens a short-lived terminal in the bot's home (`orca terminal create`, then `read` and `close`) to install and start the board server;
- if you turn on **Answer bots from the Kanban page**, the first answer makes a plain terminal titled "Kanban for Bot: answers go out from here (nothing is typed here)" in a workspace, runs `orca orchestration send` from it to the bot with your answer on standard input, and appends a line without texts to `~/.orca/kanban-for-bot/answers.log` (see [Answering from the page](#answering-from-the-page));
- on the computer the bot lives on it writes `~/.orca/kanban-for-bot/` and starts a Node.js process that listens on a network port;
- it opens a tab of Orca's browser (or your own browser, if you set **Open the web board in** that way). Its local door listens on a port of your own computer, on `127.0.0.1` only (see *The local door*);
- on a computer that other accounts also use, the one-time link of a tab, and the key of the read link, are in the argument list of the `orca tab create` command for a moment, where another account can see them in the process list. A one-time link is useless once the page has traded it; if it is presented a second time, the session made from it is ended and you are told. The floating window's ticket never goes through a command line: it is in a file only your account can read.

## Open the board

Press **Kanban** at the bottom right. To go straight to the plugin’s own editor tab, choose **Open the web board in → tab** in the plugin settings. Choose **orca** for Orca’s built-in browser in a local workspace. The **browser** option opens the read-only network board. The **float** option tries the Mac window first and follows the **orca** route if the window is unavailable.

![The demo board in an Orca tab, with the Kanban button in the status bar](assets/screenshots/status-bar.png)

**Kanban** looks for the bot in the foreground workspace, then the **Default bot**, then the only bot or the first available bot. With the default `openIn` value of `orca`, it tries an Orca browser tab in a local workspace. This needs **Settings → Browser → Agent Browser Use**. For a paired workspace or no foreground workspace it tries the plugin’s own tab. If that tab fails, the system browser opens a read-only link. If the Orca browser tab cannot reach the local page, it can instead show the read-only server page. The plugin starts the server on the bot’s computer when needed. The first start may take 10–20 seconds.

If Orca cannot locate the focused workspace or distinguish computers for the default bot, reconnect and retry or select the intended bot’s workspace. Kanban and Needs you will not silently substitute a local bot with the same name.

The status bar shows an opening error in red. A successful retry clears it. If the plugin uses a fallback, the button and its tooltip explain why on every press, even when notifications are unavailable.

Other ways:

- command palette: **Open Kanban for Bot** (same as the button), **Open the Kanban for Bot board in the system browser** (`kanban-for-bot.browser`: the same page, always in your system's default browser, whatever `openIn` says), or **Open Kanban for Bot as a tab in Orca**, which creates `Tasks.botboard` in the bot's home and opens it as before;
- **Open Kanban for Bot in the floating window** (macOS): see *The floating window* below;
- **Needs you N** opens the only waiting item or chooses the bot with the most questions. **Incomplete** means the count can include older results. A question mark means the total is unknown. A confirmed empty list shows zero.
- any `*.botboard` file, old ones included.

## The web board

The web page starts on **Agents** in a clean profile and remembers the last view. **Board** shows one bot. Use the list or a bot’s **Board** button to switch. If that bot disappears, the page reports it. The plugin’s own tab uses the board named by its file and has only the top view switch.

**Agents page.** It reads; with **Answer bots from the Kanban page** on it can also answer. For every bot of the computer it shows who is doing what: Home and each chat, the workers of its open items, and other agents active in the last 24 hours, each with a state (working, watching, waiting, needs you, needs Orca, interrupted, failed, done), the last thing it said and how long ago. Questions waiting for you stand out as cards in a column of their own (wide window) or on top (narrow one): the one-line gist, the options as the agent offered them, the full text behind a disclosure, and how many images are attached. By default the only action is **Answer in Orca**, which opens the item in Orca, and the page sends nothing. With answers turned on (see [Answering from the page](#answering-from-the-page)) the options become buttons, with a confirm step, and the page can also take your own words if you allow that. It reads again every **Kanban page refresh** seconds (5 by default, 2-60), every 15 seconds after 2 minutes without use, and not at all while the tab is hidden; it reads at once when you come back. Text is shortened (titles 120 characters, last said 200). Works from a wide window down to a phone, in English and Russian. The Board view reads every 30 seconds.

**Working** includes quiet running workers. **Idle or done** groups idle agents and completed work with separate state labels. The overview keeps Home and favours active rows within the 12-row limit for each bot. A tool appears on a worker only when a running session can be matched unambiguously. A dispatch can also supply the agent type and progress note. If a computer, bot or activity list fails, the overview warns you, keeps available previous results and retries. The warning also appears when the first list could not be read.

The **network board server** accepts only `GET` and `HEAD`. The page removes the key from the address and stores it in the tab’s session storage.

**Local page.** The plugin listens on `127.0.0.1` on the computer running Orca, using **Kanban page port on this computer** (47616 or the next free port). This page and the plugin’s own tab show local bots and bots from paired computers. A system browser link to the network board shows only bots on its server. The local page checks `Host` and `Origin`, sends no cross-origin headers and trades a single-use ticket valid for 60 seconds for a session in the tab’s session storage. The ticket leaves the address before rendering. Opening a task from here asks the plugin to open it in Orca. Up to eight local web sessions are kept. The least recently used tab can be evicted, and opening another tab preserves the window’s session. The page may switch Orca’s view ten times a minute. Ten failed requests in a minute limit further unauthenticated requests without interrupting live sessions, the page or ping.

On macOS, **Floating window** appears on the local page and the plugin’s own tab outside demo mode. The window and the network board omit it. From **Board**, it opens that bot on that computer using the existing Float contract. From **Agents** and from the standalone command it passes no selection. A window opened from a read-only session remains read-only.

## The floating window (macOS)

Kanban Float is a separate, optional app for **Apple silicon, macOS 13 or later**. The plugin works without it. Thanks to lokkendy for the [floating-window prototype in PR #1](https://github.com/Brekit/kanban-for-bot/pull/1).

1. Install the Swift 6 compiler with Xcode 16 or compatible Command Line Tools.
2. Download [KanbanFloat-86d1436-source.zip](https://github.com/Brekit/kanban-for-bot/releases/download/v0.4.0/KanbanFloat-86d1436-source.zip) from the 0.4.0 release and unzip it. Use this attachment for Float. GitHub’s automatic source archives contain the plugin.
3. In Terminal, open the folder containing the extracted directory and run

   ```sh
   cd KanbanFloat-86d1436 && ./build.sh
   ```

4. In the plugin settings, set **Kanban Float app path** to the full path of the resulting `build/Kanban Float.app`. Keep that folder in place.
5. Press **Floating window** on the local page or run **Open Kanban for Bot in the floating window** in Orca. From **Board**, the window keeps the selected bot and view on reload. From **Agents**, no bot is passed.

The plugin does not download or install Float. It checks the app’s bundle ID and contract 2, then hands it a one-use ticket valid for up to 60 seconds. If the window has not responded after 10 seconds, a fallback can open while Float is still starting. Use the command again for a new session if the connection expires.

## Network board server

**Where it runs.** A small Node.js server on the computer the bot lives on, in `~/.orca/kanban-for-bot/`. There is one per computer. It uses Orca's own Node.js where Orca ships one, else `node` (18 or newer) from that computer, else on macOS the Orca app itself. Open the board in the system browser to start, reuse or update this server, including after a computer restart. A successful local Orca browser tab also requests it in the background. Opening only the plugin’s own tab or Float does not start it.

**Address.** The server listens on all IPv4 interfaces, on port 47615 or the next free one. The plugin opens the address Orca itself reaches the server at, else one of the server's own, Tailscale first. It checks that the address answers before opening it. If none does, it says so: allow incoming connections on the port in the server's firewall, or put both computers in one network or Tailscale. If the server's Orca runs in a container, publish the board's port from the container as well as Orca's.

**Access.** The page shows the text of your tasks, so:

- the link carries a long random key. Without it the server gives no data and no bot list. The key is after `#`, which browsers do not send, and the page passes it in a request header, so it is not written to the server's log;
- the key is kept on the server in a file only your user can read;
- requests from public internet addresses are refused unless you turn on **Web board on public addresses**. Requests with a foreign `Host` or `Origin` are refused;
- the network board server only reads: nothing but `GET` and `HEAD`, and no way to answer or change anything. Answers go only through the local door and the plugin's own tab.

**Anyone with the link sees the Items of every bot on that computer.** It is plain HTTP: whoever can watch the network between you and the server can see the key and the tasks. Tailscale encrypts that traffic; an untrusted Wi-Fi does not. The link you opened it from (a notification, a terminal, a message you sent yourself) still holds the key, so do not share it by accident. In an Orca tab the key sits in the tab's session storage, and any process or agent that is allowed to drive Orca's browser (for example through `orca eval`) can read it. To revoke the key, delete `~/.orca/kanban-for-bot/key` on that computer and reopen the board in the system browser.

**Stopping it.** Command palette → **Kanban for Bot: stop the web board** stops it on every computer with bots. Disabling or removing the plugin does **not** stop a running server: stop it first. Keep the data folder during an update. Deleting it also removes the link key and can erase delivery records.

## Updating the plugin

To upgrade from **0.3.1** or an earlier store release, keep your current installation and settings.

1. In **Settings → Plugins → Kanban for Bot**, choose **Update** once 0.4.0 appears. You can also run `orca plugin update brekit.kanban-for-bot --json` for the store installation. Review any new approval prompt. The plugin adds commands and keeps the existing capabilities.
2. Close old board pages and press **Kanban** again. The new default tries Orca’s browser. For the previous system-browser behavior, choose **Open the web board in → browser**. Answers and free text start off.

If you use the network server, open the board in the system browser once to refresh it. There is no separate plugin update on a paired server used only through the laptop. For a folder install, update the source folder first and use its existing local plugin entry. A Git commit pin stays on that commit. Avoid loading a second development copy.

Existing `Tasks.botboard` files keep opening. Keep the board data folder and your plugin settings in place.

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

**By default the board does not send your answer.** (With **Answer bots from the Kanban page** on, the Agents page can send it; see [Answering from the page](#answering-from-the-page). The Board view never sends.) Clicking a quick reply, or **Answer in Orca**, opens Orca's own Item view (`orca://bot/<id>?botItem=<n>`). There you see the same question with its quick replies, the reply box and a link to the Item's chat, and you answer there. The link finds the bot on whichever paired computer runs it. From the web page the link opens the Orca installed on the computer whose browser you are in.

![A question with its quick replies](assets/screenshots/needs-you.png)

### Other details

- A task made by another bot shows that bot's name.
- The header shows the bot, the computer it runs on, how long ago the board was read, and a refresh button.
- The interface follows Orca's language in the tab and the browser's on the web page: English or Russian. Status bar and error texts from the worker are in English only.
- The board follows Orca's light or dark theme (the system's on the web page) and works in a narrow split.

![The board in a narrow tab](docs/images/narrow.png)

## Answering from the page

Off by default. Turn on **Answer bots from the Kanban page** in the settings to let the Agents page answer a bot's question for you. Read this first; it is what stays true:

1. **Answers are off until you turn them on.** Once on, anyone who gets hold of an open answering session can answer bots as you: with any option offered, on any waiting question, and with **Also answer in my own words from the page** on, with any text. Bots act on answers: they merge branches, publish, send messages, spend money.
2. **The answer reaches the bot as a message sent with the `orca` tool.** It is not Orca's own reply button. Orca does not tie it to the question, still shows the task as **Needs you** until the bot moves it, and may not show it as your answer in the task's history.
3. **The plugin checks the current question and choices immediately before sending.** A replacement after this check can still cross an outgoing message. The result belongs to the original question.
4. **A sent answer cannot be taken back.** There is a confirm step, and no undo.
5. **If the page says "not confirmed", the answer may or may not have arrived.** Look at the task in Orca before you answer again.
6. **Programs that run as you on these computers can already message a bot with `orca`** and probably drive pages of Orca's built-in browser: your bots and their workers included. The board does not protect you from your own agents. Likewise, a program that can talk to Orca on this computer can read the board tab's storage through Orca's browser commands, so with answers on it can answer as you.
7. **Only a session with answers enabled on this computer can send.** This includes the plugin’s own tab, the local page in Orca and the floating window. The system browser command and shared network links are read-only.
8. **The read link is unchanged.** Plain HTTP; anyone who has it sees the tasks of every bot on that computer and the agents' activity lines; it stays in browser history, Orca's built-in browser included; on a shared network it can be intercepted. Tailscale encrypts the path between your devices but does not protect a broken-into device, and other devices on your Tailscale network can reach the port.
9. **The local answer journal** (`answers.log` in the plugin’s board data folder) records attempts with identifiers, time and outcome, without question or answer text. A separate `receipts` folder keeps one small file per sent or unresolved question, named by a hash of the computer, bot, task ID and event ID. The timestamps survive journal rotation and restarts. These files have no automatic expiry. Programs running under your account can modify them.
10. **Block answers** revokes answering on all current pages and unused tickets immediately. It leaves the global setting unchanged. Turning answers off, stopping the board or quitting Orca also ends answering sessions. A message already handed to Orca cannot be recalled.

**Confirming an answer.** Check the bot, computer and task in the confirmation. Answer every part of the question or use **Also answer in my own words from the page** (up to 2,000 characters and 40 lines). **Send answer** becomes available 800 ms after the last edit. A key press never sends. On narrow screens expand the card first. If the question or options change, review them and confirm again.

**One answer per question.** A second answer, even with different words or from another tab, is refused. A definite refusal allows **Try again**. If delivery is uncertain, use **Check delivery** on the original page. When the plugin still has Orca’s request ID it checks that request with `--retry-request`. It never starts a fresh send for a check. Other pages and reloaded pages show that the question was answered. Check Orca to see the message. A page whose request was refused still says that its answer was not sent. The draft and the ability to check are held in memory. If the check is unavailable or inconclusive, inspect the task in Orca.

**The sender terminal.** Orca refuses a message to another computer from a plain process, so the plugin sends the answer as `orca orchestration send --from=<sender terminal> --to=bot:<id> --item=<n> --type=handoff`, with the text on standard input, never as an argument. The sender is a plain shell terminal titled "Kanban for Bot: answers go out from here (nothing is typed here)", made in a workspace when the first answer goes out and never before. Nothing is ever typed into it: closing it is safe, and the plugin makes another at the next answer.

**Restoring access.** Enable **Answer bots from the Kanban page** in settings and open a fresh session from Orca. For the plugin tab, close the old tab and open a new one. For the local web page press **Kanban** in a local workspace with `openIn` set to `orca`. For the window run **Open Kanban for Bot in the floating window** in Orca. Polling, refreshing a revoked session or re-enabling the setting does not restore that session. The default lifetime is 12 hours (1–72), starting at ticket exchange or the plugin tab’s first overview request. Both answer settings are off by default.

## Settings

Settings → Plugins → Kanban for Bot:

| Setting | Default | What it does |
| --- | --- | --- |
| Demo data | off | Shows a made-up board instead of reading your bots |
| Open the web board in | `orca` | `orca` tries an Orca browser tab locally and the plugin tab for a paired or absent workspace, with a read-only browser fallback. `tab` uses only the plugin tab and reports a failure there. `browser` always opens the system browser read-only. `float` tries Kanban Float on macOS and follows the `orca` route if it fails |
| Default bot | empty | The bot whose board opens when the workspace in focus belongs to no bot |
| Web board port | 47615 | Preferred port of the board server. A change applies after you stop the web board |
| Web board on public addresses | off | Also answer public internet addresses. Plain HTTP: prefer Tailscale |
| Kanban page port on this computer | 47616 | Where the plugin serves the page on `127.0.0.1`. The next free port is used if taken. Applies after Orca or the plugin is reloaded |
| Answer bots from the Kanban page | off | Lets a page opened by the Kanban button answer a bot's question as you, after a confirm step. See [Answering from the page](#answering-from-the-page) |
| Also answer in my own words from the page | off | Works only with the one above. Lets the page send text you type, not only a choice the bot offered |
| How long a page may answer (hours) | 12 (1–72) | After expiry, open a fresh session from Orca. **Block answers** revokes all current sessions immediately |
| Kanban Float app path | empty | macOS: where `Kanban Float.app` is, if not in `/Applications` or `~/Applications` |
| Orca executable path | empty | Full path to the `orca` CLI, if the plugin cannot find it |
| Visible board refresh (seconds) | 30 (15–3600) | How often an open, visible board tab is read again. The web page's Board view always uses 30 |
| Kanban page refresh (seconds) | 5 (2–60) | How often the Agents page reads again while you use it |
| Agents' activity text on the web board | on | Shows what each agent is doing (the tool and its input) and its last words on the Agents page. Always left out when **Web board on public addresses** is on; turn this off to leave it out on private addresses too |
| Needs you check (seconds) | 60 (30–3600) | How often the status bar counts questions across all your bots |

## Demo mode

Demo data uses fictional tasks, chats, workers and questions. The page skips the live bot list, sends no answers and opens no real items. The Kanban command can still look up a workspace or bot to choose where to open the page. The screenshots here use demo data.

Two ways to turn it on:

- Turn on **Demo data** in the settings. The local page and the window show fictional bots.
- Open [`examples/Demo.botboard`](examples/Demo.botboard) from this repository in Orca. A board file with `"demo": true` always shows the demo, whatever the setting.

Before sharing your screen, press **Refresh** and check for the demo. When the local page or Float learns that Demo data is on, it clears the live view and reloads the sample. An open editor tab hides its contents and asks you to reopen it. Hidden pages check when brought back. Old builds, disconnected pages and independent read-only servers may still show their previous data. Close them before presenting.

Turning the setting off keeps existing demo sessions separate. Open Kanban again for live data, or close and reopen the editor tab. A reload alone keeps the sample. The **Needs you** button hides live details until you open Kanban again.

## How it works

- **The board file.** `Tasks.botboard` is a small JSON file in the bot's home folder (`~/.orca/bots/<bot>/`). It identifies the bot by name and ID and can include its computer label. It does not contain task data. Orca opens it in this plugin's editor. It is written only when you open the board as a tab, on whichever computer the bot lives on, and it is safe to delete.
- **The web board.** The server is one file, `server/board-server.cjs`, built from `src/server/` with the page inside. On a paired server the worker types a command into a new terminal in the bot's home that writes this file and starts it, reads the answer from the terminal and closes it. The key comes back encrypted for that one press, so it never appears in terminal text.
- **Reading.** The worker (and the board server, on the bot's computer) runs the `orca` CLI with `--json`. It reads data with these commands.
  - `orca environment list` and `orca bot list` find your bots on this computer and on paired servers;
  - `orca bot item list` reads open and closed Items, 100 per page;
  - `orca bot chats` and `orca bot work list` read the chats and the workers' workspaces;
  - `orca worktree ps` reads the workspace tree and its agents;
  - `orca orchestration worker-show`, `task-list` and `gate-list` read a running worker's orchestration task, dependencies and gates.

  For setup on a paired server it also runs `orca terminal create`, `read` and `close`.

  For an Orca browser tab the plugin uses `orca tab list`, `tab create`, `tab switch` and `tab close` in the workspace in front. It can reuse a tab it opened earlier or replace a tab on the same board. When a tab cannot reach the local page, `orca goto` can take that tab to the read-only server link. The plugin runs these commands separately and keeps their arguments out of its logs.

  With answers enabled, confirming an answer uses `orca terminal list` or `orca terminal create` to find or make the sender and `orca orchestration send` to deliver the message. The plugin never runs `orca bot item set|comment|done|cancel`.
- **Opening.** To open the tab it uses Orca's `workspace.open` and `editor.open`. For **Answer in Orca**, it hands an `orca://` link to the operating system (`open`, `xdg-open` or `rundll32`), which gives it to Orca.
- **Refreshing.** Only boards on screen are read. A visible board is read again every 30 seconds by default, and 3 seconds after any agent changes status. A board that was read before opens at once from that read, and is read again behind it if the read is older than 10 seconds. The status bar reads the Needs you Items of every bot every 60 seconds. Nothing is pushed: changes show up after the next read.
- **The editor** (the tab) is a single HTML file with its script and styles inline: no network, no browser storage, no external files. It runs in Orca's isolated frame, and unchanged in the stricter sandboxed frame Orca falls back to.

## From a paired computer

If your bots live on another computer (for example a server running `orca serve`, or a desktop running Orca all day) and you use Orca on a laptop paired with it:

- Install the plugin on the desktop where you use Orca. A paired desktop or headless `orca serve` can host the bots.
- The worker reaches the server's bots with `orca … --environment <server>`. It finds the server in `orca environment list`, or through the laptop's own `orca bot list`, which mirrors the server's bots.
- The plugin can create the board file and set up the read-only server through the paired computer’s terminal. That computer needs a working Orca CLI and Node.js 18 or newer, either bundled or installed.
- Only the network board link needs a direct connection to the HTTP port. The local Agents page and plugin tab read through Orca’s pairing.
- Open a task in Orca for its native reply controls. The optional confirmed answers from **Agents** are messages to the bot.

In 0.2.0 the laptop could not create `Tasks.botboard` on the server, and for a new bot the board opened as an empty "file not found" tab while the log said it had opened.

## Troubleshooting

When the board cannot open or read, the plugin says so in three places:

- the status bar item turns red ("Kanban for Bot: could not open"), with the reason in its tooltip. Click it to try again;
- the page or tab shows the error and a **Refresh** button instead of empty columns. When the button could not even start the board, you get the notification and the red status bar item, and no page opens;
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
- **One click to answer.** By default any reply opens Orca's own Item view, on whichever paired computer runs the bot. With answers on, you can answer from the page after a confirm step.
- **Says why a task is stuck.** The Blocked marker names each reason: a question, a wait, a snooze, a failed worker nobody followed up, an agent or chat waiting for a person, a decision gate, an unfinished dependency.
- **Workers as sub-issues**, with progress on the card, a Parent link back to the task, reports, failure reasons, workspace trees and orchestration details.
- **It reads, and answers only if you allow it.** It never changes bots or Items itself. With **Answer bots from the Kanban page** off (the default) it sends no messages; with it on, it sends only the answers you confirm.
- **Never fails silently.** A red status bar item, an error on the page or tab, a notification and a step-by-step log.
- **English and Russian**, light and dark themes, narrow screens.
- **Demo mode** to try it without touching your bots.
- **No tracking and no outside service.** The page talks only to your own server.

### Cons

- **It does not change tasks.** It cannot change an Item's status, comment, close or cancel. By default it cannot answer either, and quick replies open Orca's Item view. With answers on, the page sends your answer as a message to the bot; Orca still shows the task as Needs you until the bot moves it, and a sent answer cannot be taken back.
- **A process that listens on your network.** It stays running until you stop it or the computer restarts, and removing the plugin does not stop it.
- **Plain HTTP.** Safe enough inside Tailscale or a network you trust. Not for the open internet, and the link is a password: whoever has it reads the tasks of every bot on that computer.
- **You may have to open a port** in the server's firewall.
- **It installs through a terminal.** On a paired server a terminal appears for a moment in the bot's home.
- **After a server restart** the page is down until you press the button.
- **No Windows server.** A paired Windows server cannot run the web board.
- **Linux tried in a container only.** The headless server build on arm64 was run; x64, the desktop packages and a real firewall were not.
- **One install per computer** where you use Orca's window, each with its own approval.
- **Needs the `orca` CLI** on the computer that runs the plugin and on the server.
- **Not live.** It polls: the Agents page every 5 seconds (the Board view every 30), the status bar every 60. Each read runs several `orca` commands.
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

**Automated tests** cover parsing and board logic, the editor in happy-dom, the worker against a fake CLI, paired computers, server errors and opening the board through real `bash`, `sh` and `zsh` (also `fish` on Linux) with a fake `orca`. The current suite has 548 Vitest tests on macOS. An earlier run on Debian arm64 covered 144 tests.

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
