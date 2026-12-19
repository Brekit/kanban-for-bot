# Changelog

Kanban for Bot (called Bot Task Board before its first public release) is a fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) 0.15.3 by Guilherme Latrova. Versions below are this fork's own.

## 0.4.0

- **Agents** brings together questions, chats and active workers across local and paired bots. Running workers take priority. Quiet, idle and finished work have separate labels. The page marks stale or incomplete data, including the **Needs you** count.
- **Board** shows one bot at a time. Bots with the same name on different computers have computer labels when available. A board passed to the floating window stays selected after Reload.
- **Kanban** now tries Orca’s built-in browser in a local workspace. In paired workspaces, or with no workspace in front, it tries the plugin tab. Choose a different default in **Open the web board in**. System browser links and the network server remain read-only.
- **Answers** are optional and off by default. Enable choices first and free text separately. Review the bot, computer and task and confirm each message. Sending leaves the task status unchanged. The plugin checks the current question, prevents duplicate answers and records delivery outcomes across reloads. **Block answers** revokes access on current pages and unused tickets.
- If the focused workspace is unavailable, Kanban and Needs you ask you to reconnect or select a workspace. A shared receipt shows that the question was answered. It cannot confirm a message that another page tried to send.
- **Demo data** clears the previous live view once a connected page receives the change. Open a new session to return to live data. Close old and disconnected pages before sharing your screen.
- **Kanban Float** is an optional companion for Apple silicon Macs with macOS 13 or later. The [Swift 6 source archive](https://github.com/Brekit/kanban-for-bot/releases/download/v0.4.0/KanbanFloat-86d1436-source.zip) is a separate release asset. Thanks to lokkendy for the [original floating-window prototype in PR #1](https://github.com/Brekit/kanban-for-bot/pull/1).
- Fixed browser tab handling, stale server cleanup and CLI discovery. Public network pages omit agent activity text. Task details still require a trusted network.
- The plugin ID, worker execution level and requested capabilities are unchanged. Orca may ask for approval because this release adds commands.

## 0.3.1

- **Fixed: the web board opened but could not be loaded** on a desktop Orca host, with "Cannot find the orca command line tool (looked in orca)". The bare command name `orca` was taken for a file path. The button now finds the full path on the bot's computer — from the terminal's `ORCA_CLI_COMMAND`, else by name on `PATH`, in `ORCA_CLI_BIN_DIR` and in the usual install places — and writes that into the server's `config.json`.
- **The button checks that `orca` answers** before it starts the server or opens the page. If it does not, the message appears in Orca.
- **An Orca update that moves the CLI** no longer breaks a running board: the server searches again.
- A bare name in the **Orca executable path** setting is now searched on `PATH` too.
- On a macOS host with no Node.js in the terminal and no `ORCA_USER_DATA_PATH`, the button also looks for Orca's data in its default folder and can use the installed Orca app as Node.js.
- The page's message for a CLI that does not work now says what to do on the bot's computer, not in the plugin settings.

## 0.3.0

- **Fixed: no board for a new bot on a server.** Orca driven from a paired computer: **Open Kanban for Bot** could not create `Tasks.botboard` in the server bot's home, opened an empty "file not found" tab and logged success. The file is now created on the computer the bot lives on, and a failure to create it is reported.
- **The board is a web page** served by the computer the bot lives on, installed and started by the plugin, with a key in the link, read-only, and refusing public addresses by default.
- **A Kanban button** in the status bar opens it. It picks the bot in focus, or lets you choose.
- Commands: **Open Kanban for Bot** now opens the web page. New: **Open Kanban for Bot in the browser**, **Open Kanban for Bot as a tab in Orca**, **Kanban for Bot: stop the web board**. **Needs you** with several questions opens the web board.
- New settings: **Web board port**, **Web board on public addresses**.
- No new access is requested. The worker now opens a terminal on a paired server, writes `~/.orca/kanban-for-bot/` on the bot's computer and starts a process there that listens on the network.
- A press reads the bots and paired servers again, so a bot created a moment ago or a server paired anew is found at once.
- Run on a Linux (arm64) headless server as well as macOS.
- On Windows, `orca://` links are handed to the system with `rundll32`.

## 0.2.0 — first public release

- **Renamed to Kanban for Bot** (id `kanban-for-bot`, store key `brekit.kanban-for-bot`, repository `Brekit/kanban-for-bot`); it was Bot Task Board (`bot-task-board`). Commands are now **Open Kanban for Bot** and **Kanban for Bot: go to what needs you**. Board files keep the `.botboard` extension and their `kind`, so existing `Tasks.botboard` files open unchanged.
- **Demo board files.** A board file with `"demo": true` shows the demo board whatever the Demo data setting says. `examples/Demo.botboard` is one. A demo file may also name the view to open at, for reproducible screenshots.
- **New demo data.** English demo data under the bot name Fast Developer: a made-up notes app, covering every status and blocker.
- **Listing.** Icon, cover, six screenshots, `repository`, `homepage` and author in the manifest; the deprecated `publisher` is left out, so the publisher is the repository owner.
- **Docs.** README in English and Russian, with pros and cons and what was tested; this changelog; the fork notice in LICENSE.
- The editor bundle is no longer minified, so it can be read and reviewed.
- Log hints name the store key `brekit.kanban-for-bot` as well as `local.kanban-for-bot`.
- A check workflow on push and pull request (build, typecheck, lint, tests, and that the committed editor matches its source).

## 0.1.1

- **Opens from a paired computer.** The board is opened by the workspace id the bot's own computer reports in `orca worktree ps`, not by the paired computer's `workspace.list`, which does not list the server's workspaces. Before, the board failed to open there with "workspace is not open".
- A second route to a paired server: the server named by the computer's own `orca bot list` mirror, when `orca environment list` does not show it.
- **No silent failures.** A red status bar item with the reason, an error state with a retry button in the tab, and an OS notification. Status bar and notification texts are cut to Orca's length limits.
- Every step of finding the bot and opening the board is logged.

## 0.1.0

The fork: Bot Kanban Board's multi-bot and pull request board replaced by one bot's Items.

- Orca's columns: Needs you, In progress, Waiting, Planned, and Closed with a today / 7 days / all range.
- Chat chips and an Automations chip.
- Workers as sub-issues, with progress on the card, a Parent link, their workspace tree, orchestration parent, dependencies and gates.
- A Blocked marker naming each reason.
- Needs you shows the question and quick replies; answering opens Orca's own Item view.
- One self-contained editor file that runs in Orca's isolated frame and in its sandboxed fallback frame.
- Read-only: the worker runs only reading `orca` commands, and sends big boards in chunks under Orca's 1 MiB reply limit.
- Removed from the original: GitHub pull requests, merging and the merge queue, post-merge bot messages, avatars, saved views, bells and the original cover.
