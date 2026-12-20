import { readFileSync } from 'node:fs'

const html = readFileSync(process.argv[2] + '/editor/board.html', 'utf8')
  .replace('web.kfbPicker ? w.webHint : w.logsHint', '"按下方按鈕重新讀取本機看板。"')
const bridge = readFileSync(new URL('./live.js', import.meta.url), 'utf8')
const colors = `<style>
:root { --needs: #ff6900; --needs-soft: #ff690026; }
.col-needs_you .dot { background: #ff6900; box-shadow: 0 0 0 3px #ff690033; }
.col-in_progress .dot { background: #e8ac00; }
.col-waiting .dot { background: #a7a7a7; }
.col-closed .dot { background: #73e2a5; }
.card.status-needs_you:not(.is-blocked) { border-left-color: #ff6900; }
.pill.status-needs_you { color: #ff8a3d; background: #ff690026; }
.pill.status-in_progress { color: #e8ac00; background: #e8ac0026; }
.pill.status-waiting { color: #b3b3b3; background: #a7a7a726; }
.pill.status-done { color: #73e2a5; background: #73e2a526; }
</style>`
if (!html.includes('<script>')) throw Error('Missing board script')
process.stdout.write(html.replace('</head>', colors + '</head>').replace('<script>', () => '<script>' + bridge + '</script><script>'))
