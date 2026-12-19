// Builds the four committed files from source:
//   editor/board.html       one self-contained document (inline script, inline styles, the font as
//                           a data: URL). Orca's browser-style srcdoc frame allows nothing else
//                           (`connect-src 'none'`, no relative files), and the desktop's isolated
//                           frame runs the same file unchanged.
//   editor/web.html         the same page for an ordinary browser tab (ui/web.ts: the stand-in for
//                           Orca's plugin frame), served by the plugin's own loopback door.
//   server/board-server.cjs the web board's server in one file with its page inside, which the
//                           plugin installs on the computer the bot lives on. It needs only Node.
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const common = { bundle: true, minify: false, legalComments: 'none', write: false, logLevel: 'warning' }

const script = async (entry) => {
  const out = await build({ ...common, entryPoints: [join(root, entry)], format: 'iife', target: 'es2022' })
  return out.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1')
}
const font = (await readFile(join(root, 'ui/fonts/geist.woff2'))).toString('base64')
const css = ((await readFile(join(root, 'ui/styles.css'), 'utf8')) + (await readFile(join(root, 'ui/agents.css'), 'utf8')))
  .replace("url('./fonts/geist.woff2')", `url(data:font/woff2;base64,${font})`)
  .replace(/\/\*[^]*?\*\//g, '')
  .replace(/\n\s*/g, '\n')
  .replace(/<\/(style)/gi, '<\\/$1')

const document = (js, head) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kanban for Bot</title>
<!-- Built by scripts/build-editor.mjs from ui/. Do not edit; run pnpm build. -->
${head}<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>
`

const size = (name, text) => process.stdout.write(`${name} ${(text.length / 1024).toFixed(1)} KiB\n`)

const editor = document(await script('ui/main.ts'), '')
await mkdir(join(root, 'editor'), { recursive: true })
await writeFile(join(root, 'editor/board.html'), editor)
size('editor/board.html', editor)

// The empty icon keeps the browser from asking the server for /favicon.ico.
const page = document(await script('ui/web.ts'), '<link rel="icon" href="data:,">\n')
await writeFile(join(root, 'editor/web.html'), page)
size('editor/web.html', page)
const server = await build({
  ...common,
  entryPoints: [join(root, 'src/server/main.ts')],
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  banner: { js: '// Built by scripts/build-editor.mjs from src/. Do not edit; run pnpm build.' },
  define: { BOARD_PAGE: JSON.stringify(page) },
})
await mkdir(join(root, 'server'), { recursive: true })
await writeFile(join(root, 'server/board-server.cjs'), server.outputFiles[0].text)
size('server/board-server.cjs', server.outputFiles[0].text)
