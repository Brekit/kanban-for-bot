// Builds editor/board.html: one self-contained document (inline script, inline styles, the font
// as a data: URL). Orca's browser-style srcdoc frame allows nothing else (`connect-src 'none'`,
// no relative files), and the desktop's isolated frame runs the same file unchanged.
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = await build({
  entryPoints: [join(root, 'ui/main.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: false,
  legalComments: 'none',
  write: false,
  logLevel: 'warning',
})
const js = out.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1')
const font = (await readFile(join(root, 'ui/fonts/geist.woff2'))).toString('base64')
const css = (await readFile(join(root, 'ui/styles.css'), 'utf8'))
  .replace("url('./fonts/geist.woff2')", `url(data:font/woff2;base64,${font})`)
  .replace(/\/\*[^]*?\*\//g, '')
  .replace(/\n\s*/g, '\n')
  .replace(/<\/(style)/gi, '<\\/$1')

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kanban for Bot</title>
<!-- Built by scripts/build-editor.mjs from ui/. Do not edit; run pnpm build. -->
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>
`
await mkdir(join(root, 'editor'), { recursive: true })
await writeFile(join(root, 'editor/board.html'), html)
process.stdout.write(`editor/board.html ${(html.length / 1024).toFixed(1)} KiB\n`)
