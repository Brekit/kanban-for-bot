import { readFileSync } from 'node:fs'

const html = readFileSync(process.argv[2] + '/editor/board.html', 'utf8')
  .replace('web.kfbPicker ? w.webHint : w.logsHint', '"按下方按鈕重新讀取本機看板。"')
const bridge = readFileSync(new URL('./live.js', import.meta.url), 'utf8')
if (!html.includes('<script>')) throw Error('Missing board script')
process.stdout.write(html.replace('<script>', () => '<script>' + bridge + '</script><script>'))
