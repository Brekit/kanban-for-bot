// The commands typed into a terminal on the bot's server. The person's shell there can be bash,
// zsh or fish, so each command is one `sh -c '…'` with no single quote inside it, and everything
// that varies travels as base64. Lines stay short: a terminal drops the end of a very long one.
import { REPLY_CLOSE, REPLY_OPEN } from '../core/web'

export const NEED_FILES = 'need-files'
export const NO_NODE = 'no-node'

/** Keeps the terminal open until the reply is read; the plugin closes it right after. */
const LINGER = 90

export const wrap = (text: string, width = 96) => text.match(new RegExp(`.{1,${width}}`, 'g'))?.join('\n') ?? ''
const b64 = (text: string) => wrap(Buffer.from(text, 'utf8').toString('base64'))

/** A desktop Orca can stand in for Node.js, when the terminal offers none. */
export const APP_NODES = [
  '/Applications/Orca.app/Contents/MacOS/Orca',
  '$HOME/Applications/Orca.app/Contents/MacOS/Orca',
]

export interface Target {
  /** The data folder on the server; empty means `$HOME/.orca/kanban-for-bot` there. */
  dir: string
  version: string
  /** Where else to look for a program that runs JavaScript; `APP_NODES` unless a test says otherwise. */
  appNodes?: string[]
}

const preamble = ({ dir, version }: Target) =>
  [
    'umask 077',
    dir ? `D=$(echo "${b64(dir)}" | base64 -d)` : 'D="$HOME/.orca/kanban-for-bot"',
    `A="$D/app/${version}"`,
    'F="$A/board-server.cjs"',
    // Two halves, so the command as it is echoed never looks like a reply.
    `say() { echo "${REPLY_OPEN.slice(0, 2)}""${REPLY_OPEN.slice(2)}$(printf %s "$1" | base64 | tr -d "[:space:]")${REPLY_CLOSE}"; }`,
  ].join('\n')

/** Finds a Node.js on the server (Orca's own comes first) and runs the installed `ensure`. */
const runEnsure = (request: string, appNodes: string[]) => `if [ -f "$F" ]; then
N=""
U="$ORCA_USER_DATA_PATH"
if [ -z "$U" ]; then
for d in "$HOME/Library/Application Support/orca" "\${XDG_CONFIG_HOME:-$HOME/.config}/orca"; do
[ -f "$d/orca-runtime.json" ] && U="$d" && break
done
fi
P=$(grep -o "pid.: *[0-9]*" "$U/orca-runtime.json" 2>/dev/null | head -n 1 | tr -cd 0-9)
E=""
[ -n "$P" ] && E=$(readlink "/proc/$P/exe" 2>/dev/null || ps -p "$P" -o comm= 2>/dev/null)
for c in "$U"/orcad-artifacts/*/runtimes/node-*/bin/node "$(command -v node)" "$E" ${appNodes.map((p) => `"${p}"`).join(' ')}; do
[ -x "$c" ] || continue
ELECTRON_RUN_AS_NODE=1 "$c" -e "process.exit(parseInt(process.versions.node)>17?0:1)" </dev/null >/dev/null 2>&1 || continue
N=$c
break
done
if [ -n "$N" ]; then ELECTRON_RUN_AS_NODE=1 "$N" "$F" ensure "${b64(request)}"; else say ${NO_NODE}; fi
else say ${NEED_FILES}; fi`

const command = (body: string) => ` exec sh -c '\n${body}\nsleep ${LINGER}\n'`

export const ensureCommand = (target: Target, request: string) =>
  command(`${preamble(target)}\n${runEnsure(request, target.appNodes ?? APP_NODES)}`)

/** Uploads the server (gzip, base64) in `parts`; the last command unpacks it and runs `ensure`. */
export function uploadCommands(target: Target, payload: string, partSize: number, request: string): string[] {
  const parts = payload.match(new RegExp(`.{1,${partSize}}`, 'g')) ?? []
  const save = (part: string, i: number) =>
    `mkdir -p "$A"\nprintf %s "\n${wrap(part)}\n" > "$A/part.${String(i).padStart(3, '0')}"`
  return parts.map((part, i) => {
    if (i < parts.length - 1) return command(`${preamble(target)}\n${save(part, i)}\nsay ok`)
    const unpack = 'cat "$A"/part.* | base64 -d | gzip -dc > "$F.tmp" && mv "$F.tmp" "$F"\nrm -f "$A"/part.*'
    return command(
      `${preamble(target)}\n${save(part, i)}\n${unpack}\n${runEnsure(request, target.appNodes ?? APP_NODES)}`,
    )
  })
}
