// Entry of the single file the plugin installs where the bot lives: server/board-server.cjs.
//   ensure <base64 request>            make sure the board is there, print the reply
//   serve <data folder> <version> <id> the server itself (started by `ensure`)
import { dirname, join } from 'node:path'
import { REPLY_CLOSE, REPLY_OPEN, type EnsureReply, type EnsureRequest } from '../core/web'
import { ensure } from './ensure'
import { serve } from './serve'

/** The page, put in by the build. */
declare const BOARD_PAGE: string

async function main(argv: string[]) {
  const [command, ...args] = argv
  if (command === 'serve') {
    await serve(args[0]!, args[1]!, args[2]!, BOARD_PAGE)
    return
  }
  if (command !== 'ensure') throw Error('Unknown command ' + String(command))
  let reply: EnsureReply
  try {
    const request = JSON.parse(Buffer.from(args.join(''), 'base64').toString('utf8')) as EnsureRequest
    // Installed as <data folder>/app/<version>/board-server.cjs.
    const script = process.argv[1]!
    const dir = join(dirname(script), '..', '..')
    reply = await ensure(request, { dir, script, env: process.env, execPath: process.execPath })
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  process.stdout.write(`\n${REPLY_OPEN}${Buffer.from(JSON.stringify(reply)).toString('base64')}${REPLY_CLOSE}\n`)
}

void main(process.argv.slice(2))
