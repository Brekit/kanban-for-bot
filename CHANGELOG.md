# Changelog

Kanban for Bot (called Bot Task Board before its first public release) is a fork of [Bot Kanban Board](https://github.com/guilatrova/bot-kanban-board) 0.15.3 by Guilherme Latrova. Versions below are this fork's own.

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
