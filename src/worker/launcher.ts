// A small page on this computer (127.0.0.1 only) for the two things a status bar button cannot
// show: a choice of bot, when the one you are on is not clear, and why a board did not open, with
// a way to try again. It has its own random token, so other web pages cannot drive it.
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { FoundBot } from './discovery'

export type LauncherView =
  | { kind: 'choose'; bots: FoundBot[] }
  | { kind: 'error'; message: string; retry: { botId: string; name: string } | null }

export interface LauncherOptions {
  /** Opens the bot's board and returns the link to send the browser to. */
  go(botId: string): Promise<string>
  log(line: string): void
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>Kanban for Bot</title><style>
body{font:15px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 16px}
h1{font-size:20px}h2{font-size:13px;opacity:.6;margin-bottom:6px}
ul{list-style:none;padding:0;margin:0}li a{display:block;padding:10px 12px;margin:6px 0;border:1px solid #8886;border-radius:8px}
a{color:inherit;text-decoration:none}a:hover{border-color:currentColor}
.error{border:1px solid #c0392b;border-radius:8px;padding:12px}.button{display:inline-block;padding:8px 14px;border:1px solid #8886;border-radius:8px}
</style></head><body>${body}</body></html>`

export function launcher(o: LauncherOptions) {
  const token = randomBytes(24).toString('base64url')
  let server: Server | null = null
  let view: LauncherView = { kind: 'choose', bots: [] }

  const link = (botId: string) => `/go?t=${token}&bot=${encodeURIComponent(botId)}`

  function render(): string {
    if (view.kind === 'error')
      return page(
        `<h1>The board did not open</h1><p class="error">${escape(view.message)}</p>` +
          (view.retry
            ? `<p><a class="button" href="${link(view.retry.botId)}">Try again: ${escape(view.retry.name)}</a></p>`
            : '') +
          '<p>Or press the Kanban button in Orca again.</p>',
      )
    const hosts = new Map<string, FoundBot[]>()
    for (const b of view.bots) hosts.set(b.host.label, [...(hosts.get(b.host.label) ?? []), b])
    return page(
      '<h1>Which bot’s board?</h1>' +
        [...hosts]
          .map(
            ([label, bots]) =>
              `<h2>${escape(label)}</h2><ul>${bots.map((b) => `<li><a href="${link(b.bot.id)}">${escape(b.bot.name)}</a></li>`).join('')}</ul>`,
          )
          .join(''),
    )
  }

  /** Shows `next` and returns the link that opens it. */
  async function show(next: LauncherView): Promise<string> {
    view = next
    if (!server) {
      const made = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://launcher')
        const reply = (status: number, body: string, headers: Record<string, string> = {}) => {
          response.writeHead(status, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
            ...headers,
          })
          response.end(body)
        }
        const port = (made.address() as { port: number }).port
        if (request.headers.host !== `127.0.0.1:${port}` || url.searchParams.get('t') !== token)
          return reply(403, page('<p>Press the Kanban button in Orca.</p>'))
        if (url.pathname === '/') return reply(200, render())
        if (url.pathname !== '/go') return reply(404, page('<p>Not found.</p>'))
        const botId = url.searchParams.get('bot') ?? ''
        o.go(botId).then(
          (target) => reply(302, '', { location: target }),
          (error: unknown) => {
            const name =
              (view.kind === 'choose' ? view.bots.find((b) => b.bot.id === botId)?.bot.name : view.retry?.name) ??
              'this bot'
            view = {
              kind: 'error',
              message: error instanceof Error ? error.message : String(error),
              retry: { botId, name },
            }
            reply(200, render())
          },
        )
      })
      await new Promise<void>((resolve, reject) => {
        made.once('error', reject)
        made.listen(0, '127.0.0.1', resolve)
      })
      server = made
      o.log('launcher: listening on 127.0.0.1')
    }
    return `http://127.0.0.1:${(server.address() as { port: number }).port}/?t=${token}`
  }

  function close() {
    server?.close()
    server = null
  }
  return { show, close }
}
